import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, resolve } from "node:path";
import { Writable } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import type { ConnectionPort } from "@asterism-app/runtime/shared/connection.ts";
import { hostModules } from "@asterism-app/runtime/shared/host-modules.ts";
import { webPreviewCommandSchema, webPreviewHost, type WebPreviewCommand, type WebPreviewReply } from "@asterism-app/runtime/shared/html-preview.ts";
import { webDownloadPrefix, webMediaPrefix, type MediaRequest } from "@asterism-app/runtime/shared/media.ts";
import { hostModuleSource } from "@asterism-app/runtime/shared/public-modules.ts";
import { rendererDocument, webDevDocument } from "@asterism-app/runtime/shared/renderer-document.ts";
import {
  formatServerUrl, isLoopbackHost, webAuthPaths, webAuthRevokedCloseCode, webServerPasswordMaxLength,
  type WebServerEndpoint,
} from "@asterism-app/runtime/shared/web-server.ts";
import { decodeWireFrame, encodeWireFrame } from "@asterism-app/runtime/shared/wire-frame.ts";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";
import {
  formatClearSessionCookie, formatSessionCookie, isHttpsRequest, isSameOriginRequest, normalizeClientAddress,
  type WebAccessAuthController,
} from "./web-access-auth.ts";
import { renderWebAccessLoginPage } from "./web-access-login-page.ts";
import { mountWebPreview } from "./web-preview.ts";

export const webPluginPrefix = "/_asterism/plugins/";
export const webHostExportsPath = `${webPluginPrefix}host-exports`;
export const webSocketPath = "/_asterism/ws";
const mediaIdSchema = z.uuid();

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

function mimeType(filePath: string): string {
  return mimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

function toUint8Array(data: RawData): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return new Uint8Array(data);
}

/** The preview listener uses the browser-facing HTTP host, not the bind address or development upstream. */
function workbenchOrigin(req: IncomingMessage): string | undefined {
  if (!req.headers.host || isHttpsRequest(req)) return;
  const url = URL.parse(`http://${req.headers.host}`);
  if (!url || !webPreviewHost(url) || (req.headers.origin && req.headers.origin !== url.origin)) return;
  return url.origin;
}

export function resolveListeningEndpoints(host: string, port: number): WebServerEndpoint[] {
  if (host !== "0.0.0.0" && host !== "::") {
    return [{ url: formatServerUrl(host, port), scope: isLoopbackHost(host) ? "loopback" : "network" }];
  }
  const endpoints: WebServerEndpoint[] = [{ url: formatServerUrl("127.0.0.1", port), scope: "loopback" }];
  const seen = new Set<string>([endpoints[0]!.url]);
  const interfaces = networkInterfaces();
  for (const [interfaceName, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      if (entry.family === "IPv4" || (host === "::" && entry.family === "IPv6" && !entry.address.toLowerCase().startsWith("fe80:"))) {
        const url = formatServerUrl(entry.address, port);
        if (seen.has(url)) continue;
        seen.add(url);
        endpoints.push({ url, scope: "network", interfaceName });
      }
    }
  }
  return endpoints;
}

export function resolveListeningUrls(host: string, port: number): string[] {
  return resolveListeningEndpoints(host, port).map(entry => entry.url);
}

export interface WebClientHandle {
  readonly connectionId: string;
  readonly port: ConnectionPort<unknown, unknown>;
  media(id: string, request: MediaRequest): Promise<Response>;
  close(): void;
}

export interface WebAccessServerOptions {
  readonly rendererRoot: string;
  readonly developmentUrl?: string;
  readonly pluginRoot: (artifactKey: string) => string | null;
  readonly publicImports?: () => Readonly<Record<string, string>>;
  readonly connectClient: () => WebClientHandle | null;
  readonly onClientsChanged?: (count: number) => void;
  readonly heartbeatMs?: number;
  readonly auth?: WebAccessAuthController;
}

