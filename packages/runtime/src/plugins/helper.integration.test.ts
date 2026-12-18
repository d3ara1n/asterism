import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { z } from "zod";
import { defineChannel, defineCreation, pluginNamespace } from "@asterism-app/sdk/contracts";
import { definePlugin, implementChannel, implementCreation, implementHelper, implementResource, type PluginContext } from "@asterism-app/sdk/runtime";
import { ApplicationService } from "../runtime/service.ts";
import { helperExecutable } from "../shared/application.ts";
import { startLocalIpcServer } from "../ipc/server.ts";

// A callback from a real process must preserve argument boundaries, bind the target and use OS parent identity.
it("routes the packaged Helper protocol only through the external object entry", async () => {
  const root = mkdtempSync(join(tmpdir(), "asterism-helper-"));
  const ns = pluginNamespace("test.helper");
  const item = ns.resource("item", z.strictObject({}));
  const create = defineCreation(item, { id: ns.name("create"), schema: z.null() });
  const id = ns.name("external");
  const local = defineChannel(ns.name("local"));
  let plugin!: PluginContext;
  const definition = definePlugin({ namespace: ns, setup(context) {
    plugin = context;
    return {
      resources: [implementResource(item, ns.data("view", z.null()), {
        creation: implementCreation(create, {
          async prepare() { return { action: "accept" }; },
          create() { return { title: "Item", data: {} }; },
        }),
        project: () => null, inspect: async () => null,
      })],
      channels: [{ ...implementChannel(local, () => {}), desktopOnly: true }],
      calls: [implementHelper(id, async ({ context, args, peer }, { object }) => {
        if (peer.parentPid !== process.pid || context !== "editor") return null;
        return JSON.stringify([object.ref.id, ...args]);
      })],
    };
  } });
  const app = new ApplicationService(root, { plugins: [definition] });
  try {
    const helper = join(process.cwd(), "native/helper/dist", helperExecutable(process.platform));
    const endpoint = await startLocalIpcServer(root, app, { helper });
    try {
      const resource = await plugin.session(app.sessions.tree.create("Helper")).create(create, null);
      const binding = plugin.ipc.helper(id, resource, "editor")!;
      const args = ["one \"quoted\" path\\", "", "多行\n输入"];
      const { stdout } = await promisify(execFile)(binding.executable, args, { env: { ...process.env, ...binding.env } });
      expect(JSON.parse(stdout)).toEqual([resource.id, ...args]);
      // A descendant must not be able to redirect an inherited route to a different live object.
      const other = await plugin.session(resource.sessionId).create(create, null);
      const env = { ...process.env, ...binding.env };
      const route = JSON.parse(env.ASTERISM_HELPER_ROUTE!);
      route.object.id = other.id;
      env.ASTERISM_HELPER_ROUTE = JSON.stringify(route);
      await expect(promisify(execFile)(binding.executable, [], { env })).rejects.toMatchObject({ code: 1, stdout: "" });
      await expect(app.sessions.calls.invoke(id, {}, { object: resource }, null)).rejects.toMatchObject({ code: "unavailable" });
      // A renderer cannot declare its own connection to be the local desktop.
      const peer = { deliver() {}, ended() {} };
      expect(() => app.sessions.channels.connect(local.id, resource, peer)).toThrow("unavailable");
      app.sessions.channels.connect(local.id, resource, { ...peer, desktop: true }).close({ reason: "closed" });
    } finally { await endpoint.close(); }
  } finally { await app.close(); rmSync(root, { recursive: true, force: true }); }
});
