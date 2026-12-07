import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { extname, resolve } from "node:path";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { ConnectionPort } from "../shared/connection.ts";
import { hostModules, sharedUiPackage } from "../shared/host-modules.ts";
import { hostModuleSource } from "../shared/public-modules.ts";
import { rendererDocument, webDevDocument } from "../shared/renderer-document.ts";
import { formatServerUrl, isLoopbackHost, type WebServerEndpoint } from "../shared/web-server.ts";
import { decodeWireFrame, encodeWireFrame } from "../shared/wire-frame.ts";
import { pathWithin } from "../storage/paths.ts";

export const webPluginPrefix = "/_asterism/plugins/";
export const webHostExportsPath = `${webPluginPrefix}host-exports`;
export const webSocketPath = "/_asterism/ws";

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
  readonly port: ConnectionPort<unknown, unknown>;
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
}

interface ActiveClient {
  readonly socket: WebSocket;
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
  private readonly clients = new Set<ActiveClient>();
  private readonly hostExports = new Map<string, readonly string[]>();
  private boundHost: string | null = null;
  private boundPort: number | null = null;
  private suppressClientNotifications = false;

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
      wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws, req));
    });

    wss.on("connection", ws => this.attachClient(ws));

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
        for (const client of [...this.clients]) {
          if (!client.alive) { client.close(1001, "Connection timed out."); continue; }
          client.alive = false;
          try { client.socket.ping(); } catch { client.close(1001); }
        }
      }, interval);
      this.heartbeat.unref();
    }
    return this.urls;
  }

  disconnectClients(code = 1001, reason = "Workspace runtime is unavailable."): void {
    const before = this.clients.size;
    if (before === 0) return;
    this.suppressClientNotifications = true;
    try {
      for (const client of [...this.clients]) client.close(code, reason);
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
  }

  private parseUrl(req: IncomingMessage): URL | null {
    try { return new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`); }
    catch { return null; }
  }

  private attachClient(ws: WebSocket): void {
    const handle = this.options.connectClient();
    if (!handle) {
      ws.close(1013, "Workspace runtime is unavailable.");
      return;
    }
    let closed = false;
    const client: ActiveClient = {
      socket: ws,
      alive: true,
      close: (code = 1000, reason = "") => {
        if (closed) return;
        closed = true;
        const removed = this.clients.delete(client);
        try { handle.close(); } catch { /* Connection already closed. */ }
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          try { ws.close(code, reason); } catch { ws.terminate(); }
        }
        if (removed && !this.suppressClientNotifications) this.options.onClientsChanged?.(this.clients.size);
      },
    };
    this.clients.add(client);
    if (!this.suppressClientNotifications) this.options.onClientsChanged?.(this.clients.size);

    ws.on("pong", () => { client.alive = true; });
    ws.on("close", () => client.close());
    ws.on("error", () => client.close(1011));

    handle.port.onMessage(frame => {
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      try { ws.send(encodeWireFrame(frame)); }
      catch { client.close(1011, "Frame encoding failed."); }
    });

    ws.on("message", (raw, isBinary) => {
      if (closed) return;
      client.alive = true;
      if (!isBinary) { client.close(1003, "Binary wire frames are required."); return; }
      let frame: unknown;
      try { frame = decodeWireFrame(toUint8Array(raw)); }
      catch { client.close(1003, "Invalid wire frame."); return; }
      try { handle.port.post(frame); }
      catch { client.close(1011); }
    });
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
    imports[`${sharedUiPackage}/`] = `${webPluginPrefix}host/${sharedUiPackage}/`;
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

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = this.parseUrl(req);
    if (!url) { res.writeHead(400).end(); return; }
    if (req.method === "POST" && url.pathname === webHostExportsPath) {
      await this.handleHostExports(req, res);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    try {
      if (url.pathname.startsWith(webPluginPrefix)) {
        await this.servePluginAsset(url, req.method === "HEAD", res);
        return;
      }
      if (this.options.developmentUrl) {
        await this.proxyDevelopmentAsset(url, req.method === "HEAD", res);
        return;
      }
      await this.serveAppFile(url, req.method === "HEAD", res);
    } catch (error) {
      console.error("Web server request failed.", error);
      if (!res.headersSent) res.writeHead(500).end("Internal Server Error");
      else res.end();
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
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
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

  private async serveAppFile(url: URL, headOnly: boolean, res: ServerResponse): Promise<void> {
    let decoded: string;
    try { decoded = decodeURIComponent(url.pathname); }
    catch { res.writeHead(400).end(); return; }
    const target = decoded === "/" ? "/index.html" : decoded;
    const file = resolve(this.options.rendererRoot, `.${target}`);
    if (!pathWithin(this.options.rendererRoot, file)) { res.writeHead(404).end(); return; }
    if (file === resolve(this.options.rendererRoot, "index.html")) {
      const html = rendererDocument(await readFile(file, "utf8"), randomBytes(24).toString("base64"), "web", this.buildImportMap());
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      if (headOnly) res.end(); else res.end(html);
      return;
    }
    await this.streamStaticFile(file, headOnly, res);
  }

  private async proxyDevelopmentAsset(url: URL, headOnly: boolean, res: ServerResponse): Promise<void> {
    const upstream = new URL(`${url.pathname}${url.search}`, this.options.developmentUrl);
    const response = await fetch(upstream, { method: headOnly ? "HEAD" : "GET" });
    const contentType = response.headers.get("content-type") ?? "";
    const headers: Record<string, string> = {};
    if (contentType) headers["Content-Type"] = contentType;
    const cacheControl = response.headers.get("cache-control");
    if (cacheControl) headers["Cache-Control"] = cacheControl;
    if (!headOnly && contentType.includes("text/html")) {
      const html = webDevDocument(await response.text(), this.buildImportMap());
      headers["Cache-Control"] = "no-store";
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
    res.writeHead(200, { "Content-Type": mimeType(file), "Content-Length": String(info.size) });
    if (headOnly) { res.end(); return; }
    await new Promise<void>((resolveStream, rejectStream) => {
      const stream = createReadStream(file);
      stream.on("error", rejectStream);
      res.on("close", resolveStream);
      stream.pipe(res);
    });
  }
}
