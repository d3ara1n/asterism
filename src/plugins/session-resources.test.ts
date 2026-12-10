import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { contentRefSchema, defineCreation, defineAction, defineRecord, defineImplementation, defineTool, pluginNamespace, thinkingLevels, type ContentRef, type Json, type ResourceRef } from "@asterism-app/sdk/contracts";
import { definePlugin, defineModule, implementCreation, implementResource, implementPreparer, implementTool, type PluginContext, type PluginDefinition, type ObjectExecutor, type ToolSession, defineTopLevelTool, UsageQueryError } from "@asterism-app/sdk/runtime";
import { agentCreations, defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { CreateAgent, ReadAgentCreations, SubmitAgentInput, ConfigureAgent, AgentTurnEnded, AgentToolReport, decodeExecution } from "@asterism-app/builtin-api/contracts";
import { CreateNote } from "../../packages/builtin/src/notes/contract.ts";
import { ConfigureAlarm, ConfigureTimer, ControlTimer, SetAlarmEnabled } from "../../packages/builtin/src/schedules/contract.ts";
import { BuiltinApplicationService as ApplicationService, configureBuiltin } from "../../packages/builtin/src/testing.ts";
import type { ModelAdapter, ModelEvent } from "../model/contract.ts";
import { placementGap } from "../shared/workbench-layout.ts";

const ns = pluginNamespace("test.resources");
const Item = ns.resource("item", z.strictObject({}));
const State = ns.data("state", z.number());
const View = ns.data("view", z.object({ value: z.number() }));
const Create = defineCreation(Item, { id: ns.name("create"), schema: z.number().transform(value => value + 1) });
const roots: string[] = [], apps: ApplicationService[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function open(options: { prepare?: (signal: AbortSignal) => Promise<void>; create?: (object: ObjectExecutor) => void; plugins?: PluginDefinition[]; adapter?: ModelAdapter } = {}) {
  let plugin!: PluginContext;
  const definition = definePlugin({ namespace: ns, setup(context) {
    plugin = context;
    return { resources: [implementResource(Item, View, {
      links: { receive: true },
      creation: implementCreation(Create, {
        async prepare(_value, { signal }) { await options.prepare?.(signal); return { action: "accept" }; },
        create(value, object) { object.commit(writer => { writer.set(State, value); }); options.create?.(object); return { title: "Item", data: {} }; },
      }),
      project: (_data, object) => ({ value: object.get(State)! }),
      inspect: async (_data, object) => ({ value: object.get(State)! }),
    })], modules: [defineAgentCreation({ id: ns.name("new"), creation: Create, description: "Create an item.",
      inputSchema: z.strictObject({ initial: z.number(), sources: z.array(z.string()).optional() }),
      toInput: ({ initial }) => initial, toOptions: ({ sources }) => ({ resources: sources }) })] };
  } });
  const root = mkdtempSync(join(tmpdir(), "asterism-session-resources-")); roots.push(root);
  const app = new ApplicationService(root, { plugins: [definition, ...options.plugins ?? []], adapterFactory: options.adapter ? () => options.adapter! : undefined }); apps.push(app);
  const sessionId = app.sessions.tree.create("Resources");
  return { app, root, sessionId, plugin, session: plugin.session(sessionId) };
}
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
async function model(app: ApplicationService) {
  await app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
    id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, compatibility: [], apiKey: "",
  } });
  const saved = await app.configuration.execute({ type: "languageModel.save", id: null, value: {
    providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
    capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] }, generation: { temperature: null, topP: null, maxOutputTokens: null },
  } });
  return { provider: "test", model: "test" };
}
function adapter(next: () => { name: string; args: Json }[]): ModelAdapter {
  return { format: () => "test/1", validate() {}, prepare() {
    const calls = next();
    return { async *stream() {
      for (const [index, call] of calls.entries()) {
        yield { type: "part.start" as const, part: { id: `p${index}`, kind: "toolcall" as const, inputKind: "structured", name: call.name, callId: `call${index}` } };
        yield { type: "part.end" as const, partId: `p${index}`, input: { kind: "structured", value: call.args } };
      }
      yield { type: "finish" as const, reason: "tool-calls", usage: null };
    } };
  } };
}
function runner(f: ReturnType<typeof open>, actor: ResourceRef, target: Awaited<ReturnType<typeof model>>) {
  return (allow?: string[]) => f.plugin.execution.run({ access: actor, interactive: true, target,
    requestParentId: f.session.snapshot().position.nodeId, system: { blocks: [] }, messages: [], tools: { allow },
    signal: new AbortController().signal, observer: { event() {} },
  });
}