interface ActiveClient {
  readonly socket: WebSocket;
  readonly handle: WebClientHandle;
  readonly signal: AbortSignal;
  readonly sessionId: string | null;
  alive: boolean;
  close(code?: number, reason?: string): void;
}

/**
 * Optional HTTP + WebSocket gateway serving the packaged renderer document, plugin ESM/CSS artifacts,
 * and binary-encoded WebSocket bridges to Runtime connections.
 */
export class WebAccessServer {
  private server: Server | null = null;
  private wss: WebSocketServer | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly clients = new Map<string, ActiveClient>();
  private readonly closingPreviews = new Set<Promise<void>>();
  private readonly hostExports = new Map<string, readonly string[]>();
  private boundHost: string | null = null;
  private boundPort: number | null = null;
  private suppressClientNotifications = false;
  private loginQueue: Promise<void> = Promise.resolve();

  constructor(private readonly options: WebAccessServerOptions) {}

  get running(): boolean { return this.server !== null; }
  get port(): number | null { return this.boundPort; }
  get clientCount(): number { return this.clients.size; }
  get endpoints(): WebServerEndpoint[] { return this.boundHost && this.boundPort ? resolveListeningEndpoints(this.boundHost, this.boundPort) : []; }
  get urls(): string[] { return this.endpoints.map(entry => entry.url); }

