import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pluginNamespace, type Json, type ResourceRef } from "@asterism-app/sdk/contracts";
import { definePlugin, type PluginContext, type SessionExecutor } from "@asterism-app/sdk/runtime";
import { AgentInputMessage, CreateAgent, CreateReactor, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { agentServices } from "@asterism-app/builtin-api/runtime";
import { ConfigureMeshConnection, CreateMesh, CreateMeshChannel, DeleteMeshChannel, MeshChannelChanged, MeshList, MeshGetProfile, MeshView, RenameMeshChannel, SelectMeshChannel } from "../../../../packages/builtin/src/mesh/contract.ts";
import { BuiltinApplicationService as ApplicationService, configureBuiltin } from "../../../../packages/builtin/src/testing.ts";
import builtinStorage from "../../../../packages/builtin/src/storage.ts";
import * as runtimeModules from "./loader.ts";
import { AgentCapabilities } from "../execution/capabilities.ts";
import type { ModelAdapter } from "../model/contract.ts";
import type { SessionChanged } from "../shared/session.ts";
import { openDatabase } from "../runtime/storage.ts";
import { pluginStorages } from "../storage/application.ts";

const roots: string[] = [], apps: ApplicationService[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function open(root = mkdtempSync(join(tmpdir(), "asterism-mesh-")), onSessionChanged?: (event: SessionChanged) => void) {
  if (!roots.includes(root)) roots.push(root);
  let plugin!: PluginContext, modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  const original = runtimeModules.loadPlugins;
  const capture = vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
    modules = original(...args); return modules;
  });
  const adapter: ModelAdapter = { format: () => "test/1", validate() {}, prepare: () => ({
    async *stream() { yield { type: "finish", reason: "stop", usage: null }; },
  }) };
  const app = new ApplicationService(root, { onSessionChanged, adapterFactory: () => adapter, plugins: [
    definePlugin({ namespace: pluginNamespace("test.mesh"), setup(context) { plugin = context; return {}; } }),
  ] }); apps.push(app);
  capture.mockRestore();
  const session = (name: string) => plugin.session(app.sessions.tree.create(name));
  const agent = (session: SessionExecutor, title: string, type = "general") =>
    session.create(CreateAgent, { title, selection: { agent: type, model: null, thinking: null } });
  const mesh = (session: SessionExecutor) => session.create(CreateMesh, {});
  const capabilities = (caller: ResourceRef) => {
    const state = app.sessions.tree.workbench(caller.sessionId);
    const linked = new Set(state.links.filter(link => link.receiverId === caller.id).map(link => link.resourceId));
    return new AgentCapabilities(modules.resources, modules.tools, state.objects.filter(object => linked.has(object.id)), () => true,
      { ref: { sessionId: caller.sessionId, id: caller.id, kind: caller.kind }, title: state.objects.find(object => object.id === caller.id)!.title });
  };
  const view = (ref: ResourceRef) => MeshView.schema.parse(
    app.sessions.current(ref.sessionId).workbench.objects.find(object => object.id === ref.id)!.presentation.data);
  const channel = async (session: SessionExecutor, mesh: ResourceRef, title = "Research") => {
    await session.invoke(CreateMeshChannel, mesh, { title });
    return view(mesh).channelId!;
  };
  return { root, app, plugin, session, agent, mesh, capabilities, view, channel };
}
async function call(capabilities: AgentCapabilities, mesh: ResourceRef, name: string, target: Json = null, args: Json = {}) {
  const prepared = capabilities.resolve(mesh.id, name, target, args);
  return "execute" in prepared ? prepared.execute(new AbortController().signal) : prepared;
}
const list = async (capabilities: AgentCapabilities, mesh: ResourceRef, channelId: string) => {
  const data = MeshList.schema.parse((await call(capabilities, mesh, "list", { channelId })).data);
  if (!("agents" in data)) throw new Error("Expected channel members.");
  return data.agents;
};
const profile = async (capabilities: AgentCapabilities, mesh: ResourceRef, target: Json = null) =>
  MeshGetProfile.schema.parse((await call(capabilities, mesh, "mesh_get_profile", target)).data);
const disconnected = { kind: "failed", error: { code: "mesh_channel_not_connected" } };