describe("SDK session resource lifetimes", () => {
  // Role changes and edited lists must affect the next request, while inspection remains informative and calls enforce the captured policy.
  it("keeps resource discovery intact and rejects calls with the captured role while passing role identity to tools", async () => {
    const extension = pluginNamespace("test.resource-policy");
    const resultSchema = z.string().nullable().describe("Calling Agent role.");
    const tool = defineImplementation({
      ...extension.data("role", resultSchema), resource: Item,
      tool: defineTool({ id: extension.name("tool"), name: "resource_role", description: "Read the calling role.", guidelines: [],
        argsSchema: z.strictObject({}).describe("No arguments.") }),
      targetSchema: z.null().describe("The whole resource."), effect: "read", execution: "parallel",
    });
    let called = 0, role = "general", changeDuringRequest = true, createOnRequest = false;
    const policy: { allow?: string[]; exclude?: string[] } = { exclude: [Item.kind] };
    let resource!: ResourceRef;
    const f = open({ plugins: [definePlugin({ namespace: extension, modules: [defineModule(() => ({
      tools: [implementTool(tool, { async call(_data, _target, _args, { caller }) {
        called++; return { kind: "succeeded", data: caller.agent ?? null };
      } })],
      topLevelTools: [defineTopLevelTool({
        id: extension.name("top"), name: "calling_role", description: "Read the calling role.", guidelines: [],
        argsSchema: z.strictObject({}).describe("No arguments."), resultSchema, effect: "read", execution: "parallel",
        async execute(_args, { caller }) { return { kind: "succeeded", data: caller.agent ?? null }; },
      })],
    }))] })], adapter: adapter((): { name: string; args: Json }[] => {
      if (changeDuringRequest) {
        role = "explorer"; policy.exclude!.splice(0); changeDuringRequest = false;
      }
      return [
        { name: "resource_list", args: {} },
        { name: "resource_inspect", args: { resource_id: resource.id } },
        { name: "resource_call", args: { resource_id: resource.id, tool: "resource_role" } },
        { name: "calling_role", args: {} },
        { name: "creation_list", args: {} },
        { name: "creation_inspect", args: { creation_id: ns.name("new") } },
        ...(createOnRequest ? [{ name: "resource_create", args: { creation_id: ns.name("new"), input: { initial: 12 } } }] : []),
      ];
    }) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    resource = await f.session.create(Create, 7); f.session.link(actor, resource);
    const run = () => f.plugin.execution.run({ access: actor, agent: role, resources: policy, interactive: true, target,
      requestParentId: null, system: { blocks: [] }, messages: [], signal: new AbortController().signal, observer: { event() {} } });
    const first = await run();
    const notice = 'Agent role "general" cannot call tools on this resource.';
    expect(first.tools[0]!.data).toEqual({ resources: [{ resource_id: resource.id, type: Item.kind, title: "Item", state: { value: 8 }, notice }] });
    expect(first.tools[1]).toMatchObject({ kind: "succeeded", data: {
      resource_id: resource.id, state: { value: 8 }, tools: [{ name: "resource_role" }],
      notice: 'Agent role "general" cannot call tools on this resource.',
    } });
    expect(first.tools[2]).toMatchObject({ kind: "rejected", error: { code: "access_denied",
      message: 'Agent role "general" cannot call tools on this resource.' } });
    expect(first.tools[3]).toMatchObject({ kind: "succeeded", data: "general" });
    expect(called).toBe(0);
    expect(first.tools[4]).toMatchObject({ kind: "succeeded", data: expect.arrayContaining([
      { id: ns.name("new"), resourceKind: Item.kind, description: "Create an item.", notice },
      { id: "asterism.builtin/note.create", resourceKind: "asterism.builtin/note", description: expect.any(String) },
    ]) });
    expect(first.tools[5]).toMatchObject({ kind: "succeeded", data: {
      id: ns.name("new"), resourceKind: Item.kind, notice, input: { type: "object" },
    } });

    const next = await run();
    expect(next.tools[0]!.data).toEqual({ resources: [{ resource_id: resource.id, type: Item.kind, title: "Item", state: { value: 8 } }] });
    expect(next.tools[1]!.data).not.toHaveProperty("notice");
    expect(next.tools[2]).toMatchObject({ kind: "succeeded", data: "explorer" });
    expect(next.tools[3]).toMatchObject({ kind: "succeeded", data: "explorer" });
    expect(next.tools[4]!.data).toContainEqual({ id: ns.name("new"), resourceKind: Item.kind, description: "Create an item." });
    expect(next.tools[5]!.data).not.toHaveProperty("notice");
    expect(called).toBe(1);

    policy.allow = []; delete policy.exclude;
    expect((await run()).tools[2]).toMatchObject({ kind: "rejected", error: { message: 'Agent role "explorer" cannot call tools on this resource.' } });
    policy.allow = [Item.kind];
    expect((await run()).tools[2]).toMatchObject({ kind: "succeeded", data: "explorer" });
    policy.allow = ["test/other"];
    expect((await run()).tools[2]).toMatchObject({ kind: "rejected" });
    delete policy.allow;
    expect((await run()).tools[2]).toMatchObject({ kind: "succeeded", data: "explorer" });
    expect(called).toBe(3);

    policy.allow = []; createOnRequest = true;
    const restrictedCreation = await run();
    expect(restrictedCreation.tools[6]).toMatchObject({ kind: "succeeded", data: { type: Item.kind, title: "Item" } });
  });

  it.each(["cancel", "failure"] as const)("releases pending link holds when a captured request ends by %s", async mode => {
    const entered = latch(), finish = latch();
    const f = open({ adapter: { format: () => "interrupted", validate() {}, prepare() {
      return { async *stream(signal): AsyncIterable<ModelEvent> {
        yield { type: "part.start", part: { id: "text", kind: "text" } };
        entered.release();
        await finish.promise;
        signal.throwIfAborted();
        throw new Error("Provider failed.");
      } };
    } } });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    f.session.link(actor, resource);
    const controller = new AbortController();
    const work = f.plugin.execution.run({ access: actor, interactive: false, target, requestParentId: null,
      system: { blocks: [] }, messages: [], signal: controller.signal, observer: { event() {} } });
    try {
      await entered.promise;
      f.session.remove(resource);
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toHaveLength(1);
      if (mode === "cancel") controller.abort();
    } finally { finish.release(); }
    expect((await work).reason).toBe(mode === "cancel" ? "cancelled" : "failed");
    expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toBeUndefined();
  });

  it("projects directed pending links independently and keeps old holds valid across relinking", async () => {
    const entered = [latch(), latch()], finish = [latch(), latch()];
    let request = 0;
    const f = open({ adapter: { format: () => "links", validate() {}, prepare() {
      const index = request++;
      return { async *stream(): AsyncIterable<ModelEvent> {
        if (index < 2) { entered[index]!.release(); await finish[index]!.promise; }
        yield { type: "part.start", part: { id: "call", kind: "toolcall", inputKind: "structured", callId: "call", name: "resource_list" } };
        yield { type: "part.end", partId: "call", input: { kind: "structured", value: {} } };
        yield { type: "finish", reason: "tool-calls", usage: null };
      } };
    } } });
    const target = await model(f.app);
    const firstOwner = await f.session.create(Create, 0), secondOwner = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    f.session.link(firstOwner, resource); f.session.link(secondOwner, resource);
    const first = runner(f, firstOwner, target)(), second = runner(f, secondOwner, target)();
    try {
      await Promise.all(entered.map(gate => gate.promise));
      f.session.unlink(firstOwner, resource);
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toEqual([
        { receiverId: firstOwner.id, resourceId: resource.id, holds: 1 },
      ]);
      f.session.link(firstOwner, resource);
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toBeUndefined();
      f.session.unlink(firstOwner, resource);
      expect((await runner(f, firstOwner, target)()).tools[0]).toMatchObject({ data: { resources: [] } });
      finish[0]!.release();
      expect((await first).tools[0]).toMatchObject({ data: { resources: [{ resource_id: resource.id }] } });
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toBeUndefined();
      expect(f.app.sessions.tree.workbench(f.sessionId).links).toContainEqual({ receiverId: secondOwner.id, resourceId: resource.id });
    } finally { finish.forEach(gate => gate.release()); await Promise.allSettled([first, second]); }
  });

  it("retains tool attachments across temporary requests without appending conversation history", async () => {
    const scope = pluginNamespace("test.temporary");
    const Resource = scope.resource("resource", z.object({}));
    const CreateResource = defineCreation(Resource, { id: scope.name("create"), schema: z.object({}) });
    const File = defineImplementation({ ...scope.data("file", contentRefSchema.describe("Generated content.")), resource: Resource,
      tool: defineTool({ id: scope.name("generate"), name: "generate", description: "Generate a file.", guidelines: [],
        argsSchema: z.object({}).describe("No parameters.") }), targetSchema: z.null().describe("The resource."),
      effect: "read", execution: "parallel" });
    const plugin = definePlugin({ namespace: scope, setup() { return {
      resources: [implementResource(Resource, scope.data("view", z.object({})), {
        creation: implementCreation(CreateResource, { create: () => ({ title: "Generator", data: {} }) }),
        project: () => ({}), inspect: async () => ({}),
      })],
      tools: [implementTool(File, {
        async call(_data, _target, _args, { object }) {
          return { kind: "succeeded", data: await object.content.stage(new Uint8Array([1, 2, 3])) };
        },
        toModel: file => [{ kind: "file", file, mediaType: "image/png", filename: "result.png" }],
      })],
    }; } });
    let resourceId = "", request = 0;
    const seen: unknown[] = [];
    const calls = adapter(() => [{ name: "resource_call", args: { resource_id: resourceId, tool: "generate", args: {} } }]);
    const f = open({ plugins: [plugin], adapter: { format: () => "temporary", validate() {}, prepare(input) {
      seen.push(input.messages);
      if (request++ === 0) return calls.prepare(input);
      return { async *stream() {
        yield { type: "part.start", part: { id: "text", kind: "text" } };
        yield { type: "part.delta", partId: "text", delta: "Report" };
        yield { type: "part.end", partId: "text" };
        yield { type: "finish", reason: "stop", usage: null };
      } };
    } } });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const resource = await f.session.create(CreateResource, {}); resourceId = resource.id;
    f.session.link(actor, resource);
    const before = f.app.sessions.tree.nodes(f.sessionId).length;
    const requestOptions = { access: actor, target, interactive: false, requestParentId: null, system: { blocks: [] },
      signal: new AbortController().signal, observer: { event(): undefined {} } };
    let readAfterClose!: () => Promise<Uint8Array>;
    await f.plugin.content.withScope(async content => {
      const first = await f.plugin.execution.run({ ...requestOptions, messages: [] }, { content, output: content });
      expect(first.tools[0]?.kind).toBe("succeeded");
      const file = first.tools[0]!.data as ContentRef;
      readAfterClose = () => content.read(file);
      expect(await content.read(file)).toEqual(new Uint8Array([1, 2, 3]));
      const second = await f.plugin.execution.run({ ...requestOptions,
        messages: [{ kind: "input", parts: first.tools[0]!.model }] }, { content, output: content });
      expect(second.reason).toBe("completed");
    });
    expect(seen[1]).toEqual([{ kind: "input", parts: [{ kind: "file", data: new Uint8Array([1, 2, 3]),
      mediaType: "image/png", filename: "result.png" }] }]);
    expect(f.app.sessions.tree.nodes(f.sessionId)).toHaveLength(before);
    await expect(async () => readAfterClose()).rejects.toMatchObject({ code: "unavailable" });
  });

  it("retains files returned via resource_script files() through the request handover and delivers them to the model", async () => {
    const scope = pluginNamespace("test.script-files");
    const Resource = scope.resource("resource", z.object({}));
    const CreateResource = defineCreation(Resource, { id: scope.name("create"), schema: z.object({}) });
    const Capture = defineImplementation({
      ...scope.data("capture", z.strictObject({ byte: z.number(), file: contentRefSchema }).describe("Captured bytes.")),
      resource: Resource,
      tool: defineTool({ id: scope.name("capture"), name: "capture", description: "Capture an image.", guidelines: [],
        argsSchema: z.strictObject({ byte: z.number() }).describe("Payload byte.") }),
      targetSchema: z.null().describe("The resource."), effect: "read", execution: "parallel",
    });
    const plugin = definePlugin({ namespace: scope, setup() { return {
      resources: [implementResource(Resource, scope.data("view", z.object({})), {
        creation: implementCreation(CreateResource, { create: () => ({ title: "Camera", data: {} }) }),
        project: () => ({}), inspect: async () => ({}),
      })],
      tools: [implementTool(Capture, {
        async call(_data, _target, { byte }, { object }) {
          return { kind: "succeeded", data: { byte, file: await object.content.stage(new Uint8Array([byte])) } };
        },
        toModel: data => [{ kind: "file", file: data.file, mediaType: "image/png", filename: `shot-${data.byte}.png` }],
      })],
    }; } });
    let resourceId = "", request = 0;
    const seen: unknown[] = [];
    const calls = adapter(() => [{ name: "resource_script", args: { code: `
      const kept = await resources.get(${JSON.stringify(resourceId)}).capture({ args: { byte: 7 } });
      await resources.get(${JSON.stringify(resourceId)}).capture({ args: { byte: 9 } });
      return { shot: files(kept)[0] };
    ` } }]);
    const f = open({ plugins: [plugin], adapter: { format: () => "script-files", validate() {}, prepare(input) {
      seen.push(input.messages);
      if (request++ === 0) return calls.prepare(input);
      return { async *stream() {
        yield { type: "part.start", part: { id: "text", kind: "text" } };
        yield { type: "part.delta", partId: "text", delta: "Seen" };
        yield { type: "part.end", partId: "text" };
        yield { type: "finish", reason: "stop", usage: null };
      } };
    } } });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const resource = await f.session.create(CreateResource, {}); resourceId = resource.id;
    f.session.link(actor, resource);
    const requestOptions = { access: actor, target, interactive: false, requestParentId: null, system: { blocks: [] },
      signal: new AbortController().signal, observer: { event(): undefined {} } };
    await f.plugin.content.withScope(async content => {
      const first = await f.plugin.execution.run({ ...requestOptions, messages: [] }, { content, output: content });
      expect(first.tools[0]?.kind).toBe("succeeded");
      const second = await f.plugin.execution.run({ ...requestOptions,
        messages: [{ kind: "input", parts: first.tools[0]!.model }] }, { content, output: content });
      expect(second.reason).toBe("completed");
    });
    expect(seen[1]).toEqual([{ kind: "input", parts: [
      { kind: "text", text: JSON.stringify({ result: { shot: "[file:1]" }, logs: [], errors: [] }) },
      { kind: "text", text: "[file:1]" },
      { kind: "file", data: new Uint8Array([7]), mediaType: "image/png", filename: "shot-7.png" },
    ] }]);
  });

  it("filters interaction-required tools from discovery and rejects forced calls without entering their implementations", async () => {
    const scope = pluginNamespace("test.interaction");
    const Resource = scope.resource("resource", z.object({}));
    const CreateResource = defineCreation(Resource, { id: scope.name("create"), schema: z.object({}) });
    const emptyArgs = z.object({}).describe("No parameters.");
    const bool = z.boolean().describe("Whether interaction is available.");
    let entered = 0, advertised: string[] = [], resourceId = "";
    let ownerBusy: boolean | undefined;
    const Required = defineTool({ id: scope.name("required"), name: "required", description: "Require an answer.", guidelines: [],
      argsSchema: emptyArgs, requiresInteraction: true });
    const Dual = defineTool({ id: scope.name("dual"), name: "dual", description: "Run in either mode.", guidelines: [], argsSchema: emptyArgs });
    const plugin = definePlugin({ namespace: scope, setup() { return {
      resources: [implementResource(Resource, scope.data("view", z.object({})), {
        creation: implementCreation(CreateResource, { create: () => ({ title: "Interaction", data: {} }) }),
        project: () => ({}), inspect: async () => ({}),
      })],
      topLevelTools: [
        defineTopLevelTool({ ...Required, resultSchema: bool, effect: "read", execution: "parallel",
          async execute() { entered++; return { kind: "succeeded", data: true }; } }),
        defineTopLevelTool({ ...Dual, resultSchema: bool, effect: "read", execution: "parallel",
          async execute(_args, { interactive, object }) {
            ownerBusy = f.app.sessions.current(f.sessionId).progress.busyObjectIds.includes(object.ref.id);
            return { kind: "succeeded", data: interactive };
          } }),
      ],
      tools: [Required, Dual].map(tool => implementTool(defineImplementation({
        ...scope.data(`${tool.name}-result`, bool), resource: Resource, tool, targetSchema: z.null().describe("The resource."),
        effect: "read", execution: "parallel",
      }), { async call(_data, _target, _args, { interactive }) {
        if (tool === Required) entered++;
        return { kind: "succeeded", data: interactive };
      } })),
    }; } });
    const base = adapter((): { name: string; args: Json }[] => [
      { name: "resource_inspect", args: { resource_id: resourceId } },
      { name: "required", args: {} }, { name: "dual", args: {} },
      { name: "resource_call", args: { resource_id: resourceId, tool: "required", args: {} } },
      { name: "resource_call", args: { resource_id: resourceId, tool: "dual", args: {} } },
      { name: "resource_script", args: { code: `
        const inspection = await tools.resource_inspect({ resource_id: ${JSON.stringify(resourceId)} });
        const handle = resources.get(${JSON.stringify(resourceId)});
        const required = await handle.required({ args: {} });
        const top = await tools.dual({});
        const resource = await handle.dual({ args: {} });
        return {
          requiredBinding: typeof tools.required,
          required: { kind: required.kind, code: required.error.code },
          top: top.data, resource: resource.data,
          tools: inspection.data.tools.map(tool => ({ name: tool.name, requiresInteraction: tool.requiresInteraction })),
        };
      ` } },
    ]);
    const f = open({ plugins: [plugin], adapter: { ...base, prepare(input) {
      advertised = input.tools.map(tool => tool.name); return base.prepare(input);
    } } });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const resource = await f.session.create(CreateResource, {}); resourceId = resource.id;
    f.session.link(actor, resource);
    const result = await f.plugin.execution.run({ access: actor, interactive: false, target, requestParentId: null,
      system: { blocks: [] }, messages: [], signal: new AbortController().signal, observer: { event() {} } });
    expect(advertised).toContain("dual");
    expect(advertised).not.toContain("required");
    const inspected = result.tools[0]!.data as { tools: { name: string }[] };
    expect(inspected.tools.map(tool => tool.name)).toEqual(["dual"]);
    expect(result.tools[1]).toMatchObject({ kind: "rejected", error: { code: "interaction_unavailable" } });
    expect(result.tools[3]).toMatchObject({ kind: "rejected", error: { code: "interaction_unavailable" } });
    expect(result.tools[2]).toMatchObject({ kind: "succeeded", data: false });
    expect(result.tools[4]).toMatchObject({ kind: "succeeded", data: false });
    expect(result.tools[5]).toMatchObject({ kind: "succeeded", data: { value: {
      requiredBinding: "undefined", required: { kind: "rejected", code: "interaction_unavailable" },
      top: false, resource: false, tools: [{ name: "dual" }],
    } } });
    expect(entered).toBe(0);
    expect(ownerBusy).toBe(false);

    const interactive = await f.plugin.execution.run({ access: actor, interactive: true, target, requestParentId: null,
      system: { blocks: [] }, messages: [], signal: new AbortController().signal, observer: { event() {} } });
    expect(advertised).toContain("required");
    expect(interactive.tools[1]).toMatchObject({ kind: "succeeded", data: true });
    expect(interactive.tools[2]).toMatchObject({ kind: "succeeded", data: true });
    expect(interactive.tools[3]).toMatchObject({ kind: "succeeded", data: true });
    expect(interactive.tools[4]).toMatchObject({ kind: "succeeded", data: true });
    expect(interactive.tools[5]).toMatchObject({ kind: "succeeded", data: { value: {
      requiredBinding: "undefined", required: { kind: "rejected", code: "interaction_unavailable" },
      top: false, resource: false, tools: [
        { name: "required", requiresInteraction: true }, { name: "dual" },
      ],
    } } });
    expect(entered).toBe(2);
  });

  it.each(["remove", "rewind"] as const)("%s retains one instance for overlapping requests, excludes it from later capture, and does not restore it on restart", async mode => {
    const scope = pluginNamespace("test.held");
    const Resource = scope.resource("resource", z.object({}));
    const CreateResource = defineCreation(Resource, { id: scope.name("create"), schema: z.object({}) });
    const ResourceView = scope.data("view", z.object({}));
    const Read = defineImplementation({ ...scope.data("read", z.string().describe("Instance value.")), resource: Resource,
      tool: defineTool({ id: scope.name("read"), name: "read", description: "Read the live instance.", guidelines: [],
        argsSchema: z.object({}).describe("No parameters.") }), targetSchema: z.null().describe("The resource."),
      effect: "read", execution: "parallel" });
    let attachments = 0, instance = false, lifetimeSignal!: AbortSignal;
    const cleaning = latch(), cleaned = latch(), finishCleanup = latch();
    const resourcePlugin = definePlugin({ namespace: scope, setup() { return {
      resources: [implementResource(Resource, ResourceView, {
        creation: implementCreation(CreateResource, { create: () => ({ title: "Held", data: {} }) }),
        project: () => ({}), inspect: async () => ({}),
        attach(_data, _object, lifetime) {
          attachments++; instance = true; lifetimeSignal = lifetime.signal;
          lifetime.defer(async () => { cleaning.release(); await finishCleanup.promise; instance = false; cleaned.release(); });
        },
      })],
      tools: [implementTool(Read, { async call() {
        if (!instance || lifetimeSignal.aborted) throw new Error("The instance was disposed while a request held it.");
        return { kind: "succeeded", data: "live value" };
      } })],
    }; } });
    const entered = [latch(), latch()], finishRequest = [latch(), latch()];
    let request = 0, resourceId = "";
    const f = open({ plugins: [resourcePlugin], adapter: { format: () => "held", validate() {}, prepare() {
      const index = request++;
      return { async *stream(): AsyncIterable<ModelEvent> {
        if (index < 2) { entered[index]!.release(); await finishRequest[index]!.promise; }
        yield { type: "part.start", part: { id: "call", kind: "toolcall", inputKind: "structured", callId: "call", name: index < 2 ? "resource_call" : "resource_list" } };
        yield { type: "part.end", partId: "call", input: { kind: "structured", value: index < 2 ? { resource_id: resourceId, tool: "read", args: {} } : {} } };
        yield { type: "finish", reason: "tool-calls", usage: null };
      } };
    } } });
    const target = await model(f.app);
    const actor = await f.session.create(Create, 0);
    const beforeResource = f.session.snapshot().position.nodeId;
    const resource = await f.session.create(CreateResource, {});
    resourceId = resource.id;
    f.session.link(actor, resource);
    const run = runner(f, actor, target);
    const first = run(), second = run();
    try {
      await Promise.all(entered.map(gate => gate.promise));
      expect(f.app.sessions.current(f.sessionId).progress.timelineBusy).toBe(false);
      expect(f.app.sessions.current(f.sessionId).progress.busyObjectIds).toEqual([]);
      if (mode === "remove") f.session.remove(resource);
      else await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: beforeResource });
      expect(f.app.sessions.tree.workbench(f.sessionId).objects.some(item => item.id === resource.id)).toBe(false);
      expect(f.app.sessions.current(f.sessionId).workbench.objects.find(item => item.id === resource.id)?.retiring).toBe(true);
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toEqual([{ receiverId: actor.id, resourceId: resource.id, holds: 2 }]);
      expect(lifetimeSignal.aborted).toBe(false);
      await expect(f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: null })).rejects.toMatchObject({ code: "conflict" });
      expect((await run()).tools[0]).toMatchObject({ kind: "succeeded", data: { resources: [] } });
      finishRequest[0]!.release();
      expect((await first).tools[0]).toMatchObject({ kind: "succeeded", data: "live value" });
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks).toEqual([{ receiverId: actor.id, resourceId: resource.id, holds: 1 }]);
      expect(lifetimeSignal.aborted).toBe(false);
      finishRequest[1]!.release();
      expect((await second).tools[0]).toMatchObject({ kind: "succeeded", data: "live value" });
      await cleaning.promise;
      expect(f.app.sessions.current(f.sessionId).workbench.objects.find(item => item.id === resource.id)?.retiring).toBe(true);
    } finally {
      finishRequest.forEach(gate => gate.release()); finishCleanup.release();
      await Promise.allSettled([first, second]);
    }
    await cleaned.promise;
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    const reopened = new ApplicationService(f.root, { plugins: [resourcePlugin] }); apps.push(reopened);
    expect(reopened.sessions.tree.workbench(f.sessionId).objects.some(item => item.id === resource.id)).toBe(false);
    expect(reopened.sessions.current(f.sessionId).workbench.objects.some(item => item.id === resource.id)).toBe(false);
    expect(attachments).toBe(1);
  });

  // Removing an access owner must cancel its external task before waiting for its outgoing holds.
  it.each([false, true])("cancels nonbusy owned work on rewind and waits for cleanup with linked resources=%s", async linked => {
    const entered = latch(), cancelled = latch(), finishCleanup = latch(), finished = latch();
    let requestSignal!: AbortSignal;
    const f = open({ adapter: { format: () => "external", validate() {}, prepare() {
      return { async *stream(signal): AsyncIterable<ModelEvent> {
        requestSignal = signal; entered.release();
        await new Promise<void>(resolve => {
          if (signal.aborted) resolve();
          else signal.addEventListener("abort", () => resolve(), { once: true });
        });
        cancelled.release();
        await finishCleanup.promise;
        signal.throwIfAborted();
      } };
    } } });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    if (linked) f.session.link(actor, resource);
    const beforeRewind = f.session.snapshot().position.nodeId;
    let reason: string | undefined;
    f.plugin.tasks.start("external", async signal => {
      try {
        const result = await f.plugin.execution.run({ access: actor, interactive: false, target, requestParentId: null,
          system: { blocks: [] }, messages: [], signal, observer: { event() {} } });
        reason = result.reason;
      } finally { finished.release(); }
    }, { object: actor, affectsHistory: false });
    try {
      await entered.promise;
      expect(f.app.sessions.current(f.sessionId).progress.busyObjectIds).toEqual([]);
      expect(f.app.sessions.current(f.sessionId).progress.timelineBusy).toBe(false);
      await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: null });
      await cancelled.promise;
      expect(requestSignal.aborted).toBe(true);
      expect(f.plugin.tasks.has("external")).toBe(true);
      expect(f.app.sessions.current(f.sessionId).workbench.pendingLinks ?? []).toEqual(linked ? [
        { receiverId: actor.id, resourceId: resource.id, holds: 1 },
      ] : []);
      expect(f.app.sessions.current(f.sessionId).workbench.objects.find(item => item.id === actor.id)?.retiring).toBe(true);
      await expect(f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: beforeRewind }))
        .rejects.toMatchObject({ code: "conflict" });
    } finally {
      finishCleanup.release();
      await finished.promise;
    }
    expect(reason).toBe("cancelled");
  });
  // Resource titles belong to historical paths; frontend commands, SDK reads, and forks must observe the same event result while old snapshots remain fixed.
  it("renames append history and restore titles by path while preserving identity, links, and current data", async () => {
    const f = open(), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 4);
    f.session.link(actor, resource);
    const before = f.session.snapshot(), initial = f.app.sessions.current(f.sessionId);
    await f.app.sessions.execute({ type: "object.rename", sessionId: f.sessionId, objectId: resource.id, title: "  Research  " });
    const renamed = f.session.snapshot();
    expect(renamed.resources.all().find(item => item.ref.id === resource.id)?.title).toBe("Research");
    expect(before.resources.all().find(item => item.ref.id === resource.id)?.title).toBe("Item");
    expect(renamed.records.all({ scope: "timeline" }).at(-1)).toMatchObject({
      contract: { id: "resource_renamed" }, data: { id: resource.id, title: "Research" },
    });
    const current = f.app.sessions.current(f.sessionId);
    expect(current.workbench.objects.find(item => item.id === resource.id)).toEqual({
      ...initial.workbench.objects.find(item => item.id === resource.id), title: "Research",
    });
    expect(current.workbench.links).toEqual(initial.workbench.links);
    expect(current.workbench.views).toEqual(initial.workbench.views);
    f.session.rename(resource, "Research");
    expect(f.session.snapshot().position).toEqual(renamed.position);
    await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: before.position.nodeId });
    expect(f.app.sessions.current(f.sessionId).workbench.objects.find(item => item.id === resource.id)?.title).toBe("Item");
    f.session.rename(resource, "Alternative");
    const branch = f.session.snapshot();
    await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: renamed.position.nodeId });
    expect(f.session.snapshot().resources.all().find(item => item.ref.id === resource.id)?.title).toBe("Research");
    expect(branch.resources.all().find(item => item.ref.id === resource.id)?.title).toBe("Alternative");
    expect(f.plugin.object(f.sessionId, Item, resource.id).get(State)).toBe(5);
  });

  // The public SDK cannot bypass frontend input constraints or cross-session identity checks; failed writes must leave no history.
  it("renames reject invalid titles, incorrect identities, and removed objects", async () => {
    const f = open(), resource = await f.session.create(Create, 0);
    const head = f.session.snapshot().position;
    expect(() => f.session.rename(resource, " \t ")).toThrow("non-whitespace");
    expect(() => f.session.rename(resource, "x".repeat(161))).toThrow("160");
    expect(() => f.session.rename({ ...resource, sessionId: f.app.sessions.tree.create("Other") }, "New")).toThrow("another session");
    expect(() => f.session.rename({ ...resource, kind: "wrong/type" }, "New")).toThrow("type");
    expect(f.session.snapshot().position).toEqual(head);
    f.session.remove(resource);
    const removed = f.session.snapshot().position;
    expect(() => f.session.rename(resource, "New")).toThrow("not found");
    expect(f.session.snapshot().position).toEqual(removed);
  });

  // The backend previously treated all default cards as 340×200, causing real and new Agents to overlap in their bottom-right areas.
  // Use actual registered built-in resources to verify dimensions through SDK assembly; successive creations avoid complete rectangles and stay near creators.
  it("successive backend creations avoid each type's full default bounds and prefer positions near the creator", async () => {
    const f = open();
    const input = { selection: { agent: "general", model: null, thinking: null } };
    const actor = await f.session.create(CreateAgent, input);
    await f.app.sessions.execute({ type: "view.set", sessionId: f.sessionId, objectId: actor.id,
      position: { x: 4000, y: 3000 }, collapsed: true });
    const boxes = [{ id: actor.id, position: { x: 4000, y: 3000 }, width: 560, height: 640 }];
    const creations = [
      { create: () => f.session.create(CreateAgent, input, { linkTo: actor }), width: 560, height: 640 },
      { create: () => f.session.create(CreateNote, { title: "Note", content: "" }, { linkTo: actor }), width: 340, height: 320 },
    ];
    for (const entry of creations) {
      const before = f.app.sessions.current(f.sessionId).workbench.views;
      const resource = await entry.create();
      const views = f.app.sessions.current(f.sessionId).workbench.views;
      const position = views.find(view => view.objectId === resource.id)!.position;
      expect(Math.hypot(position.x - 4000, position.y - 3000)).toBeLessThan(1500);
      for (const box of boxes) expect(position.x + entry.width + placementGap.x <= box.position.x
        || box.position.x + box.width + placementGap.x <= position.x
        || position.y + entry.height + placementGap.y <= box.position.y
        || box.position.y + box.height + placementGap.y <= position.y).toBe(true);
      expect(views.filter(view => view.objectId !== resource.id)).toEqual(before);
      boxes.push({ id: resource.id, position, width: entry.width, height: entry.height });
    }
    // User-overridden dimensions still participate in backend placement, and collapsed cards reserve their expanded area too.
    await f.app.sessions.execute({ type: "view.set", sessionId: f.sessionId, objectId: actor.id,
      size: { width: 1200, height: 1000 } });
    const note = await f.session.create(CreateNote, { title: "After resize", content: "" }, { linkTo: actor });
    const position = f.app.sessions.current(f.sessionId).workbench.views.find(view => view.objectId === note.id)!.position;
    expect(position.x + 340 + placementGap.x <= 4000 || position.x >= 5200 + placementGap.x
      || position.y + 320 + placementGap.y <= 3000 || position.y >= 4000 + placementGap.y).toBe(true);
  });

  // Arrangement must save in one transaction; failure during per-card writes would leave a partially arranged canvas.
  it("batch position writes apply atomically while preserving other view fields and task history", async () => {
    const f = open(), a = await f.session.create(Create, 0), b = await f.session.create(Create, 1);
    await f.app.sessions.execute({ type: "view.set", sessionId: f.sessionId, objectId: a.id,
      size: { width: 800, height: 600 }, collapsed: true, hidden: true });
    const before = f.app.sessions.current(f.sessionId);
    const positions = [{ objectId: a.id, position: { x: -500, y: -600 } }, { objectId: b.id, position: { x: 600, y: 700 } }];
    await expect(f.app.sessions.execute({ type: "views.position", sessionId: f.sessionId,
      positions: [...positions, { objectId: "missing", position: { x: 0, y: 0 } }] })).rejects.toThrow("Object does not belong");
    expect(f.app.sessions.current(f.sessionId).workbench.views).toEqual(before.workbench.views);
    expect((await f.app.sessions.execute({ type: "views.position", sessionId: f.sessionId, positions })).kind).toBe("accepted");
    const after = f.app.sessions.current(f.sessionId);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.workbench.views).toEqual(before.workbench.views.map(view => ({
      ...view, position: positions.find(item => item.objectId === view.objectId)!.position,
    })));
  });

  // Resource link contract: third-party resources can receive links with independent authorization in each direction; mismatched fields lose access scope or notification recipients.
  it("generic resource links preserve direction, authorization, and notification recipients across SDK and session commands", async () => {
    let resourceId = "";
    const f = open({ adapter: adapter(() => [{ name: "resource_inspect", args: { resource_id: resourceId } }]) });
    const target = await model(f.app);
    const a = await f.session.create(Create, 0), b = await f.session.create(Create, 1);
    const runA = runner(f, a, target), runB = runner(f, b, target);
    await f.app.sessions.execute({ type: "object.rename", sessionId: f.sessionId, objectId: b.id, title: `Research "A" <&>'` });
    f.session.link(a, b);
    const position = f.session.snapshot().position.nodeId;
    await f.app.sessions.execute({ type: "link.set", sessionId: f.sessionId, receiverId: a.id, resourceId: b.id, linked: true });
    expect(f.session.snapshot().position.nodeId).toBe(position);
    resourceId = b.id;
    expect((await runA()).tools[0]).toMatchObject({ kind: "succeeded", data: { resource_id: b.id } });
    resourceId = a.id;
    expect((await runB()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });

    await f.app.sessions.execute({ type: "link.set", sessionId: f.sessionId, receiverId: b.id, resourceId: a.id, linked: true });
    expect((await runB()).tools[0]).toMatchObject({ kind: "succeeded", data: { resource_id: a.id } });
    f.session.unlink(a, b);
    expect((await runB()).tools[0]).toMatchObject({ kind: "succeeded", data: { resource_id: a.id } });
    resourceId = b.id;
    expect((await runA()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });

    const links = f.session.snapshot().records.all({ scope: "timeline" })
      .filter(record => record.contract.id === "resource_attached" || record.contract.id === "resource_detached");
    expect(links).toMatchObject([
      { contract: { id: "resource_attached" }, data: { id: b.id, receiverId: a.id }, context: { recipient: a.id } },
      { contract: { id: "resource_attached" }, data: { id: a.id, receiverId: b.id }, context: { recipient: b.id } },
      { contract: { id: "resource_detached" }, data: { id: b.id, receiverId: a.id }, context: { recipient: a.id } },
    ]);
    expect(links.map(record => record.context?.text)).toEqual([
      `<resource_attached resource_id="${b.id}" type="test.resources/item" title="Research &quot;A&quot; &lt;&amp;&gt;&apos;" />`,
      `<resource_attached resource_id="${a.id}" type="test.resources/item" title="Item" />`,
      `<resource_detached resource_id="${b.id}" type="test.resources/item" title="Research &quot;A&quot; &lt;&amp;&gt;&apos;" />`,
    ]);
  });

  // Shutdown finalization contract: cancellation still permits session listing and final record commits; facilities release only after actual work completion.
  it("managed tasks can enumerate sessions and save final records during close", async () => {
    const owner = pluginNamespace("test.cleanup"), Final = defineRecord(owner.name("final"), { schema: z.null() });
    let context!: PluginContext;
    const f = open({ plugins: [definePlugin({ namespace: owner, setup(plugin) {
      context = plugin; return { records: [Final] };
    } })] });
    const ready = latch();
    let summaries: readonly { id: string }[] = [], records = 0;
    context.tasks.start("cleanup", async signal => {
      const cancelled = new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      ready.release(); await cancelled;
      summaries = context.sessions.list();
      for (const item of summaries) context.session(item.id).commit(writer => { writer.append(Final, null); });
      records = context.session(f.sessionId).snapshot().records.query(Final, { scope: "timeline" }).length;
    });
    await ready.promise;
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    expect(summaries.map(item => item.id)).toContain(f.sessionId);
    expect(records).toBe(1);
    expect(() => context.sessions.list()).toThrow();
  });

  // Typed creation and ownership contract: providers supply titles even without input titles; same-ID copies cannot bypass declaration identity checks.
  it("cross-plugin creation parses once, returns identity and actual titles without private data, and enumerates session summaries", async () => {
    let consumer!: PluginContext;
    const caller = pluginNamespace("test.caller");
    const f = open({ plugins: [definePlugin({ namespace: caller, setup(plugin) { consumer = plugin; return {}; } })] });
    const other = f.app.sessions.tree.create("Other");
    const ref = await consumer.session(f.sessionId).create(Create, 4);
    expect(ref).toEqual({ sessionId: f.sessionId, kind: Item.kind, id: expect.any(String), title: "Item" });
    expect(f.plugin.object(f.sessionId, Item, ref.id).get(State)).toBe(5);
    expect(() => consumer.object(f.sessionId, Item, ref.id)).toThrow("another plugin");
    await expect(consumer.session(f.sessionId).create({ ...Create }, 4)).rejects.toThrow("registered creation contract");
    expect(consumer.sessions.list()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: f.sessionId, title: "Resources", createdAt: expect.any(String) }),
      expect.objectContaining({ id: other, title: "Other" }),
    ]));
    expect(f.session.snapshot().resources.all()).toHaveLength(1);
  });

  // Host transaction contract: failed creation or initial links must roll back identity, private data, and events together.
  it("initialization and post-creation links commit atomically without leaving objects or private data on failure", async () => {
    let fail = false;
    const f = open({ create() { if (fail) throw new Error("Creation failed."); } });
    const before = f.app.sessions.current(f.sessionId);
    fail = true;
    await expect(f.session.create(Create, 2)).rejects.toThrow("Creation failed");
    expect(f.app.sessions.current(f.sessionId).nodes).toEqual(before.nodes);
    fail = false;
    const note = await f.session.create(CreateAgent, { selection: { agent: "general", model: null, thinking: null } });
    const foreign = { ...note, sessionId: f.app.sessions.tree.create("Foreign") };
    const head = f.session.snapshot().position.nodeId;
    await expect(f.session.create(Create, 2, { linkTo: foreign })).rejects.toThrow("another session");
    expect(f.session.snapshot().position.nodeId).toBe(head);
    await expect(f.session.create(Create, 2, { resources: [foreign] })).rejects.toThrow("another session");
    expect(f.session.snapshot().position.nodeId).toBe(head);
    const child = await f.session.create(Create, 3, { linkTo: note });
    expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual([{ receiverId: note.id, resourceId: child.id }]);
    const otherAgent = await f.session.create(CreateAgent, { selection: { agent: "general", model: null, thinking: null } }, { linkTo: note });
    expect(f.app.sessions.current(f.sessionId).workbench.links.filter(link => link.receiverId === otherAgent.id)).toEqual([]);
  });

  // Host atomic creation contract: if recipients do not support links, created identity, content, and caller links roll back together.
  it("initial resource link failure rolls back creation entirely", async () => {
    const f = open(), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    const before = f.app.sessions.current(f.sessionId);
    await expect(f.session.create(CreateNote, { title: "Rejected note", content: "temporary" },
      { linkTo: actor, resources: [resource] })).rejects.toThrow();
    const after = f.app.sessions.current(f.sessionId);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.workbench).toEqual(before.workbench);
  });

  // Request boundary and synchronous commit contract: creation preparation blocks cursor backtracking and cancellation prevents late creation commits.
  it("asynchronous creation blocks cursor movement, waits for actual preparation completion after cancellation, and leaves no creation events", async () => {
    const started = latch(), end = latch();
    const f = open({ async prepare(signal) { started.release(); await end.promise; expect(signal.aborted).toBe(true); } });
    const controller = new AbortController();
    const creating = f.session.create(Create, 1, { signal: controller.signal });
    const rejected = expect(creating).rejects.toThrow();
    await started.promise;
    await expect(f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: null })).rejects.toThrow("settle");
    controller.abort(); end.release(); await rejected;
    expect(f.session.snapshot().resources.all()).toEqual([]);
  });
});

