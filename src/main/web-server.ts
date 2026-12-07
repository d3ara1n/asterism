import { randomUUID } from "node:crypto";
import { app, ipcMain, MessageChannelMain, type BrowserWindow } from "electron";
import Store from "electron-store";
import { applicationStorage, preferenceVersion } from "../shared/application.ts";
import type { RuntimeStatus } from "../shared/contracts.ts";
import {
  defaultWebServerPreference, webServerChangedChannel, webServerDisconnectChannel, webServerGetChannel, webServerPreferenceSchema,
  webServerSetChannel, type WebServerPreference, type WebServerState, type WebServerStatus,
} from "../shared/web-server.ts";
import { pluginArtifactRoot, pluginRendererImportMap } from "../plugins/protocol-roots.ts";
import type { RuntimeHost } from "./runtime-host.ts";
import { WebAccessServer } from "./web-access-server.ts";

/** Persists Web Server preferences and manages the optional Main-process HTTP/WS server lifecycle. */
export class ApplicationWebServer {
  private readonly store = new Store<{ version: number; preference: WebServerPreference }>({
    cwd: app.getPath("userData"), name: applicationStorage.webServerStore,
    defaults: { version: preferenceVersion, preference: defaultWebServerPreference },
  });
  private readonly server: WebAccessServer;
  private status: WebServerStatus = "stopped";
  private error: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private runtimeReady = false;
  private readonly listeners = new Set<(state: WebServerState) => void>();

  constructor(options: { rendererRoot: string; developmentUrl?: string; runtime: RuntimeHost }) {
    this.server = new WebAccessServer({
      rendererRoot: options.rendererRoot,
      developmentUrl: options.developmentUrl,
      pluginRoot: key => pluginArtifactRoot(key) ?? null,
      publicImports: () => pluginRendererImportMap(),
      onClientsChanged: () => this.publish(),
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
    for (const channel of [webServerGetChannel, webServerSetChannel, webServerDisconnectChannel]) ipcMain.removeHandler(channel);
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
    return () => {
      this.listeners.delete(send);
      ipcMain.removeHandler(webServerGetChannel);
      ipcMain.removeHandler(webServerSetChannel);
      ipcMain.removeHandler(webServerDisconnectChannel);
    };
  }
}
