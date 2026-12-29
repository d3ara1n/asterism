import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { WebAccessServer, webHostExportsPath, webPluginPrefix, webSocketPath, type WebClientHandle } from "./web-access-server.ts";
import { LoginRateLimiter, webAuthCookieName, WebAccessAuthManager } from "./web-access-auth.ts";
import * as previews from "./web-preview.ts";
import { artifactUrlPath, resolvePluginUrl } from "@asterism-app/runtime/shared/artifact-url.ts";
import { webDownloadPrefix, webMediaPrefix } from "@asterism-app/runtime/shared/media.ts";
import { webAuthPaths, webAuthRevokedCloseCode, webServerPasswordMaxLength } from "@asterism-app/runtime/shared/web-server.ts";
import { decodeWireFrame, encodeWireFrame } from "@asterism-app/runtime/shared/wire-frame.ts";
import { rendererNoncePlaceholder } from "@asterism-app/runtime/shared/renderer-document.ts";

const tempDirs: string[] = [];
const servers: WebAccessServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function createFixtures() {
  const root = mkdtempSync(join(tmpdir(), "asterism-web-server-"));
  tempDirs.push(root);
  const rendererRoot = join(root, "renderer");
  const pluginRoot = join(root, "plugin-demo");
  mkdirSync(rendererRoot, { recursive: true });
  mkdirSync(pluginRoot, { recursive: true });
  writeFileSync(join(rendererRoot, "index.html"), `<!doctype html><html><head>
    <meta name="asterism-importmap-nonce" content="${rendererNoncePlaceholder}" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' asterism-plugin: 'nonce-${rendererNoncePlaceholder}'; connect-src 'self' asterism-plugin: ws://127.0.0.1:*;" />
    <script type="module" src="./assets/index.js"></script>
  </head><body></body></html>`);
  writeFileSync(join(pluginRoot, "entry.js"), "export default { ok: true };");
  return { root, rendererRoot, pluginRoot };
}

function createClient(): WebClientHandle {
  return {
    connectionId: `web:${randomUUID()}`,
    media: async () => new Response(null, { status: 404 }),
    port: { post() {}, onMessage() {}, close() {} },
    close() {},
  };
}