describe("Mesh resource routing", () => {
  it("lists channels before connection and lets an authorized Agent switch or disconnect only its Mesh", async () => {
    const f = open(), s = f.session("Caller"), other = f.session("Other");
    const caller = await f.agent(s, "Ada"), published = await f.agent(other, "Atlas");
    const mesh = await f.mesh(s), remote = await f.mesh(other);
    s.link(caller, mesh); other.link(remote, published);
    const channelId = await f.channel(other, remote, "Shared");
    const disconnectedRequest = f.capabilities(caller);
    expect(await call(disconnectedRequest, mesh, "list")).toMatchObject({
      kind: "succeeded", data: { channels: [{ id: channelId, title: "Shared" }] },
    });
    expect(await call(disconnectedRequest, mesh, "mesh_switch", { channelId }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_switch_disabled" } });
    expect(f.view(mesh).channelId).toBeNull();

    await s.invoke(ConfigureMeshConnection, mesh, { allowAgentSwitch: true });
    const joining = f.capabilities(caller);
    expect(await call(joining, mesh, "mesh_switch", { channelId: "missing" }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_channel_not_found" } });
    expect(await call(joining, mesh, "mesh_switch", { channelId })).toMatchObject({ kind: "succeeded", data: { changed: true } });
    expect(await joining.inspect(mesh.id)).toMatchObject({ data: { state: { channel: { id: channelId, title: "Shared" } } } });
    expect(await call(joining, mesh, "list", { channelId })).toMatchObject(disconnected);

    const leaving = f.capabilities(caller);
    expect((await list(leaving, mesh, channelId)).map(agent => agent.title)).toEqual(["Atlas"]);
    expect(await call(leaving, mesh, "mesh_switch")).toMatchObject({ kind: "succeeded", data: { changed: true } });
    expect(await call(leaving, mesh, "mesh_switch")).toMatchObject({ kind: "succeeded", data: { changed: false } });
    expect(await leaving.inspect(mesh.id)).toMatchObject({ data: { state: { channel: null } } });
    expect(f.view(remote)).toMatchObject({ channelId, allowAgentSwitch: false });
    expect(f.app.sessions.tree.nodes(s.id).filter(node => node.contract === MeshChannelChanged.id).map(node => node.data)).toEqual([
      { from: null, to: { id: channelId, title: "Shared" } },
      { from: { id: channelId, title: "Shared" }, to: null },
    ]);
    await s.invoke(ConfigureMeshConnection, mesh, { allowAgentSwitch: false });
    expect(await call(f.capabilities(caller), mesh, "mesh_switch", { channelId }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_switch_disabled" } });
  });

  it("starts a new Mesh on the saved channel without copying profiles or fabricating a switch", async () => {
    const f = open(), s = f.session("Source"), mesh = await f.mesh(s), agent = await f.agent(s, "Ada");
    s.link(mesh, agent); s.link(agent, mesh);
    const channelId = await f.channel(s, mesh, "Saved"), joinedAt = f.app.sessions.tree.cursor(mesh.sessionId);
    await call(f.capabilities(agent), mesh, "mesh_set_profile", null, { description: "Source only" });
    await s.invoke(ConfigureMeshConnection, mesh, { allowAgentSwitch: true });
    const saved = await f.app.sessions.execute({ type: "template.save", sessionId: mesh.sessionId,
      objectIds: [mesh.id, agent.id], title: "Team", folderId: null });
    if (saved.kind !== "template.saved") throw new Error("Expected a saved template.");
    const switchedTo = await f.channel(s, mesh, "New");
    await s.invoke(SelectMeshChannel, mesh, { channelId: switchedTo });
    const changes = (id: string) => f.app.sessions.tree.nodes(id).filter(node => node.contract === MeshChannelChanged.id);
    expect(changes(mesh.sessionId).map(node => node.data)).toEqual([
      { from: null, to: { id: channelId, title: "Saved" } },
      { from: { id: channelId, title: "Saved" }, to: { id: switchedTo, title: "New" } },
    ]);
    await f.app.sessions.execute({ type: "select", sessionId: mesh.sessionId, nodeId: joinedAt });
    expect(f.view(mesh).channelId).toBe(switchedTo);

    const start = async () => {
      const started = await f.app.sessions.execute({ type: "template.start", templateId: saved.templateId });
      if (started.kind !== "accepted") throw new Error("Expected a new session.");
      const { sessionId } = started;
      const { objects } = f.app.sessions.tree.workbench(sessionId);
      const ref = (kind: string) => ({ sessionId, kind, id: objects.find(object => object.kind === kind)!.id });
      return { mesh: ref(mesh.kind), agent: ref(agent.kind) };
    };
    const created = await start();
    expect(f.view(created.mesh)).toMatchObject({ channelId, allowAgentSwitch: false });
    expect(changes(created.mesh.sessionId)).toEqual([]);
    expect(await list(f.capabilities(created.agent), created.mesh, channelId)).toEqual([expect.objectContaining({ descriptions: [] })]);
    expect(f.view(created.mesh).channels.find(channel => channel.id === channelId)?.agents).toBe(1);

    await s.invoke(DeleteMeshChannel, mesh, { channelId });
    expect(f.view((await start()).mesh).channelId).toBeNull();
  });

  it("links a Mesh without joining a channel and defers connection changes to the next request", async () => {
    const f = open(), s = f.session("Setup"), a = await f.agent(s, "Ada"), mesh = await f.mesh(s);
    expect(f.view(mesh)).toMatchObject({ channelId: null, channels: [] });
    s.link(a, mesh); s.link(mesh, a);
    const before = f.capabilities(a);
    const target = { title: "Ada" };
    for (const [tool, address, args] of [
      ["list", { channelId: "not-connected" }, {}],
      ["mesh_get_profile", null, {}],
      ["mesh_set_profile", null, { description: "Not yet connected" }],
      ["send", target, { parts: [{ kind: "text", text: "Hello" }] }],
      ["peek", target, { question: "What arrived?" }],
    ] satisfies [string, Json, Json][]) {
      expect(await call(before, mesh, tool, address, args)).toMatchObject(disconnected);
    }

    const channelId = await f.channel(s, mesh);
    expect(await call(before, mesh, "list", { channelId })).toMatchObject(disconnected);
    expect(await list(f.capabilities(a), mesh, channelId)).toEqual([{ title: "Ada", id: 0, type: "general", descriptions: [] }]);
    expect(f.view(await f.mesh(s))).toMatchObject({ channelId: null, channels: [{ id: channelId, agents: 1 }] });
  });

  it("restores the selected channel and task descriptions from pre-template Mesh state", async () => {
    const f = open(), s = f.session("Existing"), mesh = await f.mesh(s), agent = await f.agent(s, "Ada");
    s.link(mesh, agent); s.link(agent, mesh);
    const channelId = await f.channel(s, mesh);
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    const db = openDatabase(f.root);
    try {
      db.prepare("DELETE FROM plugin_current_data_versions WHERE plugin_id = ? AND storage_id = ?").run("asterism.builtin", "mesh");
      db.prepare("DELETE FROM session_data WHERE session_id = ? AND object_id = ?").run(mesh.sessionId, mesh.id);
      db.prepare("INSERT INTO session_data VALUES (?, ?, ?, ?)").run(mesh.sessionId, mesh.id, "asterism.builtin/mesh.state",
        JSON.stringify({ channelId, profiles: { [JSON.stringify([agent.sessionId, agent.id])]: "Investigate messaging" } }));
    } finally { db.close(); }
    pluginStorages(f.root, "asterism.builtin", builtinStorage)
      .find(store => store.id === "current-data:asterism.builtin/mesh")!.inspect()!.apply();
    const restored = open(f.root);
    expect(restored.view(mesh).channelId).toBe(channelId);
    expect((await list(restored.capabilities(agent), mesh, channelId))[0]?.descriptions).toEqual(["Investigate messaging"]);
  });

  it("disconnects all Meshes selecting a deleted channel without rerouting links or reviving it on restart", async () => {
    const f = open(), left = f.session("Left"), right = f.session("Right");
    const a = await f.agent(left, "Ada"), b = await f.agent(right, "Atlas");
    const ma = await f.mesh(left), mb = await f.mesh(right), other = await f.mesh(left);
    const shared = await f.channel(left, ma);
    await right.invoke(SelectMeshChannel, mb, { channelId: shared });
    const remaining = await f.channel(left, other, "Other");
    left.link(a, ma); right.link(mb, b);
    const captured = f.capabilities(a);
    await left.invoke(DeleteMeshChannel, ma, { channelId: shared });
    expect((await list(captured, ma, shared)).map(agent => agent.title)).toEqual(["Atlas"]);
    expect(await call(f.capabilities(a), ma, "list", { channelId: shared })).toMatchObject(disconnected);
    for (const mesh of [ma, mb]) {
      expect(f.view(mesh)).toMatchObject({ channelId: null, channels: [{ id: remaining, title: "Other", agents: 0 }] });
    }
    expect(f.view(other).channelId).toBe(remaining);

    const replacement = await f.channel(left, ma);
    expect(await list(f.capabilities(a), ma, replacement)).toEqual([]);
    await right.invoke(SelectMeshChannel, mb, { channelId: replacement });
    expect((await list(f.capabilities(a), ma, replacement)).map(agent => agent.title)).toEqual(["Atlas"]);

    await left.invoke(DeleteMeshChannel, ma, { channelId: remaining });
    await left.invoke(DeleteMeshChannel, ma, { channelId: replacement });
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    const restored = open(f.root);
    expect(restored.view(mb)).toMatchObject({ channelId: null, channels: [] });
    expect(await call(restored.capabilities(a), ma, "list", { channelId: replacement })).toMatchObject(disconnected);
  });

  it("discovers only exposed Agents across sessions and does not grant the reverse link", async () => {
    const f = open(), left = f.session("Left"), right = f.session("Right");
    const a = await f.agent(left, "Ada"), b = await f.agent(right, "Atlas", "explorer");
    const ma = await f.mesh(left), mb = await f.mesh(right);
    const channelId = await f.channel(left, ma);
    await right.invoke(SelectMeshChannel, mb, { channelId });
    left.link(a, ma); right.link(mb, b);
    expect(await list(f.capabilities(a), ma, channelId)).toEqual([{ title: "Atlas", id: 0, type: "explorer", descriptions: [] }]);
    expect(await call(f.capabilities(b), mb, "list")).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(await profile(f.capabilities(a), ma)).toEqual({ title: "Ada", id: null, type: "general", descriptions: [], published: false });
    expect(f.view(ma).channels).toEqual([{ id: channelId, title: "Research", agents: 1 }]);
  });

  it("keeps descriptions local to each Mesh while deduplicating multiple routes and reading current values", async () => {
    const f = open(), s = f.session("Profiles"), a = await f.agent(s, "Atlas");
    const first = await f.mesh(s), second = await f.mesh(s);
    const shared = await f.channel(s, first);
    await s.invoke(SelectMeshChannel, second, { channelId: shared });
    s.link(a, first); s.link(a, second); s.link(first, a);
    const beforeExposure = f.capabilities(a);
    s.link(second, a);
    expect(await call(beforeExposure, second, "mesh_set_profile", null, { description: "Implement messaging" }))
      .toMatchObject({ kind: "succeeded", data: { published: false } });
    expect(await profile(beforeExposure, second)).toMatchObject({ id: 0, descriptions: ["Implement messaging"], published: false });
    expect((await profile(beforeExposure, first, { title: "Atlas" })).descriptions).toEqual([]);
    const captured = f.capabilities(a);
    expect(await call(captured, first, "mesh_set_profile", null, { description: "Investigate login" }))
      .toMatchObject({ kind: "succeeded", data: { published: true } });
    expect(await list(captured, first, shared)).toEqual([
      { title: "Atlas", id: 0, type: "general", descriptions: ["Investigate login", "Implement messaging"] },
    ]);
    expect((await profile(captured, first)).descriptions).toEqual(["Investigate login"]);
    expect(await profile(captured, second)).toMatchObject({ descriptions: ["Implement messaging"], published: true });
    expect(await call(captured, first, "mesh_set_profile", { title: "Other" }, { description: "Spoof" }))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_arguments" } });
    const implementation = await f.channel(s, second, "Implementation");
    expect((await list(f.capabilities(a), first, shared))[0]!.descriptions).toEqual(["Investigate login"]);
    expect((await list(f.capabilities(a), second, implementation))[0]!.descriptions).toEqual(["Implement messaging"]);
    expect(f.view(first).channels.map(channel => channel.agents)).toEqual([1, 1]);
  });

  it("keeps omitted IDs bound to zero after that Agent leaves and retains the survivor's ID across restart", async () => {
    const f = open(), s = f.session("Names");
    const caller = await f.agent(s, "Caller"), a = await f.agent(s, "Atlas"), b = await f.agent(s, "Atlas");
    const mesh = await f.mesh(s); s.link(caller, mesh); s.link(mesh, a); s.link(mesh, b);
    const channelId = await f.channel(s, mesh);
    expect((await list(f.capabilities(caller), mesh, channelId)).map(agent => agent.id)).toEqual([0, 1]);
    s.unlink(mesh, a);
    expect(await call(f.capabilities(caller), mesh, "mesh_get_profile", { title: "Atlas" }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_member_not_found", message: expect.stringContaining("id 0") } });
    expect(await profile(f.capabilities(caller), mesh, { title: "Atlas", id: 1 })).toMatchObject({ id: 1 });
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    const restored = open(f.root);
    expect((await list(restored.capabilities(caller), mesh, channelId)).map(agent => agent.id)).toEqual([1]);
    const session = restored.plugin.session(s.id), next = await restored.agent(session, "Atlas");
    session.link(mesh, next);
    expect((await list(restored.capabilities(caller), mesh, channelId)).map(agent => agent.id)).toEqual([1, 2]);
  });

  it("captures the channel and member scope before a switch and exposes the new selection on the next request", async () => {
    const f = open(), s = f.session("Switch"), other = f.session("Other");
    const a = await f.agent(s, "Ada"), b = await f.agent(other, "Atlas"), ma = await f.mesh(s), mb = await f.mesh(other);
    const channelId = await f.channel(s, ma);
    await other.invoke(SelectMeshChannel, mb, { channelId });
    s.link(a, ma); other.link(mb, b);
    const captured = f.capabilities(a);
    const newChannel = await f.channel(s, ma, "New");
    expect((await list(captured, ma, channelId)).map(agent => agent.title)).toEqual(["Atlas"]);
    expect(await call(captured, ma, "list", { channelId: newChannel }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_channel_not_captured" } });
    expect(await list(f.capabilities(a), ma, newChannel)).toEqual([]);
    await s.invoke(SelectMeshChannel, ma, { channelId });
    const capturedBeforeDetach = f.capabilities(a);
    other.unlink(mb, b);
    expect((await list(capturedBeforeDetach, ma, channelId)).map(agent => agent.title)).toEqual(["Atlas"]);
    expect(await list(f.capabilities(a), ma, channelId)).toEqual([]);
    expect(await call(f.capabilities(a), ma, "mesh_get_profile", { title: "Atlas" }))
      .toMatchObject({ kind: "rejected", error: { code: "mesh_member_not_found" } });
  });

  it("lets a Reactor address Agents without publishing it or giving it a profile", async () => {
    const f = open(), s = f.session("Sender"), other = f.session("Recipient");
    const a = await s.create(CreateReactor, { title: "Ada", selection: { agent: "general", model: null, thinking: null } });
    const b = await f.agent(other, "Atlas"), hidden = await f.agent(other, "Hidden");
    const ma = await f.mesh(s), mb = await f.mesh(other); s.link(a, ma); s.link(ma, a); other.link(mb, b);
    const channelId = await f.channel(s, ma);
    await other.invoke(SelectMeshChannel, mb, { channelId });
    await f.app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
      id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, transport: "http", compaction: "summary", compatibility: [], apiKey: "",
    } });
    await f.app.configuration.execute({ type: "languageModel.save", id: null, value: {
      providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [] }, generation: { temperature: null, topP: null, maxOutputTokens: null },
    } });
    await configureBuiltin(f.app, { type: "role.save", id: "default", value: { id: "default", model: "test/test" } });
    const captured = f.capabilities(a);
    expect((await list(captured, ma, channelId)).map(agent => agent.title)).toEqual(["Atlas"]);
    expect(await profile(captured, ma, { title: "Atlas" })).toMatchObject({ title: "Atlas", id: 0 });
    const requiresAgent = { kind: "rejected", error: { code: "mesh_profile_requires_agent" } };
    expect(await call(captured, ma, "mesh_get_profile")).toMatchObject(requiresAgent);
    expect(await call(captured, ma, "mesh_set_profile", null, { description: "Spoof" })).toMatchObject(requiresAgent);
    const parts: AgentInputPart[] = [{ kind: "text" as const, text: "Review login" },
      { kind: "file-reference" as const, filename: "evidence.zip",
        ref: { source: { sessionId: s.id, id: "original-directory", kind: "asterism.builtin/directory" }, locator: { path: "evidence.zip" } } }];
    const missing = { kind: "rejected", error: { code: "mesh_member_not_found" } };
    expect(await call(captured, ma, "send", { title: hidden.title }, { parts })).toMatchObject(missing);
    expect(await call(captured, ma, "send", { title: "Atlas" }, { parts })).toMatchObject({ kind: "succeeded" });
    expect(other.snapshot().records.query(AgentInputMessage, { scope: "timeline" }).map(record => record.status === "known" ? record.data : null)).toContainEqual(
      expect.objectContaining({ parts, sender: expect.objectContaining({ name: "Ada", resource: expect.objectContaining({ kind: a.kind }), mesh: { channel: "Research", id: null } }) }));
    const services = agentServices(f.plugin), resolvePeek = services.peek.bind(services), inputs: unknown[] = [];
    // The service binds the target; the bound client receives the question.
    const peek = vi.spyOn(services, "peek").mockImplementation(ref => {
      const client = resolvePeek(ref);
      return { ...client, run: (input, options) => { inputs.push(input); return client.run(input, options); } };
    });
    await call(captured, ma, "peek", { title: "Atlas" }, { question: "What arrived?" });
    expect(peek).toHaveBeenCalledWith({ sessionId: b.sessionId, id: b.id, kind: b.kind });
    expect(inputs).toEqual([expect.objectContaining({ question: "What arrived?" })]);
    expect(await call(captured, ma, "peek", { title: hidden.title }, { question: "Hidden?" })).toMatchObject(missing);
    expect(peek).toHaveBeenCalledTimes(1);
  });

  it("removes archived members from card counts and resets a name only after every member leaves", async () => {
    const f = open(), left = f.session("Left"), right = f.session("Right");
    const caller = await f.agent(left, "Ada"), b = await f.agent(right, "Atlas"), ma = await f.mesh(left), mb = await f.mesh(right);
    const channelId = await f.channel(left, ma, "Original");
    await right.invoke(SelectMeshChannel, mb, { channelId });
    left.link(caller, ma); right.link(mb, b);
    await left.invoke(RenameMeshChannel, ma, { channelId, title: "Research" });
    expect(f.view(mb).channels[0]).toEqual({ id: channelId, title: "Research", agents: 1 });
    await f.app.sessions.execute({ type: "archive", sessionId: right.id });
    expect(f.view(ma).channels[0]!.agents).toBe(0);
    const replacement = await f.agent(left, "Atlas"); left.link(ma, replacement);
    expect((await list(f.capabilities(caller), ma, channelId))[0]!.id).toBe(0);
    await f.app.sessions.execute({ type: "restore", sessionId: right.id });
    expect((await list(f.capabilities(caller), ma, channelId)).map(agent => agent.id).sort()).toEqual([0, 1]);
  });

  it("reattaches a Mesh after the previous instance finishes retirement", async () => {
    let complete!: () => void;
    const retired = new Promise<void>(resolve => { complete = resolve; });
    const f = open(undefined, event => { if (event.kind === "session.progress" && !event.timelineBusy) complete(); });
    const s = f.session("History"), a = await f.agent(s, "Atlas");
    const before = s.snapshot().position.nodeId, mesh = await f.mesh(s);
    const channelId = await f.channel(s, mesh);
    s.link(a, mesh); s.link(mesh, a);
    const attached = s.snapshot().position.nodeId;
    await f.app.sessions.execute({ type: "watch", sessionId: s.id });
    await f.app.sessions.execute({ type: "select", sessionId: s.id, nodeId: before });
    await retired;
    await f.app.sessions.execute({ type: "select", sessionId: s.id, nodeId: attached });
    expect(await list(f.capabilities(a), mesh, channelId)).toEqual([{ title: "Atlas", id: 0, type: "general", descriptions: [] }]);
    expect(await list(f.capabilities(a), mesh, channelId)).toHaveLength(1);
    expect(f.view(mesh).channels[0]!.agents).toBe(1);
  });
});
