import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { WebAccessServer, webHostExportsPath, webPluginPrefix, webSocketPath } from "./web-access-server.ts";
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
});