async function connectMediaClient(media: WebClientHandle["media"], auth?: WebAccessAuthManager, cookie?: string) {
  const { rendererRoot } = createFixtures();
  const client = { ...createClient(), media };
  const server = new WebAccessServer({
    rendererRoot, pluginRoot: () => null, heartbeatMs: 0, auth, connectClient: () => client,
  });
  servers.push(server);
  const [baseUrl] = await server.start("127.0.0.1", 0);
  const ws = new WebSocket(`${baseUrl!.replace("http://", "ws://")}${webSocketPath}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  await once(ws, "open");
  const path = `${client.connectionId}/${randomUUID()}`;
  return { server, url: `${baseUrl}${webMediaPrefix}${path}`, downloadUrl: `${baseUrl}${webDownloadPrefix}${path}` };
}

async function mountPreview(ws: WebSocket, id: string, root: string) {
  const reply = once(ws, "message");
  ws.send(encodeWireFrame({ kind: "html.mount", id, root, entry: "index.html" }));
  return decodeWireFrame((await reply)[0]);
}

describe("WebAccessServer", () => {
  it("serves web-rewritten HTML with pre-injected import map, host module facades, and plugin artifacts while blocking path traversal", async () => {
    const { rendererRoot, pluginRoot } = createFixtures();
    const publicEntry = "entry#%2F.js";
    writeFileSync(join(pluginRoot, publicEntry), "export default 'public';");
    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: key => (key === "demo" ? pluginRoot : null),
      publicImports: () => ({ "@asterism-app/builtin-api": resolvePluginUrl(artifactUrlPath("demo", publicEntry), true) }),
      connectClient: () => null,
      heartbeatMs: 0,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);

    const htmlResponse = await fetch(`${baseUrl}/`);
    expect(htmlResponse.status).toBe(200);
    expect(htmlResponse.headers.get("x-frame-options")).toBe("DENY");
    expect(htmlResponse.headers.get("x-content-type-options")).toBe("nosniff");
    expect(htmlResponse.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const html = await htmlResponse.text();
    expect(html).not.toContain(rendererNoncePlaceholder);
    expect(html).not.toContain("asterism-plugin:");
    expect(html).toContain("connect-src 'self' ws: wss:");
    const importMapIndex = html.indexOf('type="importmap" data-asterism-importmap');
    const moduleScriptIndex = html.indexOf('type="module"');
    expect(importMapIndex).toBeGreaterThan(-1);
    expect(importMapIndex).toBeLessThan(moduleScriptIndex);
    expect(html).toContain('"@asterism-app/sdk/renderer":"/_asterism/plugins/host/@asterism-app/sdk/renderer"');
    expect(html).toContain('"@asterism-app/sdk/ui":"/_asterism/plugins/host/@asterism-app/sdk/ui"');
    expect(html).not.toContain('"@asterism-app/ui/"');
    const publicUrl = "/_asterism/plugins/demo/entry%23%252F.js";
    expect(html).toContain(`"@asterism-app/builtin-api":"${publicUrl}"`);

    const registerResponse = await fetch(`${baseUrl}${webHostExportsPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ "@asterism-app/sdk/renderer": ["useI18n", "useRendererApplication"] }),
    });
    expect(registerResponse.status).toBe(204);

    const registeredHostResponse = await fetch(`${baseUrl}${webPluginPrefix}host/@asterism-app/sdk/renderer`);
    expect(registeredHostResponse.status).toBe(200);
    expect(await registeredHostResponse.text()).toContain('export { v0 as "useI18n" }');

    const facade = `host/${encodeURIComponent("react/jsx-runtime")}?exports=${encodeURIComponent(JSON.stringify(["jsx"]))}`;
    const hostResponse = await fetch(`${baseUrl}${resolvePluginUrl(facade, false)}`);
    expect(hostResponse.status).toBe(200);
    expect(hostResponse.headers.get("content-type")).toContain("text/javascript");
    const hostSource = await hostResponse.text();
    expect(hostSource).toContain("react/jsx-runtime");
    expect(hostSource).toContain('export { v0 as "jsx" }');

    const pluginResponse = await fetch(`${baseUrl}${publicUrl}`);
    expect(pluginResponse.status).toBe(200);
    expect(pluginResponse.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await pluginResponse.text()).toBe("export default 'public';");

    const crossSitePlugin = await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`, {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSitePlugin.status).toBe(403);

    const crossSiteStatus = await fetch(`${baseUrl}${webAuthPaths.status}`, {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSiteStatus.status).toBe(403);

    // An encoded slash keeps URL normalization from removing the parent segment before the handler decodes it.
    const traversal = await fetch(`${baseUrl}${webPluginPrefix}demo/%2e%2e%2Frenderer/index.html`);
    expect(traversal.status).toBe(404);
  });

  it("distinguishes missing app assets from other filesystem errors", async () => {
    const { rendererRoot } = createFixtures();
    const server = new WebAccessServer({ rendererRoot, pluginRoot: () => null, heartbeatMs: 0, connectClient: createClient });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    expect((await fetch(`${baseUrl}/missing.js`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/index.html/child.js`)).status).toBe(404);
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Node rejects a NUL in a file path before consulting the filesystem.
    expect((await fetch(`${baseUrl}/%00.js`)).status).toBe(500);
  });

  it("bridges binary frames over WebSocket, reports active client counts, and cleans up on disconnect", async () => {
    const { rendererRoot } = createFixtures();
    let closedCount = 0;
    const countChanges: number[] = [];
    let onFromRuntime: ((frame: unknown) => void) | undefined;
    const receivedByRuntime: unknown[] = [];

    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: () => null,
      heartbeatMs: 0,
      onClientsChanged: count => countChanges.push(count),
      connectClient: () => ({
        ...createClient(),
        port: {
          post(frame) {
            receivedByRuntime.push(frame);
            onFromRuntime?.({ kind: "echo", payload: frame });
          },
          onMessage(listener) { onFromRuntime = listener; },
          close() {},
        },
        close() { closedCount++; },
      }),
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    expect(server.endpoints).toEqual([{ url: baseUrl, scope: "loopback" }]);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;

    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    expect(server.clientCount).toBe(1);
    expect(countChanges).toEqual([1]);

    const binary = new Uint8Array([10, 20, 30, 40]);
    const echoed = new Promise<unknown>(resolve => {
      ws.once("message", raw => resolve(decodeWireFrame(raw as Uint8Array)));
    });
    ws.send(encodeWireFrame({ kind: "request", id: 1, service: "content", command: { type: "upload.write", data: binary } }));
    const reply = await echoed as { kind: string; payload: { command: { data: Uint8Array } } };
    expect(reply.kind).toBe("echo");
    expect(reply.payload.command.data).toEqual(binary);
    expect(receivedByRuntime).toHaveLength(1);

    await new Promise<void>(resolve => {
      ws.once("close", () => resolve());
      ws.close();
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(closedCount).toBe(1);
    expect(server.clientCount).toBe(0);
    expect(countChanges).toEqual([1, 0]);
  });

  it("rejects cross-origin WebSocket upgrades and host-export POSTs even when password auth is off", async () => {
    const { rendererRoot } = createFixtures();
    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: () => null,
      heartbeatMs: 0,
      connectClient: createClient,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;

    const crossOriginPost = await fetch(`${baseUrl}${webHostExportsPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
      body: JSON.stringify({ react: ["useState"] }),
    });
    expect(crossOriginPost.status).toBe(403);

    const wsStatus = await new Promise<number>(resolve => {
      const ws = new WebSocket(wsUrl, { headers: { Origin: "http://evil.example" } });
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.once("open", () => { ws.close(); resolve(101); });
    });
    expect(wsStatus).toBe(403);
    expect(server.clientCount).toBe(0);
  });

  it("restricts media to the live connection's login while password access is enabled", async () => {
    const auth = new WebAccessAuthManager();
    await auth.setPassword("media-access");
    const owner = `${webAuthCookieName}=${auth.createSession("Owner").token}`;
    const other = `${webAuthCookieName}=${auth.createSession("Other").token}`;
    const { url } = await connectMediaClient(async (_id, { method }) => new Response(method === "HEAD" ? null : "media"), auth, owner);

    expect((await fetch(url, { headers: { Accept: "text/html" }, redirect: "manual" })).status).toBe(401);
    expect((await fetch(url, { headers: { Cookie: other } })).status).toBe(404);
    expect(await (await fetch(url, { headers: { Cookie: owner } })).text()).toBe("media");

    auth.clearPassword();
    expect((await fetch(url, { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    expect((await fetch(`${url}/extra`)).status).toBe(404);
    expect((await fetch(url, { method: "POST" })).status).toBe(405);
    expect((await fetch(url, { method: "HEAD" })).status).toBe(200);
  });

  it("reserves a download for the owning login's GET, not a HEAD probe or the corresponding preview path", async () => {
    const auth = new WebAccessAuthManager();
    await auth.setPassword("download-access");
    const owner = { Cookie: `${webAuthCookieName}=${auth.createSession("Owner").token}` };
    const other = { Cookie: `${webAuthCookieName}=${auth.createSession("Other").token}` };
    let consumed = false;
    const { url, downloadUrl } = await connectMediaClient(async (_id, { download }) => {
      if (!download || consumed) return new Response(null, { status: 404 });
      consumed = true;
      return new Response("attachment");
    }, auth, owner.Cookie);
    expect((await fetch(downloadUrl, { headers: { Accept: "text/html" }, redirect: "manual" })).status).toBe(401);
    expect((await fetch(downloadUrl, { headers: other })).status).toBe(404);
    expect((await fetch(downloadUrl, { headers: owner, method: "HEAD" })).status).toBe(405);
    expect((await fetch(url, { headers: owner })).status).toBe(404);
    expect(await (await fetch(downloadUrl, { headers: owner })).text()).toBe("attachment");
  });

  it("scopes HTML mounts to each WebSocket and checks the current login on every preview request", async () => {
    const { rendererRoot } = createFixtures();
    const auth = new WebAccessAuthManager();
    await auth.setPassword("preview-access");
    const owner = `${webAuthCookieName}=${auth.createSession("Owner").token}`;
    const other = `${webAuthCookieName}=${auth.createSession("Other").token}`;
    const post = vi.fn();
    const server = new WebAccessServer({
      rendererRoot, auth, heartbeatMs: 0, pluginRoot: () => null,
      connectClient: () => ({ ...createClient(), port: { post, onMessage() {}, close() {} } }),
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;
    const a = new WebSocket(wsUrl, { headers: { Cookie: owner, Origin: baseUrl! } });
    const b = new WebSocket(wsUrl, { headers: { Cookie: other } });
    await Promise.all([once(a, "open"), once(b, "open")]);
    const id = randomUUID();
    const mounts = vi.spyOn(previews, "mountWebPreview");
    writeFileSync(join(rendererRoot, "index.html"), '<script type="module" src="./chart.mjs"></script>');
    writeFileSync(join(rendererRoot, "chart.mjs"), "export const title = 'Report';");
    const { url: first } = await mountPreview(a, id, rendererRoot) as { url: string };
    const { url: second } = await mountPreview(b, id, rendererRoot) as { url: string };
    expect(new URL(first).origin).not.toBe(baseUrl);
    expect(new URL(first).origin).not.toBe(new URL(second).origin);
    const read = (url: string | URL, cookie: string) => fetch(url, { headers: { Cookie: cookie } });
    const entry = await read(first, owner);
    expect(await entry.text()).toContain("./chart.mjs");
    expect(entry.headers.get("content-security-policy")).toContain(`frame-ancestors ${baseUrl}`);
    const script = new URL("./chart.mjs", first);
    expect((await read(script, other)).status).toBe(403);
    expect(await (await read(script, owner)).text()).toContain("Report");
    expect(post).not.toHaveBeenCalled();
    await fetch(`${baseUrl}${webAuthPaths.logout}`, { method: "POST", headers: { Cookie: owner } });
    expect(mounts.mock.calls[0]![0].signal.aborted).toBe(true);
    expect((await read(second, other)).status).toBe(200);
    await server.stop();
    expect(mounts.mock.calls[1]![0].signal.aborted).toBe(true);
  });

  it("closes a late HTML mount after unmount without replying for it, and reports a failed open", async () => {
    const { rendererRoot } = createFixtures();
    const server = new WebAccessServer({ rendererRoot, heartbeatMs: 0, pluginRoot: () => null, connectClient: createClient });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const ws = new WebSocket(`${baseUrl!.replace("http://", "ws://")}${webSocketPath}`);
    await once(ws, "open");
    const close = vi.fn(async () => {});
    vi.spyOn(previews, "mountWebPreview").mockImplementationOnce(async ({ signal }) => {
      await once(signal, "abort");
      return { url: "http://127.0.0.1:1234/", close };
    }).mockRejectedValueOnce(new Error("Failed to listen."));
    const id = randomUUID();
    ws.send(encodeWireFrame({ kind: "html.mount", id, root: rendererRoot, entry: "index.html" }));
    ws.send(encodeWireFrame({ kind: "html.unmount", id }));
    const next = randomUUID();
    expect(await mountPreview(ws, next, rendererRoot)).toEqual({ kind: "html.mounted", id: next, url: null });
    expect(close).toHaveBeenCalledOnce();
  });

  it("streams before the source finishes and invalidates media on WebSocket disconnect", async () => {
    const { server, url } = await connectMediaClient(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(Uint8Array.of(1)); },
    })));
    const reader = (await fetch(url)).body!.getReader();
    expect((await reader.read()).value).toEqual(Uint8Array.of(1));
    server.disconnectClients();
    await expect(reader.read()).rejects.toThrow();
    expect((await fetch(url)).status).toBe(404);
  });

  it("cancels a pending media open when the HTTP request disconnects before headers", async () => {
    const request = new AbortController();
    let onAbort!: () => void;
    const aborted = new Promise<void>(resolve => { onAbort = resolve; });
    const { url } = await connectMediaClient(async (_id, { signal }) => {
      signal!.addEventListener("abort", onAbort, { once: true });
      request.abort();
      await aborted;
      return new Response(null);
    });
    await expect(fetch(url, { signal: request.signal })).rejects.toMatchObject({ name: "AbortError" });
    await aborted;
  });

  it("enforces password login, HttpOnly session cookies, rate limiting, session revocation, and logout", async () => {
    const { rendererRoot, pluginRoot } = createFixtures();
    const auth = new WebAccessAuthManager({
      rateLimiter: new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 2, maxGlobal: 10 }),
    });
    await auth.setPassword("work-from-home-secret");

    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: key => (key === "demo" ? pluginRoot : null),
      heartbeatMs: 0,
      auth,
      connectClient: createClient,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;

    // Unauthenticated navigation redirects to login; assets, plugin routes, and WS are rejected with 401.
    const rootRedirect = await fetch(`${baseUrl}/`, { redirect: "manual" });
    expect(rootRedirect.status).toBe(302);
    expect(rootRedirect.headers.get("location")).toBe(webAuthPaths.page);

    const loginPage = await fetch(`${baseUrl}${webAuthPaths.page}`, { headers: { "Accept-Language": "zh-CN,zh;q=0.9" } });
    expect(loginPage.status).toBe(200);
    expect(loginPage.headers.get("x-frame-options")).toBe("DENY");
    expect(loginPage.headers.get("x-content-type-options")).toBe("nosniff");
    expect(loginPage.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const loginHtml = await loginPage.text();
    expect(loginHtml).toContain("访问密码");
    expect(loginHtml).toContain(`maxlength="${webServerPasswordMaxLength}"`);

    expect((await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`)).status).toBe(401);
    expect((await fetch(`${baseUrl}${webHostExportsPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ react: ["useState"] }),
    })).status).toBe(401);

    const unauthStatusRes = await fetch(`${baseUrl}${webAuthPaths.status}`);
    expect(unauthStatusRes.headers.get("x-content-type-options")).toBe("nosniff");
    const unauthStatus = await unauthStatusRes.json() as { authEnabled: boolean; authenticated: boolean };
    expect(unauthStatus).toEqual({ authEnabled: true, authenticated: false });

    const unauthWsStatus = await new Promise<number>(resolve => {
      const ws = new WebSocket(wsUrl);
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
    });
    expect(unauthWsStatus).toBe(401);

    // Over-length passwords return 401 invalid_password (not 400) and count toward rate limiting.
    const overLengthFail = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "x".repeat(webServerPasswordMaxLength + 1) }),
    });
    expect(overLengthFail.status).toBe(401);
    expect(await overLengthFail.json()).toEqual({ error: "invalid_password" });

    const secondFail = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "wrong-password-2" }),
    });
    expect(secondFail.status).toBe(429);
    expect(Number(secondFail.headers.get("retry-after"))).toBeGreaterThan(0);

    // Clear rate limit (normalized IPv4 key works even for ::ffff:127.0.0.1) and sign in with valid password.
    auth.clearLoginFailures("127.0.0.1");
    const loginRes = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl!, "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36" },
      body: JSON.stringify({ password: "work-from-home-secret" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${webAuthCookieName}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).not.toContain("Secure");
    const cookieHeader = setCookie.split(";")[0]!;

    // Authenticated requests and WebSocket succeed and attribute connection to the session.
    expect((await fetch(`${baseUrl}/`, { headers: { Cookie: cookieHeader } })).status).toBe(200);
    expect((await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`, { headers: { Cookie: cookieHeader } })).status).toBe(200);
    const authStatus = await (await fetch(`${baseUrl}${webAuthPaths.status}`, { headers: { Cookie: cookieHeader } })).json();
    expect(authStatus).toEqual({ authEnabled: true, authenticated: true });

    const ws = new WebSocket(wsUrl, { headers: { Origin: baseUrl!, Cookie: cookieHeader } });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const sessionId = auth.state().sessions[0]!.id;
    expect(server.activeConnectionsBySession().get(sessionId)).toBe(1);

    // Revoking the session immediately closes the WebSocket with code 4401 and invalidates the cookie.
    const closedCode = new Promise<number>(resolve => ws.once("close", code => resolve(code)));
    auth.revokeSession(sessionId);
    server.disconnectSession(sessionId);
    expect(await closedCode).toBe(webAuthRevokedCloseCode);
    expect((await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`, { headers: { Cookie: cookieHeader } })).status).toBe(401);

    // Sign in again over a proxied HTTPS request (sets Secure cookie) and verify logout revokes & disconnects.
    const httpsLogin = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl!, "X-Forwarded-Proto": "https" },
      body: JSON.stringify({ password: "work-from-home-secret" }),
    });
    const httpsSetCookie = httpsLogin.headers.get("set-cookie") ?? "";
    expect(httpsSetCookie).toContain("Secure");
    const cookieHeader2 = httpsSetCookie.split(";")[0]!;

    const ws2 = new WebSocket(wsUrl, { headers: { Origin: baseUrl!, Cookie: cookieHeader2 } });
    await new Promise<void>((resolve, reject) => {
      ws2.once("open", () => resolve());
      ws2.once("error", reject);
    });
    const ws2Close = new Promise<number>(resolve => ws2.once("close", code => resolve(code)));
    const logoutRes = await fetch(`${baseUrl}${webAuthPaths.logout}`, {
      method: "POST",
      headers: { Origin: baseUrl!, Cookie: cookieHeader2 },
    });
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await ws2Close).toBe(webAuthRevokedCloseCode);
    expect(auth.state().sessions).toHaveLength(0);
  });

  it("serializes concurrent login attempts so parallel requests cannot bypass rate limiting", async () => {
    const { rendererRoot } = createFixtures();
    const auth = new WebAccessAuthManager({
      rateLimiter: new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 2, maxGlobal: 10 }),
    });
    await auth.setPassword("serialized-secret");

    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: () => null,
      heartbeatMs: 0,
      auth,
      connectClient: () => null,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) => fetch(`${baseUrl}${webAuthPaths.login}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl! },
        body: JSON.stringify({ password: `wrong-attempt-${index}` }),
      })),
    );
    const statuses = responses.map(res => res.status).sort((a, b) => a - b);
    expect(statuses).toEqual([401, 429, 429, 429, 429]);
  });

  it("touches active WS sessions on traffic, disconnects evicted sessions, and drops ghost sessions on password reset", async () => {
    const { rendererRoot } = createFixtures();
    let now = Date.parse("2026-12-10T08:00:00.000Z");
    const auth = new WebAccessAuthManager({ now: () => now, maxSessions: 1 });
    await auth.setPassword("session-secret-1");

    let onFrameReceived: (() => void) | undefined;
    const frameReceived = new Promise<void>(resolve => { onFrameReceived = resolve; });
    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: () => null,
      heartbeatMs: 0,
      auth,
      connectClient: () => ({
        ...createClient(),
        port: { post() { onFrameReceived?.(); }, onMessage() {}, close() {} },
      }),
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;

    const login1 = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "session-secret-1" }),
    });
    const cookie1 = (login1.headers.get("set-cookie") ?? "").split(";")[0]!;
    const initialLastSeen = auth.state().sessions[0]!.lastSeenAt;

    const ws1 = new WebSocket(wsUrl, { headers: { Origin: baseUrl!, Cookie: cookie1 } });
    await new Promise<void>((resolve, reject) => {
      ws1.once("open", () => resolve());
      ws1.once("error", reject);
    });

    // Advancing clock beyond touch interval and sending a WS frame refreshes lastSeenAt.
    now += 65_000;
    ws1.send(encodeWireFrame({ kind: "ping" }));
    await frameReceived;
    expect(auth.state().sessions[0]!.lastSeenAt).not.toBe(initialLastSeen);

    // Signing in a second session exceeds maxSessions=1, evicting session 1 and closing WS1 with 4401.
    const ws1Close = new Promise<number>(resolve => ws1.once("close", code => resolve(code)));
    now += 1000;
    const login2 = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "session-secret-1" }),
    });
    expect(login2.status).toBe(200);
    expect(await ws1Close).toBe(webAuthRevokedCloseCode);
    const cookie2 = (login2.headers.get("set-cookie") ?? "").split(";")[0]!;

    // Connect WS2 with session 2, then clearPassword -> setPassword({ revokeSessions: false }) -> disconnectInvalidSessions.
    const ws2 = new WebSocket(wsUrl, { headers: { Origin: baseUrl!, Cookie: cookie2 } });
    await new Promise<void>((resolve, reject) => {
      ws2.once("open", () => resolve());
      ws2.once("error", reject);
    });
    const ws2Close = new Promise<number>(resolve => ws2.once("close", code => resolve(code)));
    auth.clearPassword();
    await auth.setPassword("session-secret-2", { revokeSessions: false });
    server.disconnectInvalidSessions(auth.sessionIds());
    expect(await ws2Close).toBe(webAuthRevokedCloseCode);
  });

  it("returns 500 instead of hanging when auth persistence throws during HTTP handling", async () => {
    const { rendererRoot } = createFixtures();
    let failPersist = false;
    const flakyAuth = new WebAccessAuthManager({
      persist: () => { if (failPersist) throw new Error("Disk full"); },
    });
    await flakyAuth.setPassword("persist-test-secret");
    failPersist = true;

    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: () => null,
      heartbeatMs: 0,
      auth: flakyAuth,
      connectClient: () => null,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);

    const res = await fetch(`${baseUrl}${webAuthPaths.login}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "persist-test-secret" }),
    });
    expect(res.status).toBe(500);
  });
});