describe("Agent schedule controls", () => {
  // Model writes must enforce card activation guards and leave the saved configuration intact on rejection.
  it("rejects timer activation without a message and configuration while a card-started timer runs", async () => {
    let calls: { name: string; args: Json }[] = [
      { name: "resource_create", args: { creation_id: "asterism.builtin/timer.create", input: {} } },
    ];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app), actor = await f.session.create(Create, 0);
    const run = runner(f, actor, target), created = (await run()).tools[0]!;
    expect(created.kind).toBe("succeeded");
    const resourceId = (created.data as { resource_id: string }).resource_id;
    const timer = f.session.snapshot().resources.all().find(resource => resource.ref.id === resourceId)!.ref;
    const call = async (tool: string, args: Json = {}) => {
      calls = [{ name: "resource_call", args: { resource_id: resourceId, tool, args } }];
      return (await run()).tools[0]!;
    };
    expect(await call("timer_start")).toMatchObject({ kind: "rejected", error: { code: "conflict" } });
    expect(await call("timer_get")).toMatchObject({ kind: "succeeded", data: { nextAt: null } });
    const settings = { durationSeconds: 3600, repeat: false, message: "Review progress." };
    await call("timer_set", settings);
    await f.session.invoke(ControlTimer, timer, { action: "start" });
    const running = await call("timer_get");
    expect(await call("timer_set", { ...settings, durationSeconds: 7200 })).toMatchObject({
      kind: "rejected", error: { code: "conflict" },
    });
    expect((await call("timer_get")).data).toEqual(running.data);
    await call("timer_pause");
    await f.session.invoke(ConfigureTimer, timer, { ...settings, durationSeconds: 7200 });
    const started = await call("timer_start");
    expect(started).toMatchObject({ kind: "succeeded", data: { durationSeconds: 7200 }, reports: [{
      contract: { id: AgentToolReport.id }, data: { type: "asterism.builtin/scheduled", message: "Review progress.", nextAt: expect.any(Number) },
    }] });
    expect(await call("timer_start")).not.toHaveProperty("reports");
    expect(await call("timer_reset")).toMatchObject({
      kind: "succeeded", data: { nextAt: null, remainingMs: 7_200_000 },
    });
  });

  // Card enablement and model configuration must share one current state; rejected writes cannot clear an armed schedule.
  it("rejects alarm activation without a message and configuration while a card-enabled alarm is armed", async () => {
    let calls: { name: string; args: Json }[] = [
      { name: "resource_create", args: { creation_id: "asterism.builtin/alarm.create", input: {} } },
    ];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app), actor = await f.session.create(Create, 0);
    const run = runner(f, actor, target), created = (await run()).tools[0]!;
    expect(created.kind).toBe("succeeded");
    const resourceId = (created.data as { resource_id: string }).resource_id;
    const alarm = f.session.snapshot().resources.all().find(resource => resource.ref.id === resourceId)!.ref;
    const call = async (tool: string, args: Json = {}) => {
      calls = [{ name: "resource_call", args: { resource_id: resourceId, tool, args } }];
      return (await run()).tools[0]!;
    };
    const settings = { time: "07:30", weekdays: [1, 2, 3, 4, 5], message: "  " };
    await f.session.invoke(ConfigureAlarm, alarm, settings);
    expect(await call("alarm_enable")).toMatchObject({ kind: "rejected", error: { code: "conflict" } });
    expect(await call("alarm_get")).toMatchObject({ kind: "succeeded", data: { enabled: false, nextAt: null } });
    await call("alarm_set", { ...settings, message: "Begin the morning review." });
    await f.session.invoke(SetAlarmEnabled, alarm, { enabled: true });
    const armed = await call("alarm_get");
    expect(await call("alarm_set", { ...settings, time: "08:30", message: "New review." })).toMatchObject({
      kind: "rejected", error: { code: "conflict" },
    });
    expect((await call("alarm_get")).data).toEqual(armed.data);
    expect(await call("alarm_disable")).toMatchObject({ kind: "succeeded", data: { enabled: false, nextAt: null } });
    await call("alarm_set", { ...settings, time: "08:30", message: "New review." });
    expect(await call("alarm_enable")).toMatchObject({ kind: "succeeded", data: { enabled: true, time: "08:30" }, reports: [{
      contract: { id: AgentToolReport.id }, data: { type: "asterism.builtin/scheduled", message: "New review.", nextAt: expect.any(Number) },
    }] });
    expect(await call("alarm_enable")).not.toHaveProperty("reports");
  });
});