  async start(host: string, port: number): Promise<string[]> {
    await this.stop();
    const server = createServer((req, res) => { void this.handleHttp(req, res); });
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

    server.on("upgrade", (req, socket, head) => {
      const url = this.parseUrl(req);
      if (!url || url.pathname !== webSocketPath) {
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      if (!isSameOriginRequest(req)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      let sessionId: string | null = null;
      const auth = this.options.auth;
      if (auth?.isEnabled()) {
        const session = auth.authenticateCookie(req.headers.cookie);
        if (!session) {
          socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        sessionId = session.id;
        auth.touchSession(session.id);
      }
      const origin = workbenchOrigin(req);
      wss.handleUpgrade(req, socket, head, ws => this.attachClient(ws, sessionId, host, origin));
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      const onError = (error: Error) => { server.removeListener("listening", onListening); rejectListen(error); };
      const onListening = () => { server.removeListener("error", onError); resolveListen(); };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, host);
    });

    const address = server.address();
    this.server = server;
    this.wss = wss;
    this.boundHost = host;
    this.boundPort = typeof address === "object" && address ? address.port : port;
    const interval = this.options.heartbeatMs ?? 30_000;
    if (interval > 0) {
      this.heartbeat = setInterval(() => {
        for (const client of [...this.clients.values()]) {
          if (!client.alive) { client.close(1001, "Connection timed out."); continue; }
          client.alive = false;
          try { client.socket.ping(); } catch { client.close(1001); }
        }
      }, interval);
      this.heartbeat.unref();
    }
    return this.urls;
  }

  activeConnectionsBySession(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const client of this.clients.values()) {
      if (!client.sessionId) continue;
      counts.set(client.sessionId, (counts.get(client.sessionId) ?? 0) + 1);
    }
    return counts;
  }

  disconnectClients(code = 1001, reason = "Workspace runtime is unavailable."): void {
    this.disconnectMatching(() => true, code, reason);
  }

  disconnectSession(sessionId: string, code = webAuthRevokedCloseCode, reason = "Session revoked."): void {
    this.disconnectMatching(client => client.sessionId === sessionId, code, reason);
  }

  disconnectInvalidSessions(
    validSessionIds: ReadonlySet<string>,
    code = webAuthRevokedCloseCode,
    reason = "Authentication required.",
  ): void {
    this.disconnectMatching(client => client.sessionId === null || !validSessionIds.has(client.sessionId), code, reason);
  }

  private disconnectMatching(predicate: (client: ActiveClient) => boolean, code: number, reason: string): void {
    const targets = [...this.clients.values()].filter(predicate);
    if (targets.length === 0) return;
    const before = this.clients.size;
    this.suppressClientNotifications = true;
    try {
      for (const client of targets) client.close(code, reason);
    } finally {
      this.suppressClientNotifications = false;
    }
    if (this.clients.size !== before) this.options.onClientsChanged?.(this.clients.size);
  }

  async stop(): Promise<void> {
    if (this.heartbeat) { clearInterval(this.heartbeat); this.heartbeat = null; }
    this.disconnectClients(1001, "Web server stopped.");
    const wss = this.wss;
    const server = this.server;
    this.wss = null;
    this.server = null;
    this.boundHost = null;
    this.boundPort = null;
    if (wss) await new Promise<void>(done => wss.close(() => done()));
    if (server) {
      server.closeAllConnections();
      await new Promise<void>(done => server.close(() => done()));
    }
    await Promise.all(this.closingPreviews);
  }

  private parseUrl(req: IncomingMessage): URL | null {
    try { return new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`); }
    catch { return null; }
  }

  private attachClient(ws: WebSocket, sessionId: string | null, host: string, origin?: string): void {
    const handle = this.options.connectClient();
    if (!handle) {
      ws.close(1013, "Workspace runtime is unavailable.");
      return;
    }
    const lifetime = new AbortController();
    const client: ActiveClient = {
      socket: ws,
      handle,
      signal: lifetime.signal,
      sessionId,
      alive: true,
      close: (code = 1000, reason = "") => {
        if (lifetime.signal.aborted) return;
        const removed = this.clients.delete(handle.connectionId);
        lifetime.abort();
        try { handle.close(); } catch { /* Connection already closed. */ }
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          try { ws.close(code, reason); } catch { ws.terminate(); }
        }
        if (removed && !this.suppressClientNotifications) this.options.onClientsChanged?.(this.clients.size);
      },
    };
    this.clients.set(handle.connectionId, client);
    if (!this.suppressClientNotifications) this.options.onClientsChanged?.(this.clients.size);

    ws.on("pong", () => { client.alive = true; });
    ws.on("close", () => client.close());
    ws.on("error", () => client.close(1011));

    const send = (frame: unknown) => {
      if (lifetime.signal.aborted || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(encodeWireFrame(frame)); }
      catch { client.close(1011, "Frame encoding failed."); }
    };
    handle.port.onMessage(send);
    const preview = this.previewCommands(client, host, origin, send);

    ws.on("message", (raw, isBinary) => {
      if (lifetime.signal.aborted) return;
      client.alive = true;
      if (!isBinary) { client.close(1003, "Binary wire frames are required."); return; }
      let frame: unknown;
      try { frame = decodeWireFrame(toUint8Array(raw)); }
      catch { client.close(1003, "Invalid wire frame."); return; }
      if (client.sessionId) this.options.auth?.touchSession(client.sessionId);
      if (frame && typeof frame === "object" && "kind" in frame && (frame.kind === "html.mount" || frame.kind === "html.unmount")) {
        const command = webPreviewCommandSchema.safeParse(frame);
        if (!command.success) { client.close(1003, "Invalid HTML preview command."); return; }
        preview(command.data);
        return;
      }
      try { handle.port.post(frame); }
      catch { client.close(1011); }
    });
  }

  private previewCommands(client: ActiveClient, host: string, origin: string | undefined, send: (reply: WebPreviewReply) => void) {
    const mounts = new Map<string, () => void>();
    client.signal.addEventListener("abort", () => {
      for (const close of mounts.values()) close();
      mounts.clear();
    }, { once: true });

    return (command: WebPreviewCommand) => {
      const { id } = command;
      mounts.get(id)?.();
      mounts.delete(id);
      if (command.kind === "html.unmount") return;
      const reply = (url: string | null) => send({ kind: "html.mounted", id, url });
      if (!origin) {
        console.error("Opening a Web HTML preview requires a supported HTTP origin.");
        reply(null);
        return;
      }

      const controller = new AbortController();
      const { signal } = controller;
      const opening = mountWebPreview({
        host, origin, root: command.root, entry: command.entry, signal,
        authorize: req => {
          if (signal.aborted) return false;
          const auth = this.options.auth;
          if (!auth?.isEnabled()) return true;
          const session = auth.authenticateCookie(req.headers.cookie);
          if (!session || session.id !== client.sessionId) return false;
          auth.touchSession(session.id);
          return true;
        },
      });
      // An unmount can arrive before the listener finishes opening. Stop also waits for that listener to close.
      mounts.set(id, () => {
        controller.abort();
        const closed = opening.then(preview => preview.close(), () => {}).catch(error => {
          console.error("Closing HTML preview failed.", error);
        });
        this.closingPreviews.add(closed);
        void closed.then(() => this.closingPreviews.delete(closed));
      });
      void opening.then(preview => {
        if (!signal.aborted) reply(preview.url);
      }, error => {
        if (signal.aborted) return;
        mounts.delete(id);
        console.error("Opening Web HTML preview failed.", error instanceof Error ? error.message : "Unknown mount error.");
        reply(null);
      });
    };
  }

  private buildImportMap(): Record<string, string> {
    const imports: Record<string, string> = {};
    for (const [specifier, target] of Object.entries(this.options.publicImports?.() ?? {})) {
      const relative = target.startsWith("asterism-plugin://") ? target.slice("asterism-plugin://".length) : target;
      imports[specifier] = `${webPluginPrefix}${relative}`;
    }
    for (const specifier of hostModules.renderer) {
      imports[specifier] = `${webPluginPrefix}host/${specifier}`;
    }
    return imports;
  }

  private async readJsonBody(req: IncomingMessage, limitBytes: number): Promise<unknown> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      total += buf.byteLength;
      if (total > limitBytes) throw new Error("Request body too large.");
      chunks.push(buf);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }

  private async handleHostExports(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let payload: unknown;
    try { payload = await this.readJsonBody(req, 512 * 1024); }
    catch { res.writeHead(400).end(); return; }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      res.writeHead(400).end();
      return;
    }
    for (const [specifier, names] of Object.entries(payload)) {
      if (!specifier || !Array.isArray(names) || names.some(name => typeof name !== "string")) {
        res.writeHead(400).end();
        return;
      }
      this.hostExports.set(specifier, names);
    }
    res.writeHead(204).end();
  }

  private shouldRedirectToLogin(req: IncomingMessage, url: URL): boolean {
    if (url.pathname === "/" || url.pathname === "/index.html") return true;
    const fetchMode = req.headers["sec-fetch-mode"];
    if ((Array.isArray(fetchMode) ? fetchMode[0] : fetchMode) === "navigate") return true;
    const accept = req.headers.accept ?? "";
    const extension = extname(url.pathname).toLowerCase();
    return accept.includes("text/html") && (!extension || extension === ".html");
  }

  private enqueueLogin<T>(work: () => Promise<T>): Promise<T> {
    const run = this.loginQueue.then(work, work);
    this.loginQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private writeRateLimited(res: ServerResponse, retryAfterSeconds: number): void {
    res.writeHead(429, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Retry-After": String(retryAfterSeconds),
    }).end(JSON.stringify({ error: "rate_limited", retryAfterSeconds }));
  }

  private async handleAuthLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isSameOriginRequest(req)) {
      res.writeHead(403, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
      return;
    }
    const auth = this.options.auth;
    if (!auth?.isEnabled()) {
      res.writeHead(204, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
      return;
    }
    const clientKey = normalizeClientAddress(req.socket.remoteAddress);
    const preLimit = auth.checkLoginRateLimit(clientKey);
    if (preLimit.limited) {
      this.writeRateLimited(res, preLimit.retryAfterSeconds);
      return;
    }
    let payload: unknown;
    try { payload = await this.readJsonBody(req, 8 * 1024); }
    catch { res.writeHead(400, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(); return; }
    const password = payload && typeof payload === "object" && !Array.isArray(payload) && typeof (payload as { password?: unknown }).password === "string"
      ? (payload as { password: string }).password
      : null;
    if (!password) {
      res.writeHead(400, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
      return;
    }
    await this.enqueueLogin(async () => {
      if (res.writableEnded || res.destroyed) return;
      if (!auth.isEnabled()) {
        res.writeHead(204, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
        return;
      }
      const limit = auth.checkLoginRateLimit(clientKey);
      if (limit.limited) {
        this.writeRateLimited(res, limit.retryAfterSeconds);
        return;
      }
      const verified = password.length <= webServerPasswordMaxLength && await auth.verifyPassword(password);
      if (!verified) {
        const nextLimit = auth.recordLoginFailure(clientKey);
        if (nextLimit.limited) {
          this.writeRateLimited(res, nextLimit.retryAfterSeconds);
          return;
        }
        res.writeHead(401, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        }).end(JSON.stringify({ error: "invalid_password" }));
        return;
      }
      auth.clearLoginFailures(clientKey);
      const userAgent = Array.isArray(req.headers["user-agent"]) ? req.headers["user-agent"][0] : req.headers["user-agent"];
      const { token, evictedSessionIds } = auth.createSession(userAgent);
      for (const evictedId of evictedSessionIds) {
        this.disconnectSession(evictedId, webAuthRevokedCloseCode, "Session limit exceeded.");
      }
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Set-Cookie": formatSessionCookie(token, isHttpsRequest(req)),
      }).end(JSON.stringify({ ok: true }));
    });
  }

  private handleAuthLogout(req: IncomingMessage, res: ServerResponse): void {
    if (!isSameOriginRequest(req)) {
      res.writeHead(403, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
      return;
    }
    const auth = this.options.auth;
    if (auth?.isEnabled()) {
      const session = auth.authenticateCookie(req.headers.cookie);
      if (session) {
        auth.revokeSession(session.id);
        this.disconnectSession(session.id, webAuthRevokedCloseCode, "Signed out.");
      }
    }
    res.writeHead(204, {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Set-Cookie": formatClearSessionCookie(isHttpsRequest(req)),
    }).end();
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = this.parseUrl(req);
      if (!url) { res.writeHead(400).end(); return; }
      const auth = this.options.auth;

      if (url.pathname === webAuthPaths.status) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405, { Allow: "GET, HEAD" }).end();
          return;
        }
        if (!isSameOriginRequest(req)) {
          res.writeHead(403, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
          return;
        }
        const authEnabled = auth?.isEnabled() ?? false;
        const authenticated = authEnabled ? auth!.authenticateCookie(req.headers.cookie) !== null : true;
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        if (req.method === "HEAD") res.end();
        else res.end(JSON.stringify({ authEnabled, authenticated }));
        return;
      }

      if (url.pathname === webAuthPaths.login) {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST" }).end();
          return;
        }
        await this.handleAuthLogin(req, res);
        return;
      }

      if (url.pathname === webAuthPaths.logout) {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST" }).end();
          return;
        }
        this.handleAuthLogout(req, res);
        return;
      }

      if (url.pathname === webAuthPaths.page) {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405, { Allow: "GET, HEAD" }).end();
          return;
        }
        if (!auth?.isEnabled() || auth.authenticateCookie(req.headers.cookie) !== null) {
          res.writeHead(302, { Location: "/", "Cache-Control": "no-store" }).end();
          return;
        }
        const acceptLanguage = Array.isArray(req.headers["accept-language"]) ? req.headers["accept-language"][0] : req.headers["accept-language"];
        const { html, csp } = renderWebAccessLoginPage({ nonce: randomBytes(24).toString("base64"), acceptLanguage });
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": csp,
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
        });
        if (req.method === "HEAD") res.end(); else res.end(html);
        return;
      }

      if (req.method === "POST" && url.pathname === webHostExportsPath) {
        if (!isSameOriginRequest(req)) {
          res.writeHead(403, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
          return;
        }
        if (auth?.isEnabled()) {
          const session = auth.authenticateCookie(req.headers.cookie);
          if (!session) {
            res.writeHead(401, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
            return;
          }
          auth.touchSession(session.id);
        }
        await this.handleHostExports(req, res);
        return;
      }
      const mediaPrefix = [webMediaPrefix, webDownloadPrefix].find(prefix =>
        url.pathname.startsWith(prefix) || url.pathname === prefix.slice(0, -1));
      const download = mediaPrefix === webDownloadPrefix;
      if (req.method !== "GET" && (download || req.method !== "HEAD")) {
        res.writeHead(405, { Allow: download ? "GET" : "GET, HEAD" }).end();
        return;
      }
      const plugin = url.pathname.startsWith(webPluginPrefix);
      if ((mediaPrefix || plugin) && !isSameOriginRequest(req)) {
        res.writeHead(403, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
        return;
      }
      let sessionId: string | null = null;
      if (auth?.isEnabled()) {
        const session = auth.authenticateCookie(req.headers.cookie);
        if (!session) {
          if (!mediaPrefix && !plugin && this.shouldRedirectToLogin(req, url)) {
            res.writeHead(302, { Location: webAuthPaths.page, "Cache-Control": "no-store" }).end();
          } else {
            res.writeHead(401, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
          }
          return;
        }
        sessionId = session.id;
        auth.touchSession(session.id);
      }
      if (mediaPrefix) {
        await this.serveMedia(url.pathname.slice(mediaPrefix.length), download, sessionId, req, res);
        return;
      }
      if (plugin) {
        await this.servePluginAsset(url, req.method === "HEAD", res);
        return;
      }
      const origin = workbenchOrigin(req);
      if (this.options.developmentUrl) {
        await this.proxyDevelopmentAsset(url, req.method === "HEAD", res, origin);
        return;
      }
      await this.serveAppFile(url, req.method === "HEAD", res, origin);
    } catch (error) {
      console.error("Web server request failed.", error);
      if (!res.headersSent) res.writeHead(500, { "X-Content-Type-Options": "nosniff" }).end("Internal Server Error");
      else if (!res.writableEnded) res.end();
    }
  }

  private async serveMedia(path: string, download: boolean, sessionId: string | null, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const [connectionId, id, extra] = path.split("/");
    const client = this.clients.get(connectionId);
    if (!client || (sessionId !== null && client.sessionId !== sessionId) || extra !== undefined || !mediaIdSchema.safeParse(id).success) {
      res.writeHead(404, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end();
      return;
    }

    const request = new AbortController();
    const signal = AbortSignal.any([client.signal, request.signal]);
    res.once("close", () => { if (!res.writableFinished) request.abort(); });
    try {
      const response = await client.handle.media(id, { method: req.method!, range: req.headers.range, signal, download: download || undefined });
      if (signal.aborted) { res.destroy(); return; }
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.writeHead(response.status);
      if (response.body) await response.body.pipeTo(Writable.toWeb(res), { signal });
      else res.end();
    } catch (error) {
      if (!signal.aborted) throw error;
      res.destroy();
    }
  }

  private async servePluginAsset(url: URL, headOnly: boolean, res: ServerResponse): Promise<void> {
    const rest = url.pathname.slice(webPluginPrefix.length);
    const slash = rest.indexOf("/");
    if (slash <= 0) { res.writeHead(404).end(); return; }
    const hostKey = rest.slice(0, slash);
    const subpath = rest.slice(slash + 1);
    if (hostKey === "host") {
      let specifier: string;
      let names: unknown;
      try {
        specifier = decodeURIComponent(subpath);
        const queryExports = url.searchParams.get("exports");
        names = queryExports !== null ? JSON.parse(queryExports) : this.hostExports.get(specifier) ?? null;
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (!specifier || !Array.isArray(names) || names.some(name => typeof name !== "string")) {
        res.writeHead(400).end();
        return;
      }
      const body = hostModuleSource("__asterismRendererModules", specifier, names);
      res.writeHead(200, {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (headOnly) res.end(); else res.end(body);
      return;
    }
    const root = this.options.pluginRoot(hostKey);
    if (!root) { res.writeHead(404).end(); return; }
    let decodedPath: string;
    try { decodedPath = decodeURIComponent(subpath); }
    catch { res.writeHead(400).end(); return; }
    const file = resolve(root, `./${decodedPath}`);
    const inside = pathWithin(root, file);
    if (!inside || inside.includes(":")) { res.writeHead(404).end(); return; }
    await this.streamStaticFile(file, headOnly, res);
  }

  private async serveAppFile(url: URL, headOnly: boolean, res: ServerResponse, origin?: string): Promise<void> {
    let decoded: string;
    try { decoded = decodeURIComponent(url.pathname); }
    catch { res.writeHead(400).end(); return; }
    const target = decoded === "/" ? "/index.html" : decoded;
    const file = resolve(this.options.rendererRoot, `.${target}`);
    if (!pathWithin(this.options.rendererRoot, file)) { res.writeHead(404).end(); return; }
    if (file === resolve(this.options.rendererRoot, "index.html")) {
      const html = rendererDocument(await readFile(file, "utf8"), randomBytes(24).toString("base64"), "web", this.buildImportMap(), origin);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
      });
      if (headOnly) res.end(); else res.end(html);
      return;
    }
    await this.streamStaticFile(file, headOnly, res);
  }

  private async proxyDevelopmentAsset(url: URL, headOnly: boolean, res: ServerResponse, origin?: string): Promise<void> {
    const upstream = new URL(`${url.pathname}${url.search}`, this.options.developmentUrl);
    const response = await fetch(upstream, { method: headOnly ? "HEAD" : "GET" });
    const contentType = response.headers.get("content-type") ?? "";
    const headers: Record<string, string> = { "X-Content-Type-Options": "nosniff" };
    if (contentType) headers["Content-Type"] = contentType;
    const cacheControl = response.headers.get("cache-control");
    if (cacheControl) headers["Cache-Control"] = cacheControl;
    const isHtml = contentType.includes("text/html");
    if (isHtml) {
      headers["Cache-Control"] = "no-store";
      headers["Content-Security-Policy"] = "frame-ancestors 'none'";
      headers["X-Frame-Options"] = "DENY";
    }
    if (!headOnly && isHtml) {
      const html = webDevDocument(await response.text(), this.buildImportMap(), origin);
      res.writeHead(response.status, headers).end(html);
      return;
    }
    res.writeHead(response.status, headers);
    if (headOnly || !response.body) { res.end(); return; }
    const bytes = new Uint8Array(await response.arrayBuffer());
    res.end(bytes);
  }

  private async streamStaticFile(file: string, headOnly: boolean, res: ServerResponse): Promise<void> {
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) { res.writeHead(404).end(); return; }
    const contentType = mimeType(file);
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(info.size),
      "X-Content-Type-Options": "nosniff",
    };
    if (contentType.startsWith("text/html")) headers["X-Frame-Options"] = "DENY";
    res.writeHead(200, headers);
    if (headOnly) { res.end(); return; }
    await new Promise<void>((resolveStream, rejectStream) => {
      const stream = createReadStream(file);
      stream.on("error", rejectStream);
      res.on("close", resolveStream);
      stream.pipe(res);
    });
  }
}
