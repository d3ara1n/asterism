import { randomUUID } from "node:crypto";
import { app, ipcMain, MessageChannelMain, type BrowserWindow } from "electron";
import Store from "electron-store";
import { z } from "zod";
import { applicationStorage, preferenceVersion } from "@asterism-app/runtime/shared/application.ts";
import type { RuntimeStatus } from "@asterism-app/runtime/shared/contracts.ts";
import {
  defaultWebServerPreference, webAuthRevokedCloseCode, webServerChangedChannel, webServerClearPasswordChannel,
  webServerDisconnectChannel, webServerGetChannel, webServerPreferenceSchema, webServerRevokeAllSessionsChannel,
  webServerRevokeSessionChannel, webServerSessionIdSchema, webServerSetChannel, webServerSetPasswordChannel,
  webServerSetPasswordInputSchema, type WebServerPreference, type WebServerState, type WebServerStatus,
} from "@asterism-app/runtime/shared/web-server.ts";
import { pluginArtifactRoot, pluginRendererImportMap } from "@asterism-app/runtime/plugins/protocol-roots.ts";
import type { RuntimeHost } from "./runtime-host.ts";
import { emptyStoredWebServerAuth, WebAccessAuthManager, type StoredWebServerAuth } from "./web-access-auth.ts";
import { WebAccessServer } from "./web-access-server.ts";

const storedWebSessionSchema = z.strictObject({
  id: z.string(),
  secretHash: z.string(),
  label: z.string(),
  createdAt: z.string(),
  lastSeenAt: z.string(),
});

const storedWebServerAuthSchema = z.strictObject({
  passwordHash: z.string().nullable(),
  passwordUpdatedAt: z.string().nullable(),
  sessions: z.array(storedWebSessionSchema),
});

interface WebServerStoreData {
  version: number;
  preference: WebServerPreference;
  auth: StoredWebServerAuth;
}

/** Persists Web Server preferences and manages the optional Main-process HTTP/WS server lifecycle. */
export class ApplicationWebServer {
  private readonly store = new Store<WebServerStoreData>({
    cwd: app.getPath("userData"),
    name: applicationStorage.webServerStore,
    configFileMode: 0o600,
    defaults: { version: preferenceVersion, preference: defaultWebServerPreference, auth: emptyStoredWebServerAuth },
  });
  private readonly auth: WebAccessAuthManager;
  private readonly server: WebAccessServer;
  private status: WebServerStatus = "stopped";
  private error: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private runtimeReady = false;
  private readonly listeners = new Set<(state: WebServerState) => void>();

  constructor(options: { rendererRoot: string; developmentUrl?: string; runtime: RuntimeHost }) {
    const parsedAuth = storedWebServerAuthSchema.safeParse(this.store.get("auth"));
    this.auth = new WebAccessAuthManager({
      initial: parsedAuth.success ? parsedAuth.data : emptyStoredWebServerAuth,
      persist: next => { this.store.set("auth", next); },
      onChanged: () => this.publish(),
    });
    this.server = new WebAccessServer({
      rendererRoot: options.rendererRoot,
      developmentUrl: options.developmentUrl,
      pluginRoot: key => pluginArtifactRoot(key) ?? null,
      publicImports: () => pluginRendererImportMap(),
      onClientsChanged: () => this.publish(),
      auth: this.auth,
      connectClient: () => {
        if (!options.runtime.ready) return null;
        const { port1, port2 } = new MessageChannelMain();
        const id = `web:${randomUUID()}`;
        if (!options.runtime.connect(id, port1)) {
          try { port1.close(); } catch { /* Closed. */ }
          try { port2.close(); } catch { /* Closed. */ }
          return null;
        }
        let messageListener: ((frame: unknown) => void) | undefined;
        port2.on("message", event => messageListener?.(event.data));
        port2.start();
        let closed = false;
        return {
          connectionId: id,
          media: (mediaId, request) => options.runtime.media(id, mediaId, request),
          port: {
            post: frame => port2.postMessage(frame),
            onMessage: listener => { messageListener = listener; },
            close: () => { try { port2.close(); } catch { /* Closed. */ } },
          },
          close: () => {
            if (closed) return;
            closed = true;
            try { port2.close(); } catch { /* Closed. */ }
            options.runtime.disconnect(id);
          },
        };
      },
    });
  }

  private readPreference(): WebServerPreference {
    const parsed = webServerPreferenceSchema.safeParse(this.store.get("preference"));
    return parsed.success ? parsed.data : defaultWebServerPreference;
  }