describe("Agent resource operation entries", () => {
  // Self-linking via omitted resource_id or "self" changes only the caller-to-recipient direction while preserving reverse access.
  it("resource_link toggles the bound caller's exposure while preserving its own access", async () => {
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app);
    const actor = await f.session.create(Create, 0), recipient = await f.session.create(Create, 1);
    f.session.link(actor, recipient);
    const run = runner(f, actor, target), receive = runner(f, recipient, target);
    for (const [linked, resource_id] of [[true, undefined], [false, "self"], [true, "self"]] as const) {
      calls = [{ name: "resource_link", args: { receiver_id: recipient.id, ...(resource_id ? { resource_id } : {}), linked } }];
      expect((await run()).tools[0]).toMatchObject({ kind: "succeeded", data: { receiver_id: recipient.id, resource_id: "self", linked } });
      expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual([
        { receiverId: actor.id, resourceId: recipient.id },
        ...(linked ? [{ receiverId: recipient.id, resourceId: actor.id }] : []),
      ]);
      calls = [{ name: "resource_list", args: {} }];
      expect((await receive()).tools[0]?.data).toMatchObject({
        resources: linked ? [{ resource_id: actor.id }] : [],
      });
    }
  });

  // Delegated linking lets a caller connect and disconnect two visible resources within its captured scope without touching unrelated links.
  it("resource_link connects and disconnects visible resources for another recipient and rejects self-loops or unlinked sources", async () => {
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app);
    const actor = await f.session.create(Create, 0), worker = await f.session.create(Create, 1);
    const shared = await f.session.create(CreateNote, { title: "Shared", content: "hi" }, { linkTo: actor });
    const hidden = await f.session.create(CreateNote, { title: "Hidden", content: "secret" });
    f.session.link(actor, worker);
    const run = runner(f, actor, target), workerRun = runner(f, worker, target);

    calls = [{ name: "resource_link", args: { receiver_id: worker.id, resource_id: hidden.id, linked: true } }];
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });

    calls = [{ name: "resource_link", args: { receiver_id: worker.id, resource_id: worker.id, linked: true } }];
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "invalid_argument" } });

    for (const linked of [true, false]) {
      calls = [{ name: "resource_link", args: { receiver_id: worker.id, resource_id: shared.id, linked } }];
      expect((await run()).tools[0]).toMatchObject({ kind: "succeeded", data: { receiver_id: worker.id, resource_id: shared.id, linked } });
      calls = [{ name: "resource_list", args: {} }];
      expect((await workerRun()).tools[0]?.data).toMatchObject({
        resources: linked ? [{ resource_id: shared.id }] : [],
      });
    }
  });

  // Both link operations must resolve endpoints from captured access, even when a link is added or removed mid-request.
  it.each([true, false])("resource_link (%s) uses the request's captured recipient authorization", async linked => {
    let recipientId = "", mutate: (() => void) | undefined;
    const f = open({ adapter: adapter(() => {
      mutate?.();
      return [{ name: "resource_link", args: { receiver_id: recipientId, linked } }];
    }) });
    const target = await model(f.app), actor = await f.session.create(Create, 0), recipient = await f.session.create(Create, 1);
    recipientId = recipient.id;
    if (!linked) f.session.link(recipient, actor);
    const run = runner(f, actor, target), before = f.session.snapshot().position.nodeId;
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(f.session.snapshot().position.nodeId).toBe(before);
    mutate = () => f.session.link(actor, recipient);
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(f.app.sessions.current(f.sessionId).workbench.links).toContainEqual({ receiverId: actor.id, resourceId: recipient.id });
    mutate = () => f.session.unlink(actor, recipient);
    expect((await run()).tools[0]).toMatchObject({ kind: "succeeded" });
    expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual(
      linked ? [{ receiverId: recipient.id, resourceId: actor.id }] : [],
    );
    mutate = undefined;
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
  });

  // A visible resource is not necessarily a valid recipient; rejection must preserve its existing access link and history.
  it("resource_link rejects resources without link reception", async () => {
    let recipientId = "";
    const f = open({ adapter: adapter(() => [{ name: "resource_link", args: { receiver_id: recipientId, linked: true } }]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const note = await f.session.create(CreateNote, { title: "Note", content: "" }, { linkTo: actor });
    recipientId = note.id;
    const before = f.app.sessions.current(f.sessionId);
    expect((await runner(f, actor, target)()).tools[0]?.kind).toBe("rejected");
    const after = f.app.sessions.current(f.sessionId);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.workbench).toEqual(before.workbench);
  });

  // Inspection reports one-hop incoming and outgoing links filtered strictly to the caller's request scope plus "self".
  it("resource_inspect reports visible one-hop links without exposing resources outside the caller's scope", async () => {
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app);
    const actor = await f.session.create(Create, 0), worker = await f.session.create(Create, 1);
    const peer = await f.session.create(Create, 2), hidden = await f.session.create(Create, 3);
    const shared = await f.session.create(CreateNote, { title: "Shared", content: "" }, { linkTo: actor });
    const privateNote = await f.session.create(CreateNote, { title: "Private", content: "" });
    f.session.link(actor, worker);
    f.session.link(actor, peer);
    f.session.link(worker, actor);
    f.session.link(worker, privateNote);
    f.session.link(peer, worker);
    f.session.link(hidden, worker);

    const run = runner(f, actor, target);
    calls = [{ name: "resource_inspect", args: { resource_id: worker.id, detail: "state" } }];
    const before = await run();
    expect(before.tools[0]).toMatchObject({
      kind: "succeeded",
      data: { resource_id: worker.id, links: { incoming: ["self"], outgoing: ["self", peer.id] } },
    });
    const beforeJson = JSON.stringify(before.tools[0]?.data);
    expect(beforeJson).not.toContain(privateNote.id);
    expect(beforeJson).not.toContain(hidden.id);

    calls = [{ name: "resource_link", args: { receiver_id: worker.id, resource_id: shared.id, linked: true } }];
    expect((await run()).tools[0]).toMatchObject({ kind: "succeeded" });

    calls = [{ name: "resource_inspect", args: { resource_id: worker.id, detail: "state" } }];
    const after = await run();
    expect(after.tools[0]).toMatchObject({
      kind: "succeeded",
      data: { resource_id: worker.id, links: { incoming: ["self", shared.id], outgoing: ["self", peer.id] } },
    });
    const afterJson = JSON.stringify(after.tools[0]?.data);
    expect(afterJson).not.toContain(privateNote.id);
    expect(afterJson).not.toContain(hidden.id);
  });

  // Top-level renaming uses request-captured links; new links within the batch do not authorize access, and later requests read new names.
  it("resource_rename reuses request authorization and returns the actual saved title", async () => {
    let mutate: (() => void) | undefined;
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => { mutate?.(); return calls; }) });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    const resourceId = resource.id;
    calls = [{ name: "resource_rename", args: { resource_id: resourceId, title: "  Renamed  " } }];
    const run = runner(f, actor, target);
    mutate = () => f.session.link(actor, resource);
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(f.session.snapshot().resources.all().find(item => item.ref.id === resourceId)?.title).toBe("Item");
    mutate = undefined;
    calls.push({ name: "resource_list", args: {} });
    const result = await run();
    expect(result.tools[0]).toMatchObject({ kind: "succeeded", data: { resource_id: resourceId, title: "Renamed" } });
    expect(result.tools[1]).toMatchObject({ kind: "succeeded", data: { resources: [
      { resource_id: resourceId, type: Item.kind, title: "Item" },
    ] } });
    calls = [{ name: "resource_list", args: {} }];
    expect((await run()).tools[0]).toMatchObject({ kind: "succeeded", data: { resources: [
      { resource_id: resourceId, type: Item.kind, title: "Renamed" },
    ] } });
  });
  // Invalid resource lists leave history unchanged; successful note creation links the note to the requesting agent.
  it("rejects resource lists in note creation and links a successfully created note", async () => {
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app), actor = await f.session.create(Create, 0);
    const input = { title: "A note", content: "Note text" }, creation_id = "asterism.builtin/note.create";
    const run = runner(f, actor, target), before = f.session.snapshot().position.nodeId;
    calls = [{ name: "resource_create", args: { creation_id, input, resources: [] } }];
    expect((await run()).tools[0]?.kind).toBe("rejected");
    calls = [{ name: "resource_create", args: { creation_id, input: { ...input, resources: [] } } }];
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", data: { type: CreateNote.resource.kind } });
    expect(f.session.snapshot().position.nodeId).toBe(before);
    calls = [{ name: "resource_create", args: { creation_id, input } }];
    const result = await run();
    expect(result.tools[0]).toMatchObject({ kind: "succeeded", data: { type: CreateNote.resource.kind, title: "A note" } });
    const noteId = (result.tools[0]!.data as { resource_id: string }).resource_id;
    expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual([{ receiverId: actor.id, resourceId: noteId }]);
  });

  it.each([false, true])("reports active Agent context, account balance, and quota despite a later selection edit (balance error=%s)", async balanceError => {
    const done = latch();
    let requests = 0, agent!: ResourceRef;
    const f = open({ plugins: [definePlugin({ namespace: pluginNamespace("test.agent-balance"), setup: () => ({
      usageProviders: [{ id: "test-balance", label: "Test balance", async query() {
        if (balanceError) throw new UsageQueryError("network");
        return [{ id: "balance", type: "balance" as const, scope: "account" as const, label: "Account balance", remaining: 12.5,
          unit: { type: "currency" as const, code: "USD" } },
        { id: "rpm", type: "quota" as const, scope: "key" as const, category: "rate_limit" as const, label: "Requests",
          value: { type: "ratio" as const, remaining: 0.5 }, window: { mode: "rolling" as const, periodSeconds: 60, resetAt: null } }];
      } }],
    }) })], adapter: { format: () => "test/1", validate() {}, prepare() {
      const first = requests++ === 0;
      return { async *stream() {
        if (first) {
          await f.session.invoke(ConfigureAgent, agent, { selection: { agent: "general", model: "test/test", thinking: "low" } });
          yield { type: "part.start", part: { id: "state", kind: "toolcall", inputKind: "structured", callId: "state", name: "get_agent_state" } };
          yield { type: "part.end", partId: "state", input: { kind: "structured", value: {} } };
        } else {
          yield { type: "part.start", part: { id: "text", kind: "text" } };
          yield { type: "part.delta", partId: "text", delta: "Done" };
          yield { type: "part.end", partId: "text" };
        }
        yield { type: "finish", reason: first ? "tool-calls" : "stop", usage: {
          input: 123, output: 5, total: 128, reasoning: null, cacheRead: 100, cacheWrite: null,
        } };
      } };
    } } });
    await model(f.app);
    await f.app.configuration.execute({ type: "languageModelProvider.save", id: "test", value: {
      id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true,
      compatibility: [], apiKey: "", usage: "test-balance",
    } });
    await configureBuiltin(f.app, { type: "role.save", id: "default", value: { id: "default", model: "test/test", thinking: "high" } });
    agent = await f.session.create(CreateAgent, { selection: { agent: "general", model: null, thinking: null } });
    f.plugin.ipc.events.subscribe(AgentTurnEnded, {}, event => { if (event.data.settled) done.release(); });
    await f.session.invoke(SubmitAgentInput, agent, { submissionId: "self-state-input", parts: [{ kind: "text", text: "Read your state" }], mode: "follow", sender: { kind: "user" } });
    await done.promise;
    const call = f.session.snapshot().records.all({ scope: "timeline" }).map(decodeExecution).find(record =>
      record?.status === "known" && record.data.block.kind === "toolcall" && record.data.block.name === "get_agent_state");
    const block = call?.status === "known" ? call.data.block : null;
    expect(block?.kind === "toolcall" ? block.outcome : null).toMatchObject({ kind: balanceError ? "partial" : "succeeded", data: {
      role: "general", model: "test/test", thinking: "high", context: { max: null, used: 123 },
      balance: balanceError ? null : [{ name: "Account balance", remaining: 12.5, unit: "USD" }],
      quota: balanceError ? null : [{ name: "Requests", category: "rate_limit", periodSeconds: 60, remaining: 0.5, amount: null, resetsAt: null }],
    } });
  });

  it("rejects self-state requests from non-Agent resources", async () => {
    const f = open({ adapter: adapter(() => [{ name: "get_agent_state", args: {} }]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    expect((await runner(f, actor, target)()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "invalid_argument" } });
  });

  it("resolves complete model expressions without confusing provider or nested model IDs", async () => {
    const calls = [
      { name: "get_model", args: { model: "test/nested/shared" } },
      { name: "get_model", args: { model: "other/shared" } },
      { name: "get_model", args: { model: "test/shared" } },
    ];
    const f = open({ adapter: adapter(() => calls) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    await f.app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
      id: "other", name: "Other", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, compatibility: [], apiKey: "",
    } });
    for (const [providerId, modelId, name] of [["test", "nested/shared", "Nested"], ["other", "shared", "Other"]]) {
      await f.app.configuration.execute({ type: "languageModel.save", id: null, value: {
        providerId, modelId, name, enabled: true, contextWindow: null, cost: null, compatibility: [],
        capabilities: { tools: true, reasoning: false, thinkingLevels: [] },
        generation: { temperature: null, topP: null, maxOutputTokens: 8192 },
      } });
    }
    const result = await runner(f, actor, target)();
    expect(result.tools[0]).toMatchObject({ kind: "succeeded", data: { name: "Nested", model: "test/nested/shared", provider: "test" } });
    expect(result.tools[1]).toMatchObject({ kind: "succeeded", data: { name: "Other", model: "other/shared", provider: "other" } });
    expect(result.tools[2]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
  });

  it.each(["model", "provider"] as const)("excludes a disabled %s from model discovery and lookup", async disabled => {
    const f = open({ adapter: adapter((): { name: string; args: Json }[] => [
      { name: "list_models", args: {} }, { name: "get_model", args: { model: "other/hidden" } },
    ]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    await f.app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
      id: "other", name: "Other", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: disabled !== "provider", compatibility: [], apiKey: "",
    } });
    await f.app.configuration.execute({ type: "languageModel.save", id: null, value: {
      providerId: "other", modelId: "hidden", name: "Hidden", enabled: disabled !== "model", contextWindow: null, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [] },
      generation: { temperature: null, topP: null, maxOutputTokens: null },
    } });
    const result = await runner(f, actor, target)();
    expect(result.tools[0]).toMatchObject({ kind: "succeeded", data: ["test/test"] });
    expect(result.tools[1]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
  });

  // Discovery exposes each role's own delegation policy without leaking private prompts or budgets.
  it("list_agent exposes selection fields while isolating system prompts and execution configuration", async () => {
    const f = open({ adapter: adapter(() => [{ name: "list_agent", args: {} }]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    await configureBuiltin(f.app, { type: "agent.save", id: "advisor", value: { id: "advisor",
      description: "Public purpose", examples: ["Public example"], delegates: ["explorer", "general", "reviewer", "missing"],
      systemPrompt: "PRIVATE_AGENT_INSTRUCTIONS", subagent: { budget: { maxRequests: 123 } },
    } });
    await configureBuiltin(f.app, { type: "agent.save", id: "reviewer", value: { id: "reviewer", enabled: false } });
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", delegates: [] } });
    await configureBuiltin(f.app, { type: "agent.save", id: "researcher", value: { id: "researcher", delegates: null } });
    const result = await runner(f, actor, target)();
    expect(result.tools[0]?.kind).toBe("succeeded");
    const entries = result.tools[0]!.data as { id: string }[];
    expect(entries.find(entry => entry.id === "advisor")).toEqual({
      id: "advisor", description: "Public purpose",
      examples: ["Public example"], delegates: ["explorer"],
    });
    expect(entries.some(entry => entry.id === "reviewer" || entry.id === "general")).toBe(false);
    expect(entries.find(entry => entry.id === "explorer")).toMatchObject({ delegates: [] });
    expect(entries.find(entry => entry.id === "researcher")).toMatchObject({ delegates: null });
    expect(JSON.stringify(result.tools[0]!.model)).not.toContain("PRIVATE_AGENT_INSTRUCTIONS");
  });

  it("keeps existing Agents visible while rejecting new model creation of a user-only configuration", async () => {
    let calls: { name: string; args: Json }[] = [{ name: "resource_create", args: {
      creation_id: "asterism.builtin/agent.create",
      input: { selection: { agent: "general", model: "test/test", thinking: null } },
    } }];
    const f = open({ adapter: adapter(() => calls) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const userAgent = await f.session.create(CreateAgent, { selection: { agent: "general", model: "test/test", thinking: null } });
    const run = runner(f, actor, target), before = f.session.snapshot().position.nodeId;
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    expect(f.session.snapshot().position.nodeId).toBe(before);
    expect(f.app.sessions.current(f.sessionId).workbench.objects.some(resource => resource.id === userAgent.id)).toBe(true);
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", availableToAgents: true } });
    const created = (await run()).tools[0]!;
    expect(created.kind).toBe("succeeded");
    const ref = { sessionId: f.sessionId, kind: CreateAgent.resource.kind, id: (created.data as { resource_id: string }).resource_id };
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", availableToAgents: false } });
    calls = [{ name: "resource_list", args: {} }];
    expect((await run()).tools[0]).toMatchObject({ kind: "succeeded", data: {
      resources: expect.arrayContaining([expect.objectContaining({ resource_id: ref.id })]),
    } });
  });

  // Explicit initial link and self-authorization contract: omitted/false does not expose self; true adds only the bound initiator and preserves source links.
  it.each([undefined, false, true])("agent creation includes selected resources and self authorization %s and new agents are discoverable on the next request", async exposeSelf => {
    let calls: { name: string; args: Json }[] = [];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app);
    const actor = await f.session.create(Create, 0), shared = await f.session.create(Create, 1), other = await f.session.create(Create, 2);
    f.session.link(actor, shared); f.session.link(actor, other);
    calls = [{ name: "resource_create", args: {
      creation_id: "asterism.builtin/agent.create",
      input: { selection: { agent: "explorer", model: null, thinking: null }, resources: [shared.id, shared.id],
        ...(exposeSelf === undefined ? {} : { expose_self: exposeSelf }) },
    } }];
    const run = runner(f, actor, target), result = await run();
    expect(result.tools[0]?.kind).toBe("succeeded");
    const child = (result.tools[0]!.data as { resource_id: string }).resource_id;
    expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual([
      { receiverId: actor.id, resourceId: shared.id }, { receiverId: actor.id, resourceId: other.id },
      { receiverId: actor.id, resourceId: child }, { receiverId: child, resourceId: shared.id },
      ...(exposeSelf ? [{ receiverId: child, resourceId: actor.id }] : []),
    ]);
    calls = [{ name: "resource_list", args: {} }];
    expect((await run()).tools[0]?.data).toMatchObject({ resources: expect.arrayContaining([expect.objectContaining({ resource_id: child })]) });
  });

  // Self authorization and initial resources have independent scopes: expose_self supplies only bound identity and cannot add arbitrary unauthorized IDs to resources.
  it("self exposure does not expand initial resource list authorization", async () => {
    let resourceId = "";
    const f = open({ adapter: adapter(() => [{ name: "resource_create", args: {
      creation_id: "asterism.builtin/agent.create",
      input: { selection: { agent: "explorer", model: null, thinking: null }, expose_self: true, resources: [resourceId] },
    } }]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0), other = await f.session.create(Create, 1);
    const before = f.app.sessions.current(f.sessionId);
    const run = runner(f, actor, target);
    for (const id of [actor.id, other.id]) {
      resourceId = id;
      expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    }
    const after = f.app.sessions.current(f.sessionId);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.workbench).toEqual(before.workbench);
  });

  // SDK self-authorization and atomic creation contract: third-party entries can choose exposeSelf; targets rejecting links roll back creation and reverse links together.
  it("self-authorized targets without link reception roll back entirely", async () => {
    const extra = pluginNamespace("test.expose");
    const f = open({
      plugins: [definePlugin({ namespace: extra, modules: [
        defineAgentCreation({ id: extra.name("note"), creation: CreateNote, description: "Create an exposed note.",
          inputSchema: CreateNote.schema, toInput: input => input,
          toOptions: () => ({ exposeSelf: true }) }),
      ] })],
      adapter: adapter(() => [{ name: "resource_create", args: {
        creation_id: extra.name("note"), input: { title: "Rejected note", content: "temporary" },
      } }]),
    });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const before = f.app.sessions.current(f.sessionId);
    expect((await runner(f, actor, target)()).tools[0]?.kind).toBe("rejected");
    const after = f.app.sessions.current(f.sessionId);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.workbench).toEqual(before.workbench);
  });

  // Fixed request authorization contract: known unauthorized IDs and links added during model requests cannot become this batch's initial authorization.
  it("initial resources are constrained by the link scope at request start", async () => {
    let resourceId = "", mutate: (() => void) | undefined;
    const f = open({ adapter: adapter(() => {
      mutate?.();
      return [{ name: "resource_create", args: { creation_id: "asterism.builtin/agent.create",
        input: { selection: { agent: "explorer", model: null, thinking: null }, resources: [resourceId] } } }];
    }) });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    resourceId = resource.id;
    const run = runner(f, actor, target), before = f.session.snapshot().position.nodeId;
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(f.session.snapshot().position.nodeId).toBe(before);
    mutate = () => f.session.link(actor, resource);
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    expect(f.session.snapshot().resources.all()).toHaveLength(2);
    mutate = undefined;
    expect((await run()).tools[0]?.kind).toBe("succeeded");
  });

  // Recheck endpoints at creation commit: resources may disappear during asynchronous preparation, so fixed request authorization still requires real resource identities to create links.
  it("removing initial resources during preparation rejects late creation", async () => {
    let resources: string[] = [], pending = false;
    const started = latch(), end = latch();
    const f = open({
      async prepare() { if (pending) { started.release(); await end.promise; } },
      adapter: adapter(() => [{ name: "resource_create", args: { creation_id: ns.name("new"), input: { initial: 1, sources: resources } } }]),
    });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    f.session.link(actor, resource); resources = [resource.id]; pending = true;
    const work = runner(f, actor, target)();
    await started.promise;
    let head: string | null;
    try { f.session.remove(resource); head = f.session.snapshot().position.nodeId; }
    finally { end.release(); }
    expect((await work).tools[0]?.kind).toBe("rejected");
    expect(f.session.snapshot().position.nodeId).toBe(head);
    expect(f.session.snapshot().resources.all().map(item => item.ref.id)).toEqual([actor.id]);
  });

  it("rejects missing and non-object creation input before applying the entry schema", async () => {
    const creation_id = ns.name("new");
    const args: Json[] = [
      { creation_id }, { creation_id, input: null }, { creation_id, input: '{"initial":8}' },
      { creation_id, input: [8] }, { creation_id, input: 8 }, { creation_id, input: {} },
    ];
    const f = open({ adapter: adapter(() => args.map(args => ({ name: "resource_create", args }))) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const { tools } = await runner(f, actor, target)();
    expect(tools.map(tool => tool.kind === "rejected" ? tool.error.code : tool.kind)).toEqual([
      "invalid_arguments", "invalid_arguments", "invalid_arguments", "invalid_arguments", "invalid_arguments", "invalid_argument",
    ]);
    expect(f.session.snapshot().resources.all().map(item => item.ref.id)).toEqual([actor.id]);
  });

  // Explicit domain entry contract: without inspect, adapted model input uses the same creation pipeline and results link automatically without inheriting links.
  it("creates known entries directly with parameter conversion and tool policies and supports uniform removal", async () => {
    let calls = [{ name: "resource_create", args: { creation_id: ns.name("new"), input: { initial: 8 } } as Json }];
    const f = open({ adapter: adapter(() => calls) }), target = await model(f.app), actor = await f.session.create(Create, 0);
    const run = runner(f, actor, target);
    const denied = await run([]);
    expect(denied.tools[0]?.kind).toBe("rejected");
    const created = await run();
    expect(created.tools[0]).toMatchObject({ kind: "succeeded", data: { type: Item.kind, title: "Item" } });
    const result = created.tools[0]!.data as { resource_id: string };
    expect(f.plugin.object(f.sessionId, Item, result.resource_id).get(State)).toBe(9);
    expect(f.app.sessions.current(f.sessionId).workbench.links).toEqual([{ receiverId: actor.id, resourceId: result.resource_id }]);
    calls = [{ name: "resource_remove", args: { resource_id: result.resource_id } }];
    expect((await run()).tools[0]?.kind).toBe("succeeded");
    expect(f.session.snapshot().resources.all().map(item => item.ref.id)).toEqual([actor.id]);
    calls = [{ name: "resource_create", args: { creation_id: Create.id, input: {} } }];
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
  });

  // Fixed request environment contract: knowing IDs or adding links during requests cannot expand this batch's removal scope.
  it("new links become removable only on the next request and removal does not require creation by the current Agent", async () => {
    let mutate: (() => void) | undefined, targetId = "";
    const f = open({ adapter: adapter(() => { mutate?.(); return [{ name: "resource_remove", args: { resource_id: targetId } }]; }) });
    const target = await model(f.app), actor = await f.session.create(Create, 0), resource = await f.session.create(Create, 1);
    targetId = resource.id;
    const run = runner(f, actor, target);
    mutate = () => f.session.link(actor, resource);
    expect((await run()).tools[0]).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    mutate = undefined;
    expect((await run()).tools[0]?.kind).toBe("succeeded");
  });

  // Execution scope contract: saved tool operation handles cannot mutate resources or links after call completion.
  it("tool session handles expire after execution", async () => {
    let saved!: ToolSession;
    const tool = defineTopLevelTool({ id: ns.name("save"), name: "save_session", description: "Save context.", guidelines: [],
      argsSchema: z.null().describe("No input."), resultSchema: z.null().describe("No output."), effect: "read", execution: "parallel",
      async execute(_args, context) { saved = context.session; return { kind: "succeeded", data: null }; },
    });
    const f = open({ plugins: [definePlugin({ namespace: pluginNamespace("test.context"), modules: [defineModule(() => ({ topLevelTools: [{ ...tool, id: "test.context/save" }] }))] })],
      adapter: adapter(() => [{ name: "save_session", args: null }]) });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    await runner(f, actor, target)();
    expect(() => saved.create(Create, 1)).toThrow("scope is closed");
    expect(() => saved.remove(actor.id)).toThrow("scope is closed");
    expect(() => saved.rename(actor.id, "New")).toThrow("scope is closed");
    expect(() => saved.link(actor.id)).toThrow("scope is closed");
    expect(() => saved.unlink(actor.id)).toThrow("scope is closed");
  });

  it("rejects direct scalar Agent entries at registration while allowing object variants to adapt to scalar creation", async () => {
    const scalar = pluginNamespace("test.scalar-entry"), object = pluginNamespace("test.object-entry");
    const rejected = definePlugin({ namespace: scalar, modules: [
      // @ts-expect-error A raw scalar creation contract requires an Agent input adapter.
      defineAgentCreation({ id: scalar.name("new"), description: "Create an item from a number.", creation: Create }),
    ] });
    const adapted = definePlugin({ namespace: object, modules: [
      defineAgentCreation({ id: object.name("new"), description: "Create an item with a custom or default value.", creation: Create,
        inputSchema: z.discriminatedUnion("mode", [
          z.strictObject({ mode: z.literal("custom"), value: z.number() }), z.strictObject({ mode: z.literal("default") }),
        ]).meta({ id: "item-input" }),
        toInput: input => input.mode === "custom" ? input.value : 0 }),
    ] });
    const f = open({ plugins: [rejected, adapted], adapter: adapter(() => [
      { name: "resource_create", args: { creation_id: object.name("new"), input: { mode: "custom", value: 5 } } },
    ]) });
    expect(f.app.sessions.plugins.find(plugin => plugin.id === scalar.id)).toMatchObject({
      status: "failed", error: expect.stringContaining("needs an object input schema"),
    });
    const target = await model(f.app), actor = await f.session.create(Create, 0);
    const { tools } = await runner(f, actor, target)();
    expect(tools[0]?.kind).toBe("succeeded");
    const { resource_id } = tools[0]!.data as { resource_id: string };
    expect(f.plugin.object(f.sessionId, Item, resource_id).get(State)).toBe(6);
  });

  // Plugin lifetime and public service scope contract: failed contributions disappear immediately without leaking into another host instance.
  it("creation catalogs are isolated by host and public queries include third-party types but exclude failed registrations", async () => {
    const extra = pluginNamespace("test.extra"), missing = defineAction(extra.resource("missing", z.object({})), { id: extra.name("missing"), schema: z.null() });
    const failed = definePlugin({ namespace: extra, modules: [
      defineAgentCreation({ id: extra.name("new"), description: "Create an item.", creation: Create,
        inputSchema: z.object({}), toInput: () => 0 }),
      defineModule(() => ({ preparers: [implementPreparer(missing, { id: "missing", prepare: () => ({ action: "accept" }) })] })),
    ] });
    const first = open({ plugins: [failed] }), second = open();
    expect(first.app.sessions.plugins.find(plugin => plugin.id === extra.id)?.status).toBe("failed");
    expect(agentCreations.list(first.plugin).some(item => item.id === extra.name("new"))).toBe(false);
    expect(agentCreations.list(first.plugin)).toEqual(agentCreations.list(second.plugin));
    expect(() => agentCreations.inspect(first.plugin, ns.name("new"))).not.toThrow();
    expect(agentCreations.inspect(first.plugin, ns.name("new")).input).toMatchObject({ type: "object", properties: { initial: { type: "number" } } });
    // Public presentation queries use real catalogs; resource types remain available when entry IDs differ from creation contract IDs.
    const directory = await first.app.sessions.calls.invoke(ReadAgentCreations.id, {}, {}, null);
    expect(directory).toEqual(agentCreations.list(first.plugin).map(({ id, resourceKind, acceptsEmptyInput }) => ({ id, resourceKind, acceptsEmptyInput })));
    expect(directory).toContainEqual({ id: ns.name("new"), resourceKind: Item.kind, acceptsEmptyInput: false });
    expect(await first.plugin.ipc.calls.invoke(ReadAgentCreations, {}, {})).toEqual(directory);
  });

  it("checks both inputSchema and creation.schema for acceptsEmptyInput/prepare and survives throwing schema probes", async () => {
    const guarded = pluginNamespace("test.guarded-entry");
    const OptionalTarget = defineCreation(Item, { id: guarded.name("opt-target"), schema: z.strictObject({ label: z.string().optional() }) });
    const ThrowingTransform = defineCreation(Item, {
      id: guarded.name("throwing"),
      schema: z.strictObject({ value: z.string().optional() }).transform(() => { throw new Error("boom"); }),
    });
    const f = open({ plugins: [definePlugin({ namespace: guarded, modules: [
      defineAgentCreation({
        id: guarded.name("opt-target"),
        description: "Requires a field on inputSchema even though creation.schema allows {}.",
        creation: OptionalTarget,
        inputSchema: z.strictObject({ requiredField: z.string().min(1) }),
        toInput: ({ requiredField }) => ({ label: requiredField }),
      }),
      defineAgentCreation({
        id: guarded.name("throwing"),
        description: "Has a throwing transform on empty probe.",
        creation: ThrowingTransform,
      }),
    ] })] });
    const entries = agentCreations.list(f.plugin);
    expect(entries.find(item => item.id === guarded.name("opt-target"))?.acceptsEmptyInput).toBe(false);
    expect(entries.find(item => item.id === guarded.name("throwing"))?.acceptsEmptyInput).toBe(false);
    const controller = new AbortController();
    const fakePreparation = {
      signal: controller.signal,
      prepare: async () => { throw new Error("should not reach creation.prepare"); },
      prepareAction: async () => { throw new Error("unused"); },
    };
    await expect(agentCreations.prepare(f.plugin, guarded.name("opt-target"), fakePreparation, {}))
      .rejects.toMatchObject({ code: "invalid_argument" });
  });
});

// Lifetime contract: archival, restoration, and exit share object scopes; archived sessions are absent from plugin catalogs and session reads.
describe("Object lifetimes and session archival", () => {
  it("archival stops watched projections before ending object scopes, and restoration reattaches them", async () => {
    const probe = pluginNamespace("test.lifetime");
    const Probe = probe.resource("probe", z.strictObject({}));
    const CreateProbe = defineCreation(Probe, { id: probe.name("create"), schema: z.null() });
    const events: string[] = [];
    let context!: PluginContext, signal: AbortSignal | undefined;
    const lifetime = definePlugin({ namespace: probe, setup(plugin) {
      context = plugin;
      return { resources: [implementResource(Probe, probe.data("view", z.null()), {
        creation: implementCreation(CreateProbe, { create: () => ({ title: "Probe", data: {} }) }),
        project: () => {
          if (signal?.aborted) throw new Error("The resource instance has ended.");
          return null;
        },
        inspect: async () => null,
        attach(_data, object, scope) {
          events.push(`attach:${object.ref.id}`); signal = scope.signal;
          scope.defer(() => { events.push(`end:${object.ref.id}`); });
        },
      })] };
    } });
    const { app, sessionId } = open({ plugins: [lifetime] });
    const { id } = await context.session(sessionId).create(CreateProbe, null);
    expect(events).toEqual([`attach:${id}`]);
    await app.sessions.execute({ type: "watch", sessionId });

    await app.sessions.execute({ type: "archive", sessionId });
    expect(events).toEqual([`attach:${id}`, `end:${id}`]);
    expect(signal?.aborted).toBe(true);
    expect(context.sessions.list({ lifecycles: ["active"] }).map(item => item.id)).not.toContain(sessionId);
    expect(context.sessions.list({ lifecycles: ["archived"] }).map(item => item.id)).toEqual([sessionId]);
    expect(() => context.session(sessionId).snapshot()).toThrow();

    await app.sessions.execute({ type: "restore", sessionId });
    expect(events).toEqual([`attach:${id}`, `end:${id}`, `attach:${id}`]);
    expect(context.sessions.list({ lifecycles: ["archived"] })).toEqual([]);

    await app.close(); apps.splice(apps.indexOf(app), 1);
    expect(events.at(-1)).toBe(`end:${id}`);
  });
});
