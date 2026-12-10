import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { WebAccessServer, webHostExportsPath, webPluginPrefix, webSocketPath } from "./web-access-server.ts";
import {
  LoginRateLimiter, webAuthCookieName, webAuthLoginPath, webAuthLogoutPath, webAuthPagePath,
  webAuthStatusPath, WebAccessAuthManager,
} from "./web-access-auth.ts";
import { webAuthRevokedCloseCode } from "../shared/web-server.ts";
import { decodeWireFrame, encodeWireFrame } from "../shared/wire-frame.ts";
import { rendererNoncePlaceholder } from "../shared/renderer-document.ts";

const tempDirs: string[] = [];
const servers: WebAccessServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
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

describe("WebAccessServer", () => {
  it("serves web-rewritten HTML with pre-injected import map, host module facades, and plugin artifacts while blocking path traversal", async () => {
    const { rendererRoot, pluginRoot } = createFixtures();
    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: key => (key === "demo" ? pluginRoot : null),
      publicImports: () => ({ "@asterism-app/builtin-api": "asterism-plugin://demo/entry.js" }),
      connectClient: () => null,
      heartbeatMs: 0,
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);

    const htmlResponse = await fetch(`${baseUrl}/`);
    expect(htmlResponse.status).toBe(200);
    const html = await htmlResponse.text();
    expect(html).not.toContain(rendererNoncePlaceholder);
    expect(html).not.toContain("asterism-plugin:");
    expect(html).toContain("connect-src 'self' ws: wss:");
    const importMapIndex = html.indexOf('type="importmap" data-asterism-importmap');
    const moduleScriptIndex = html.indexOf('type="module"');
    expect(importMapIndex).toBeGreaterThan(-1);
    expect(importMapIndex).toBeLessThan(moduleScriptIndex);
    expect(html).toContain('"@asterism-app/sdk/renderer":"/_asterism/plugins/host/@asterism-app/sdk/renderer"');
    expect(html).toContain('"@asterism-app/ui/":"/_asterism/plugins/host/@asterism-app/ui/"');
    expect(html).toContain('"@asterism-app/builtin-api":"/_asterism/plugins/demo/entry.js"');

    const registerResponse = await fetch(`${baseUrl}${webHostExportsPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ "@asterism-app/sdk/renderer": ["useI18n", "useRendererApplication"] }),
    });
    expect(registerResponse.status).toBe(204);

    const registeredHostResponse = await fetch(`${baseUrl}${webPluginPrefix}host/@asterism-app/sdk/renderer`);
    expect(registeredHostResponse.status).toBe(200);
    expect(await registeredHostResponse.text()).toContain('export { v0 as "useI18n" }');

    const hostResponse = await fetch(`${baseUrl}${webPluginPrefix}host/${encodeURIComponent("react")}?exports=${encodeURIComponent(JSON.stringify(["useState"]))}`);
    expect(hostResponse.status).toBe(200);
    expect(hostResponse.headers.get("content-type")).toContain("text/javascript");
    expect(await hostResponse.text()).toContain('export { v0 as "useState" }');

    const pluginResponse = await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`);
    expect(pluginResponse.status).toBe(200);
    expect(await pluginResponse.text()).toContain("export default");

    const traversal = await fetch(`${baseUrl}${webPluginPrefix}demo/%2e%2e/renderer/index.html`);
    expect(traversal.status).toBe(404);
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
      connectClient: () => ({
        port: { post() {}, onMessage() {}, close() {} },
        close() {},
      }),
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

  it("enforces password login, HttpOnly session cookies, rate limiting, session revocation, and logout", async () => {
    const { rendererRoot, pluginRoot } = createFixtures();
    const auth = new WebAccessAuthManager({
      rateLimiter: new LoginRateLimiter({ windowMs: 60_000, maxPerClient: 2, maxGlobal: 10 }),
    });
    auth.setPassword("work-from-home-secret");

    const server = new WebAccessServer({
      rendererRoot,
      pluginRoot: key => (key === "demo" ? pluginRoot : null),
      heartbeatMs: 0,
      auth,
      connectClient: () => ({
        port: { post() {}, onMessage() {}, close() {} },
        close() {},
      }),
    });
    servers.push(server);
    const [baseUrl] = await server.start("127.0.0.1", 0);
    const wsUrl = `${baseUrl!.replace("http://", "ws://")}${webSocketPath}`;

    // Unauthenticated navigation redirects to login; assets, plugin routes, and WS are rejected with 401.
    const rootRedirect = await fetch(`${baseUrl}/`, { redirect: "manual" });
    expect(rootRedirect.status).toBe(302);
    expect(rootRedirect.headers.get("location")).toBe(webAuthPagePath);

    const loginPage = await fetch(`${baseUrl}${webAuthPagePath}`, { headers: { "Accept-Language": "zh-CN,zh;q=0.9" } });
    expect(loginPage.status).toBe(200);
    expect(await loginPage.text()).toContain("访问密码");

    expect((await fetch(`${baseUrl}${webPluginPrefix}demo/entry.js`)).status).toBe(401);
    expect((await fetch(`${baseUrl}${webHostExportsPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ react: ["useState"] }),
    })).status).toBe(401);

    const unauthStatus = await (await fetch(`${baseUrl}${webAuthStatusPath}`)).json() as { authEnabled: boolean; authenticated: boolean };
    expect(unauthStatus).toEqual({ authEnabled: true, authenticated: false });

    const unauthWsStatus = await new Promise<number>(resolve => {
      const ws = new WebSocket(wsUrl);
      ws.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
    });
    expect(unauthWsStatus).toBe(401);

    // Failed logins return 401 then 429 once rate limit is hit.
    const firstFail = await fetch(`${baseUrl}${webAuthLoginPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "wrong-password-1" }),
    });
    expect(firstFail.status).toBe(401);

    const secondFail = await fetch(`${baseUrl}${webAuthLoginPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl! },
      body: JSON.stringify({ password: "wrong-password-2" }),
    });
    expect(secondFail.status).toBe(429);
    expect(Number(secondFail.headers.get("retry-after"))).toBeGreaterThan(0);

    // Clear rate limit and sign in with valid password.
    auth.clearLoginFailures("127.0.0.1");
    auth.clearLoginFailures("::ffff:127.0.0.1");
    const loginRes = await fetch(`${baseUrl}${webAuthLoginPath}`, {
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
    const authStatus = await (await fetch(`${baseUrl}${webAuthStatusPath}`, { headers: { Cookie: cookieHeader } })).json();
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
    const httpsLogin = await fetch(`${baseUrl}${webAuthLoginPath}`, {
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
    const logoutRes = await fetch(`${baseUrl}${webAuthLogoutPath}`, {
      method: "POST",
      headers: { Origin: baseUrl!, Cookie: cookieHeader2 },
    });
    expect(logoutRes.status).toBe(204);
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await ws2Close).toBe(webAuthRevokedCloseCode);
    expect(auth.state().sessions).toHaveLength(0);
  });
});