  get(): WebServerState {
    return {
      preference: this.readPreference(),
      status: this.status,
      endpoints: this.server.endpoints,
      clientCount: this.server.clientCount,
      error: this.error,
      auth: this.auth.state(this.server.activeConnectionsBySession()),
    };
  }

  private publish(): void {
    const state = this.get();
    for (const listener of this.listeners) listener(state);
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => {});
    return run;
  }

  private async reconcile(): Promise<void> {
    const preference = this.readPreference();
    if (!preference.enabled || !this.runtimeReady) {
      await this.server.stop();
      this.status = "stopped";
      this.error = null;
      this.publish();
      return;
    }
    this.status = "starting";
    this.error = null;
    this.publish();
    try {
      const urls = await this.server.start(preference.host, preference.port);
      this.status = "running";
      this.error = null;
      console.info(`Web server listening on ${urls.join(", ")}.`);
    } catch (error) {
      await this.server.stop().catch(() => {});
      this.status = "error";
      this.error = error instanceof Error ? error.message : String(error);
      console.error("Web server failed to start.", error);
    }
    this.publish();
  }

  async set(raw: unknown): Promise<WebServerState> {
    const next = webServerPreferenceSchema.parse(raw);
    this.store.set("preference", next);
    await this.enqueue(() => this.reconcile());
    return this.get();
  }

  disconnectClients(): WebServerState {
    this.server.disconnectClients(1000, "Disconnected from desktop settings.");
    return this.get();
  }

  async setPassword(raw: unknown): Promise<WebServerState> {
    const { password, revokeSessions } = webServerSetPasswordInputSchema.parse(raw);
    await this.auth.setPassword(password, { revokeSessions });
    if (revokeSessions) {
      this.server.disconnectClients(webAuthRevokedCloseCode, "Access password changed.");
    } else {
      this.server.disconnectInvalidSessions(this.auth.sessionIds(), webAuthRevokedCloseCode, "Authentication is now required.");
    }
    return this.get();
  }

  clearPassword(): WebServerState {
    this.auth.clearPassword();
    return this.get();
  }

  revokeSession(raw: unknown): WebServerState {
    const sessionId = webServerSessionIdSchema.parse(raw);
    this.auth.revokeSession(sessionId);
    this.server.disconnectSession(sessionId, webAuthRevokedCloseCode, "Session revoked from desktop settings.");
    return this.get();
  }

  revokeAllSessions(): WebServerState {
    this.auth.revokeAllSessions();
    this.server.disconnectClients(webAuthRevokedCloseCode, "All browser sessions were revoked from desktop settings.");
    return this.get();
  }

  onRuntimeStatus(status: RuntimeStatus): void {
    const ready = status === "ready";
    if (ready === this.runtimeReady) return;
    this.runtimeReady = ready;
    if (!ready) this.server.disconnectClients(1001, "Workspace runtime is unavailable.");
    void this.enqueue(() => this.reconcile());
  }

  async stop(): Promise<void> {
    this.runtimeReady = false;
    await this.enqueue(async () => {
      await this.server.stop();
      this.status = "stopped";
      this.error = null;
      this.publish();
    });
  }

  serve(window: BrowserWindow, trusted: (event: Electron.IpcMainInvokeEvent) => boolean): () => void {
    const channels = [
      webServerGetChannel, webServerSetChannel, webServerDisconnectChannel,
      webServerSetPasswordChannel, webServerClearPasswordChannel,
      webServerRevokeSessionChannel, webServerRevokeAllSessionsChannel,
    ];
    for (const channel of channels) ipcMain.removeHandler(channel);
    const send = (state: WebServerState) => {
      if (!window.isDestroyed()) window.webContents.send(webServerChangedChannel, state);
    };
    this.listeners.add(send);
    ipcMain.handle(webServerGetChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.get();
    });
    ipcMain.handle(webServerSetChannel, async (event, raw: unknown) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.set(raw);
    });
    ipcMain.handle(webServerDisconnectChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.disconnectClients();
    });
    ipcMain.handle(webServerSetPasswordChannel, async (event, raw: unknown) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.setPassword(raw);
    });
    ipcMain.handle(webServerClearPasswordChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.clearPassword();
    });
    ipcMain.handle(webServerRevokeSessionChannel, (event, raw: unknown) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.revokeSession(raw);
    });
    ipcMain.handle(webServerRevokeAllSessionsChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.revokeAllSessions();
    });
    return () => {
      this.listeners.delete(send);
      for (const channel of channels) ipcMain.removeHandler(channel);
    };
  }
}
