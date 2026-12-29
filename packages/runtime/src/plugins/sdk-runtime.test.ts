import { nanoid } from "nanoid";
import { ModelProviderExchange, thinkingLevels, modelToolCallBlockSchema, toolOutcomeSchema, ResourceNoticeRaised, ReadResourceActivities, ResourceActivitiesChanged, type EventEnvelope, type ResourceNotice, type Json, type ModelMediaModality } from "@asterism-app/sdk/contracts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineCall, defineCreation, defineAction, resourceCall, defineRecord, defineOperationRecord, defineImplementation, defineTool, pluginNamespace, modelRunRecordSchema, ResourceCreated, ResourceRemoved, type SessionRecord, type ModelRunEvent } from "@asterism-app/sdk/contracts";
import { defineTopLevelTool, implementCall, defineModule, definePlugin, implementCreation, implementAction, implementPreparer, implementTransformer, implementResource, implementTool, type ObjectReader, type ObjectExecutor, type ObjectWriter, type PluginContext, type PluginDefinition } from "@asterism-app/sdk/runtime";
import { BuiltinApplicationService as ApplicationService } from "../../../../packages/builtin/src/testing.ts";
import { DatabaseVersionError } from "../runtime/storage.ts";
import * as runtimeModules from "./loader.ts";
import type { ToolRegistry } from "../tools/registry.ts";
import { foldWorkbench } from "../session/fold.ts";
import type { ModelAdapter, ModelInput } from "../model/contract.ts";
import { SubmitAgentInput, ConversationEntry, RunConversationCommand, AgentInputMessage, AgentInputAccepted, AgentTurnEnded, CancelAgent, Execution, type AgentTurnEndReason, type SessionResources } from "@asterism-app/builtin-api/contracts";
import { defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { AttachAgentDirectories } from "../../../../packages/builtin/src/agent/data.ts";
import { applicationStorage } from "../shared/application.ts";
import { flat } from "../session/test-nodes.ts";
import { applySessionNodes } from "../shared/session-timeline.ts";
import type { SessionChanged } from "../shared/session.ts";

const ns = pluginNamespace("test.counter");
const Counter = ns.resource("counter", z.strictObject({}));
const State = ns.data("state", z.number().int());
const View = ns.data("view", z.object({ value: z.number() }));
const Changed = defineRecord(ns.name("changed"), { schema: z.object({ value: z.number() }) });
const Operation = defineOperationRecord(ns.name("operation"), {
  input: z.object({ task: z.string() }), output: z.object({ report: z.string() }),
});
const Command = z.strictObject({ amount: z.number().int() });
const CreateCounter = defineCreation(Counter, { id: ns.name("create"), schema: z.number().int() });
const ChangeCount = defineAction(Counter, { id: ns.name("change"), schema: Command });
const roots: string[] = [];
const services: ApplicationService[] = [];
const actionGates = new Set<() => void>();
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}
function actionGate() {
  const gate = deferred<void>();
  actionGates.add(gate.resolve);
  return gate;
}
afterEach(async () => {
  vi.useRealTimers();
  for (const release of actionGates) release();
  actionGates.clear();
  for (const service of services.splice(0)) await service.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function open(plugins: PluginDefinition[], adapterFactory?: () => ModelAdapter, onSessionChanged?: NonNullable<ConstructorParameters<typeof ApplicationService>[1]>["onSessionChanged"],
  pluginDependencies?: ReadonlyMap<string, readonly string[]>) {
  const root = mkdtempSync(join(tmpdir(), "sdk-runtime-")); roots.push(root);
  const service = new ApplicationService(root, { plugins, adapterFactory, onSessionChanged, pluginDependencies }); services.push(service);
  const sessionId = service.sessions.tree.create("Counter");
  return { root, service, sessionId };
}
async function configureModel(service: ApplicationService, inputModalities?: ModelMediaModality[]) {
  await service.configuration.execute({ type: "languageModelProvider.save", id: null,
    value: { id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, transport: "http", compaction: "summary", compatibility: [], apiKey: "" } });
  const result = await service.configuration.execute({ type: "languageModel.save", id: null, value: {
    providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
    capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels], ...(inputModalities ? { inputModalities } : {}) }, generation: { temperature: null, topP: null, maxOutputTokens: null },
  } });
  return { provider: "test", model: "test" };
}
function counter(options: { attach?: (signal: AbortSignal) => void; failCreate?: boolean; onCreate?: (object: ObjectExecutor) => void; afterCreate?: (object: ObjectExecutor) => void; afterAction?: (object: ObjectExecutor) => void; observe?: (record: SessionRecord, context: PluginContext) => void;
  prepare?: (signal: AbortSignal) => Promise<void>; execute?: (object: ObjectExecutor, signal: AbortSignal, amount: number) => Promise<void>;
} = {}) {
  let context!: PluginContext;
  const plugin = definePlugin({ namespace: ns, modules: [defineModule(plugin => {
    context = plugin;
    return {
      resources: [implementResource(Counter, View, {
        attach(_data, _object, lifetime) { options.attach?.(lifetime.signal); },
        records: [Changed],
        creation: implementCreation(CreateCounter, {
          create(value, object) {
            options.onCreate?.(object);
            object.commit(writer => { writer.set(State, value); writer.append(Changed, { value }); });
            options.afterCreate?.(object);
            if (options.failCreate) throw new Error("Creation failed.");
            return { title: "Counter", data: {} };
          },
        }),
        actions: [implementAction(ChangeCount, {
          async prepare(input, { signal }) { await options.prepare?.(signal); return { action: "replace", input: { amount: input.amount + 1 } }; },
          async execute(input, object, signal) {
            await options.execute?.(object, signal, input.amount);
            object.commit(writer => {
              const value = object.get(State)! + input.amount;
              writer.set(State, value); writer.append(Changed, { value });
            });
            options.afterAction?.(object);
          },
        })],
        project: (_data, object) => ({ value: object.get(State)! }),
        inspect: async (_data, object) => ({ value: object.get(State)! }),
      })],
      observers: [{ id: "observe", committed(event) { for (const record of event.records) options.observe?.(record, plugin); } }],
    };
  })] });
  return { plugin, context: () => context };
}
async function create(service: ApplicationService, sessionId: string, input = 1) {
  await service.sessions.execute({ type: "resource.create", sessionId, kind: Counter.kind, creation: { id: "test.counter/create" }, input, position: { x: 0, y: 0 } });
  return service.sessions.current(sessionId).workbench.objects.find(object => object.kind === Counter.kind)!.id;
}

describe("Host implementation of the workbench SDK", () => {
  it("runs explicit model tools without a workbench resource or timeline position", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin], () => ({ format: () => "generic", validate() {}, prepare(input) {
      expect(input.tools.map(tool => tool.name)).toEqual(["calculate"]);
      return { async *stream() {
        yield { type: "part.start", part: { id: "call", kind: "toolcall", inputKind: "structured", callId: "call", name: "calculate" } };
        yield { type: "part.end", partId: "call", input: { kind: "structured", value: {} } };
        yield { type: "finish", reason: "tool-calls", usage: null };
      } };
    } }));
    const target = await configureModel(service);
    const events: ModelRunEvent[] = [];
    const result = await c.context().languageModels.run({ target, system: { blocks: [] }, messages: [], requestParentId: "temporary-position",
      userAgent: "PluginAgent/1.0", conversationId: "conv-1",
      signal: new AbortController().signal, observer: { event(event) { events.push(event); } },
      tools: {
        declarations: [{ kind: "structured", name: "calculate", description: "Calculate a value.", parameters: { type: "object", properties: {} } }],
        async execute(calls, _signal, settle) {
          for (const call of calls) settle(call, { kind: "succeeded", data: 42, model: [{ kind: "text", text: "42" }] });
        },
      },
    });
    expect(result).toMatchObject({ reason: "completed", tools: [{ kind: "succeeded", data: 42 }] });
    expect(events.find(event => event.type === "tool.complete")).toMatchObject({ block: { requestParentId: "temporary-position" } });
    expect(service.sessions.tree.workbench(sessionId).objects).toEqual([]);
    expect(service.sessions.tree.nodes(sessionId)).toEqual([]);
  });

  it("composes provider aliases for stream and restores them before local tool execution", async () => {
    const c = counter();
    const alias = (id: string, from: string, to: string) => implementTransformer(ModelProviderExchange, { id, open() {
      const reverse = new Map<string, string>();
      return {
        outbound(content) {
          for (const block of content.system.blocks) if (block.text === from) { reverse.set(to, from); block.text = to; }
          return content;
        },
        async *inbound(events) {
          for await (const event of events) {
            if (event.type === "part.end" && event.input?.kind === "freeform")
              yield { ...event, input: { kind: "freeform" as const, text: reverse.get(event.input.text) ?? event.input.text } };
            else if (event.type === "finish") yield { type: "finish" as const, reason: event.reason, usage: null };
            else yield event;
          }
        },
      };
    } });
    const { service } = open([c.plugin, definePlugin({ namespace: pluginNamespace("test.aliases"), setup: () => ({
      transformers: [alias("first", "private", "intermediate"), alias("second", "intermediate", "public")],
    }) })], () => ({ format: () => "generic", validate() {}, prepare(input) {
      expect(input.system.blocks[0]?.text).toBe("public");
      return { async *stream() {
        yield { type: "part.start", part: { id: "t", kind: "toolcall", callId: "t", name: "save", inputKind: "freeform" } };
        yield { type: "part.end", partId: "t", input: { kind: "freeform", text: "public" } };
        yield { type: "finish", reason: "tool-calls", usage: null, responseId: "provider-receipt" };
      } };
    } }));
    const models = c.context().languageModels, target = await configureModel(service);
    const req = { target, system: { blocks: [{ id: "note", text: "private" }] }, messages: [], signal: new AbortController().signal };
    const tool = { kind: "freeform", name: "save", description: "Save text" } as const;
    const events = [];
    for await (const event of models.stream({ ...req, tools: [tool] })) events.push(event);
    expect(events).toContainEqual({ type: "part.end", partId: "t", input: { kind: "freeform", text: "private" } });
    expect(events.at(-1)).toMatchObject({ responseId: "provider-receipt" });
    const result = await models.run({ ...req, requestParentId: null, observer: { event() {} }, tools: {
      declarations: [tool], async execute(calls, _signal, settle) {
        for (const call of calls) settle(call, { kind: "succeeded", data: call.input, model: [{ kind: "text", text: "ok" }] });
      },
    } });
    expect(result).toMatchObject({ reason: "completed", tools: [{ data: { kind: "freeform", text: "private" } }] });
  });

  it.each(["before", "after", "early return", "changed reason"])("never executes a tool on exchange failure (%s)", async when => {
    const c = counter();
    let outboundFailure = true;
    const { service } = open([c.plugin, definePlugin({ namespace: pluginNamespace("test.broken"), setup: () => ({
      transformers: [implementTransformer(ModelProviderExchange, { id: "broken", open: () => ({
        outbound(value) { if (outboundFailure) throw new Error("Cannot encode"); return value; },
        async *inbound(events) {
          for await (const event of events) {
            if (event.type !== "finish") { yield event; continue; }
            if (when === "before") throw new Error("Cannot decode");
            if (when === "changed reason") event.reason = "length";
            yield event;
            if (when === "early return") return;
            if (when === "after") throw new Error("Cannot decode");
          }
        },
      }) })],
    }) })], () => ({ format: () => "generic", validate() {}, prepare() { sent(); return { async *stream() {
      yield { type: "part.start", part: { id: "t", kind: "toolcall", callId: "t", name: "save", inputKind: "freeform" } };
      yield { type: "part.end", partId: "t", input: { kind: "freeform", text: "alias" } };
      yield { type: "finish", reason: "tool-calls", responseId: "upstream", usage: { input: 17, output: 3, total: 20, reasoning: null, cacheRead: null, cacheWrite: null } };
    } }; } }));
    const sent = vi.fn(), execute = vi.fn(async () => {}), models = c.context().languageModels;
    const req = { target: await configureModel(service), system: { blocks: [] }, messages: [], signal: new AbortController().signal };
    await expect(models.stream(req)[Symbol.asyncIterator]().next()).rejects.toThrow("Cannot encode");
    expect(sent).not.toHaveBeenCalled();
    outboundFailure = false;
    expect(await models.run({ ...req, requestParentId: null, observer: { event() {} }, tools: {
      declarations: [{ kind: "freeform", name: "save", description: "Save text" }], execute,
    } })).toMatchObject({ reason: "failed", completion: { finishReason: "tool-calls", providerResponseId: "upstream", usage: { total: 20 } } });
    expect(sent).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });

  // Writers receive domain objects; state, records, and resource projections must decode their distinct stored shapes exactly once.
  it("round-trips codec state, records, resource creation and presentations while preserving encoded JSON", async () => {
    const codecNs = pluginNamespace("test.codec");
    const stateSchema = z.codec(z.object({ stored: z.string() }), z.object({ text: z.string() }), {
      decode: value => ({ text: value.stored }), encode: value => ({ stored: value.text }),
    });
    const Item = codecNs.resource("item", stateSchema);
    const Value = codecNs.data("value", z.codec(z.string(), z.object({ text: z.string() }), {
      decode: text => ({ text }), encode: value => value.text,
    }));
    const Empty = codecNs.data("empty", z.codec(z.null(), z.literal("present"), { decode: () => "present" as const, encode: () => null }));
    const Entry = defineRecord(codecNs.name("entry"), { schema: Value.schema });
    const Create = defineCreation(Item, { id: codecNs.name("create"), schema: z.null() });
    let plugin!: PluginContext;
    const { service, sessionId } = open([definePlugin({ namespace: codecNs, setup(context) {
      plugin = context;
      return { resources: [implementResource(Item, Value, {
        records: [Entry],
        creation: implementCreation(Create, { create: () => ({ title: "Encoded", data: { text: "seed" } }) }),
        project: state => state, inspect: async state => state,
      })] };
    } })]);
    const created = await plugin.session(sessionId).create(Create, null);
    const object = plugin.object(sessionId, Item, created.id);
    expect(object.snapshot()?.data).toEqual({ stored: "seed" });
    expect(object.session.snapshot().resources.get(Item, created.id)).toMatchObject({ status: "known", resource: { data: { text: "seed" } } });
    expect(service.sessions.current(sessionId).workbench.objects.find(item => item.id === created.id)?.presentation.data).toBe("seed");
    expect(object.get(Empty)).toBeNull();
    object.commit(writer => { writer.set(Value, { text: "current" }); writer.set(Empty, "present"); writer.append(Entry, { text: "record" }); });
    expect(object.get(Value)).toEqual({ text: "current" });
    expect(object.get(Empty)).toBe("present");
    const record = object.session.snapshot().records.last(Entry, { scope: "timeline" });
    expect(record).toMatchObject({ status: "known", data: { text: "record" }, record: { data: "record" } });
    const before = object.session.snapshot().records.all({ scope: "session" });
    const Broken = codecNs.data("broken", z.string().transform(text => ({ text })));
    expect(() => object.commit(writer => {
      writer.set(Value, { text: "changed" });
      writer.set(Broken, { text: "cannot encode" });
    })).toThrow(Broken.id);
    expect(object.get(Value)).toEqual({ text: "current" });
    expect(object.session.snapshot().records.all({ scope: "session" })).toEqual(before);
  });
  // Notifications within commits take effect with the transaction; rolled-back data must not reach the UI.
  it("transactional resource projection notifications arrive after commit and failed rollbacks push nothing", async () => {
    const c = counter(), changed = vi.fn();
    const { service, sessionId } = open([c.plugin], undefined, changed);
    const id = await create(service, sessionId);
    await service.sessions.execute({ type: "watch", sessionId });
    const object = c.context().object(sessionId, Counter, id);
    changed.mockClear();
    expect(() => object.commit(writer => {
      writer.set(State, 99); object.invalidate();
      throw new Error("Rollback");
    })).toThrow("Rollback");
    expect(object.get(State)).toBe(1);
    expect(changed).not.toHaveBeenCalled();
    object.commit(writer => { writer.set(State, 2); object.invalidate(); });
    expect(changed).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ kind: "session.changed",
      objects: [expect.objectContaining({ presentation: expect.objectContaining({ data: { value: 2 } }) })] }));
  });

  // busy protects only the current path; overlapping holds release independently and cancellation waits for cleanup.
  it("withBusy overlapping holds protect backtracking and in-memory projection notifications do not write history", async () => {
    const c = counter();
    const changed = vi.fn();
    const { service, sessionId } = open([c.plugin], undefined, changed);
    const id = await create(service, sessionId);
    const object = c.context().object(sessionId, Counter, id);
    await service.sessions.execute({ type: "watch", sessionId });
    const before = service.sessions.current(sessionId);
    object.invalidate();
    const refreshed = service.sessions.current(sessionId);
    expect(refreshed.nodes).toEqual(before.nodes);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ kind: "session.changed", nodes: [],
      objects: [expect.objectContaining({ id })] }));
    const first = actionGate(), second = actionGate(), cancel = new AbortController();
    const a = object.withBusy(async () => { await first.promise; });
    const b = object.withBusy(async signal => { await second.promise; signal.throwIfAborted(); }, { signal: cancel.signal });
    const rejected = expect(b).rejects.toThrow();
    try {
      expect(service.sessions.current(sessionId).progress.busyObjectIds).toEqual([id]);
      first.resolve(); await a;
      cancel.abort();
      await expect(service.sessions.execute({ type: "select", sessionId, nodeId: before.cursor })).rejects.toMatchObject({ code: "conflict" });
      expect(service.sessions.current(sessionId).progress.busyObjectIds).toEqual([id]);
    } finally { first.resolve(); second.resolve(); }
    await rejected;
    expect(service.sessions.current(sessionId).progress.busyObjectIds).toEqual([]);
    await service.sessions.execute({ type: "select", sessionId, nodeId: before.cursor });
  });

  // Backend actions consume real contracts and reuse the complete preparation pipeline without acquiring target-private facades.
  it("session.invoke reuses preparation and record origins across plugins and rejects declaration copies and invalid targets", async () => {
    const c = counter(), caller = pluginNamespace("test.action-caller");
    let consumer!: PluginContext, prepared = 0, reject = false;
    const { service, sessionId } = open([c.plugin, definePlugin({ namespace: caller, setup(plugin) {
      consumer = plugin;
      return { preparers: [implementPreparer(ChangeCount, { id: "adjust", prepare(input) {
        prepared++;
        if (reject) return { action: "reject", code: "counter_blocked", message: "Counter changes are blocked.", display: "Changes are paused." };
        return { action: "replace", input: { amount: input.amount + 10 } };
      } })] };
    } })]);
    const objectId = await create(service, sessionId), target = { sessionId, id: objectId, kind: Counter.kind };
    await expect(consumer.session(sessionId).invoke(ChangeCount, target, { amount: 3 })).resolves.toBeUndefined();
    expect(c.context().object(sessionId, Counter, objectId).get(State)).toBe(15);
    expect(prepared).toBe(1);
    const last = consumer.session(sessionId).snapshot().records.last(Changed, { scope: "timeline" });
    expect(last?.record.source).toEqual({ plugin: ns.id, resource: target });
    expect(() => consumer.object(sessionId, Counter, objectId)).toThrow("another plugin");
    reject = true;
    await expect(consumer.session(sessionId).invoke(ChangeCount, target, { amount: 1 }))
      .rejects.toMatchObject({ reason: "counter_blocked", display: "Changes are paused." });
    await expect(consumer.session(sessionId).invoke({ ...ChangeCount }, target, { amount: 1 })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(consumer.session(sessionId).invoke(SubmitAgentInput, target, {
      submissionId: nanoid(16), mode: "follow", parts: [{ kind: "text", text: "Wrong type" }],
    })).rejects.toMatchObject({ code: "invalid_argument" });
    const other = service.sessions.tree.create("Other");
    await expect(consumer.session(other).invoke(ChangeCount, target, { amount: 1 })).rejects.toMatchObject({ code: "invalid_argument" });
    consumer.session(sessionId).remove(target);
    await expect(consumer.session(sessionId).invoke(ChangeCount, target, { amount: 1 })).rejects.toMatchObject({ code: "not_found" });
    expect(prepared).toBe(2);
  });

  // Resource actions serialize per object; cancelled queued calls never execute and later actions still wait for actual prior completion.
  it("backend and desktop actions share a queue and queued cancellation does not change order", async () => {
    const entered = deferred<void>(), end = actionGate(), order: number[] = [];
    const c = counter({ async execute(_object, signal, amount) {
      order.push(amount);
      if (amount === 2) { entered.resolve(); await end.promise; }
      signal.throwIfAborted();
    } });
    const { service, sessionId } = open([c.plugin]), id = await create(service, sessionId);
    const target = { sessionId, id, kind: Counter.kind }, session = c.context().session(sessionId);
    const first = session.invoke(ChangeCount, target, { amount: 1 });
    await entered.promise;
    const controller = new AbortController();
    const cancelled = session.invoke(ChangeCount, target, { amount: 2 }, { signal: controller.signal });
    const rejected = expect(cancelled).rejects.toThrow();
    const last = service.sessions.execute({ type: "resource.command", sessionId, objectId: id, command: resourceCall(ChangeCount, { amount: 3 }) });
    controller.abort();
    expect(order).toEqual([2]);
    end.resolve(); await Promise.all([first, rejected, last]);
    expect(order).toEqual([2, 4]);
    expect(c.context().object(sessionId, Counter, id).get(State)).toBe(7);
  });

  // Preparation and execution both belong to in-flight calls; cancellation signals cannot release lifetimes early and late preparation cannot enter actions.
  it.each(["prepare", "execute"] as const)("cancelling backend actions during %s waits for actual completion and blocks backtracking", async phase => {
    const entered = deferred<AbortSignal>(), end = actionGate();
    const wait = async (signal: AbortSignal) => { entered.resolve(signal); await end.promise; signal.throwIfAborted(); };
    const c = counter(phase === "prepare" ? { prepare: wait } : { execute: (_object, signal) => wait(signal) });
    const { service, sessionId } = open([c.plugin]), id = await create(service, sessionId);
    const controller = new AbortController();
    const call = c.context().session(sessionId).invoke(ChangeCount, { sessionId, id, kind: Counter.kind }, { amount: 1 }, { signal: controller.signal });
    const rejected = expect(call).rejects.toThrow();
    const signal = await entered.promise;
    controller.abort();
    expect(signal.aborted).toBe(true);
    await expect(service.sessions.execute({ type: "select", sessionId, nodeId: null })).rejects.toThrow("settle");
    expect(() => c.context().session(sessionId).remove({ sessionId, id, kind: Counter.kind })).toThrow("settle");
    end.resolve(); await rejected;
    expect(c.context().object(sessionId, Counter, id).get(State)).toBe(1);
  });

  // Close contract: entered actions can commit final facts; the new-call gate must not block the first finalization commit.
  it("backend actions already entered can save final records during close", async () => {
    const entered = deferred<AbortSignal>(), end = actionGate();
    let saved: number | null = null;
    const c = counter({ async execute(_object, signal) { entered.resolve(signal); await end.promise; expect(signal.aborted).toBe(true); },
      afterAction(object) { saved = object.get(State); } });
    const { service, sessionId } = open([c.plugin]), id = await create(service, sessionId);
    const call = c.context().session(sessionId).invoke(ChangeCount, { sessionId, id, kind: Counter.kind }, { amount: 1 });
    await entered.promise;
    const closing = service.close();
    end.resolve();
    await call; await closing;
    services.splice(services.indexOf(service), 1);
    expect(saved).toBe(3);
  });

  // Reentry on the same object conflicts explicitly; asynchronous work after action completion can submit again without turning historical call chains into permanent locks.
  it("rejects same-object reentry and releases completed action call chains", async () => {
    let deferred: Promise<void> | undefined;
    const resume = actionGate();
    const c = counter({ async execute(object, _signal, amount) {
      if (amount !== 2) return;
      await expect(object.session.invoke(ChangeCount, object.ref, { amount: 2 })).rejects.toMatchObject({ code: "conflict" });
      await expect(c.context().session(object.ref.sessionId).invoke(ChangeCount, object.ref, { amount: 2 })).rejects.toMatchObject({ code: "conflict" });
      deferred = resume.promise.then(() => object.session.invoke(ChangeCount, object.ref, { amount: 2 }));
    } });
    const { service, sessionId } = open([c.plugin]), id = await create(service, sessionId);
    await c.context().session(sessionId).invoke(ChangeCount, { sessionId, id, kind: Counter.kind }, { amount: 1 });
    resume.resolve(); await deferred;
    expect(c.context().object(sessionId, Counter, id).get(State)).toBe(6);
  });

  it("keeps live block groups local to overlapping progress scopes on the same resource", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const context = c.context();
    const { ref } = context.object(sessionId, Counter, await create(service, sessionId));
    const progress = (id: string): ModelRunEvent => ({ type: "progress",
      blocks: [{ id, responseId: id, ordinal: 0, kind: "text", text: id, endedAt: null }] });
    await context.execution.withProgress(ref, async first => {
      await context.execution.withProgress(ref, async second => {
        second.event(progress("b"));
        first.event(progress("a"));
        const watch = context.sessions.watch(sessionId, () => {});
        try {
          expect(watch.current.live.find(block => block.id === "a")?.group).toBe("one");
          expect(watch.current.live.find(block => block.id === "b")?.group).toBe("two");
        } finally { watch.close(); }
      }, "two");
    }, "one");
  });

  // Activity queries recover live work independently of notices and of how many overlapping scopes the resource owns.
  it("queries ongoing activities without replay, and ending one scope leaves its peer running", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const object = c.context().object(sessionId, Counter, await create(service, sessionId));
    const first = actionGate(), second = actionGate();
    const context = c.context();
    const read = () => context.ipc.calls.invoke(ReadResourceActivities, {}, {});
    let progress!: (value: number | null) => void;
    const a = context.execution.withActivity(object.ref, async scope => {
      progress = scope.progress;
      await first.promise;
      return "first";
    });
    const b = context.execution.withActivity(object.ref, async () => { await second.promise; });
    progress(0.6);
    // The query starts after both scopes; no startup event was observed by this reader.
    const before = await read();
    expect(before).toHaveLength(2);
    expect(before[0]).toMatchObject({ resource: object.ref, title: "Counter", progress: { value: 0.6 } });
    expect(new Set(before.map(entry => entry.id)).size).toBe(2);
    object.events.publish(ResourceNoticeRaised, { title: "Counter", kind: "attention" });
    expect(await read()).toEqual(before);
    const changed = deferred<void>();
    const subscription = context.ipc.events.subscribe(ResourceActivitiesChanged, {}, () => changed.resolve());
    await subscription.ready;
    progress(null);
    await changed.promise;
    expect((await read())[0]).not.toHaveProperty("progress");
    first.resolve();
    expect(await a).toBe("first");
    expect((await read()).map(entry => entry.id)).toEqual([before[1]!.id]);
    // A retained reporter cannot resurrect a closed scope.
    progress(1);
    second.resolve(); await b;
    expect(await read()).toEqual([]);
    subscription.close();
  });

  it("keeps an open instance visible without a session watch or timeline occupancy", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const context = c.context();
    const ref = context.object(sessionId, Counter, await create(service, sessionId)).ref;
    const read = () => context.ipc.calls.invoke(ReadResourceActivities, {}, {});
    await service.sessions.execute({ type: "watch", sessionId });
    const close = context.execution.openInstanceActivity(ref);
    await service.sessions.execute({ type: "unwatch", sessionId });
    expect(await read()).toEqual([{ id: expect.any(String), kind: "instance", resource: ref, title: "Counter" }]);
    expect(service.sessions.current(sessionId).progress.busyObjectIds).toEqual([]);

    close();
    const closeReopened = context.execution.openInstanceActivity(ref);
    close(); // An old close callback must not remove a reopened instance.
    expect(await read()).toHaveLength(1);
    closeReopened();
    expect(await read()).toEqual([]);
  });

  it("releases failed activities and keeps cancelled work visible until cleanup settles", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const object = c.context().object(sessionId, Counter, await create(service, sessionId));
    const context = c.context(), cancel = new AbortController(), cleanup = actionGate();
    const read = () => context.ipc.calls.invoke(ReadResourceActivities, {}, {});
    await expect(context.execution.withActivity(object.ref, async () => { throw new Error("Work failed"); })).rejects.toThrow("Work failed");
    expect(await read()).toEqual([]);
    const run = context.execution.withActivity(object.ref, async ({ signal }) => {
      await cleanup.promise;
      signal.throwIfAborted();
    }, { signal: cancel.signal });
    const settled = expect(run).rejects.toMatchObject({ name: "AbortError" });
    cancel.abort();
    expect(await read()).toHaveLength(1);
    cleanup.resolve(); await settled;
    expect(await read()).toEqual([]);
    const work = vi.fn();
    await expect(context.execution.withActivity(object.ref, work, { signal: cancel.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(work).not.toHaveBeenCalled();
    expect(await read()).toEqual([]);
  });

  it("validates activity ownership and cancels owned activity when the resource leaves the workbench", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId), object = c.context().object(sessionId, Counter, id);
    const context = c.context(), cleanup = actionGate(), cancelled = deferred<void>();
    const work = vi.fn();
    expect(() => context.execution.withActivity({ ...object.ref, kind: "foreign/item" }, work)).toThrow(expect.objectContaining({ code: "foreign_resource" }));
    expect(() => context.execution.withActivity({ ...object.ref, sessionId: "wrong" }, work)).toThrow(expect.objectContaining({ code: "unavailable" }));
    const run = context.execution.withActivity(object.ref, async ({ signal }) => {
      signal.addEventListener("abort", () => cancelled.resolve(), { once: true });
      await cleanup.promise;
      signal.throwIfAborted();
    });
    const settled = expect(run).rejects.toMatchObject({ name: "AbortError" });
    object.session.remove(object.ref);
    await cancelled.promise;
    cleanup.resolve(); await settled;
    expect(await context.ipc.calls.invoke(ReadResourceActivities, {}, {})).toEqual([]);
    expect(() => context.execution.withActivity(object.ref, work)).toThrow(expect.objectContaining({ code: "unavailable" }));
    expect(work).not.toHaveBeenCalled();
  });

  it("settles visible work during shutdown without publishing to the closed event transport", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const object = c.context().object(sessionId, Counter, await create(service, sessionId));
    const cleanup = actionGate(), cancelled = deferred<void>();
    const run = c.context().execution.withActivity(object.ref, async ({ signal }) => {
      signal.addEventListener("abort", () => cancelled.resolve(), { once: true });
      await cleanup.promise;
      signal.throwIfAborted();
    });
    const settled = expect(run).rejects.toMatchObject({ name: "AbortError" });
    const closing = service.close();
    await cancelled.promise;
    cleanup.resolve();
    await settled;
    await closing;
    services.splice(services.indexOf(service), 1);
  });

  // External providers use the same model tool catalog and read-only association facades; tool policy is captured at request start.
  it("external top-level tools bind callers, follow filtering, and attribute start notices to the calling resource", async () => {
    const c = counter(), other = pluginNamespace("test.questions");
    let invoked = 0;
    let emptyEncoding = false;
    const cached = { kind: "succeeded" as const, data: { answer: "Answer: Hello" } };
    const declaration = defineTopLevelTool({
      id: other.name("prompt"), name: "prompt", description: "Return an answer.", guidelines: [],
      requiresNotice: true,
      argsSchema: z.strictObject({ text: z.string() }).describe("Question text."),
      resultSchema: z.codec(z.string().nullable(), z.object({ answer: z.string() }), {
        decode: answer => ({ answer: answer ?? "null" }), encode: value => value.answer === "null" ? null : value.answer,
      }).describe("Answer text."), effect: "read", execution: "parallel",
      async execute(args, context) {
        invoked++;
        expect(context.object.ref.kind).toBe(Counter.kind);
        expect(context.callId).toBe("question");
        expect(context.object).not.toHaveProperty("commit");
        expect(() => context.object.get(State)).toThrow("another plugin");
        context.publish({ answer: "Waiting" });
        return emptyEncoding ? { kind: "succeeded", data: { answer: "null" } } : cached;
      },
    });
    const plugin = definePlugin({ namespace: other, modules: [defineModule(() => ({ topLevelTools: [declaration] }))] });
    const requests: ModelInput[] = [];
    const { service, sessionId } = open([c.plugin, plugin], () => ({ format: () => "test/1", validate() {}, prepare(input) {
      requests.push(input);
      return { async *stream() {
        yield { type: "part.start", part: { id: "q", kind: "toolcall", inputKind: "structured", name: "prompt", callId: "question" } };
        yield { type: "part.end", partId: "q", input: { kind: "structured", value: { text: "Hello" } } };
        yield { type: "finish", reason: "tool-calls", usage: null };
      } };
    } }));
    const target = await configureModel(service);
    const object = { id: await create(service, sessionId), sessionId, kind: Counter.kind };
    const notices: EventEnvelope<ResourceNotice>[] = [];
    const subscription = c.context().ipc.events.subscribe(ResourceNoticeRaised, {}, event => { notices.push(event); });
    await subscription.ready;
    const run = (allow?: string[]) => c.context().execution.run({
      access: object, interactive: true, target, requestParentId: c.context().session(sessionId).snapshot().position.nodeId,
      system: { blocks: [] }, messages: [], tools: { allow }, signal: new AbortController().signal, observer: { event() {} },
    });
    const allowed = await run(["prompt"]);
    expect(requests[0]!.tools.map(tool => tool.name)).toEqual(["resource_list", "resource_inspect", "resource_call", "resource_call_text", "resource_script", "prompt"]);
    expect(allowed.tools[0]).toMatchObject({ kind: "succeeded", implementation: { id: declaration.id }, data: "Answer: Hello",
      model: [{ kind: "text", text: '{"answer":"Answer: Hello"}' }] });
    expect(cached.data).toEqual({ answer: "Answer: Hello" });
    expect(allowed.tools[0]).not.toHaveProperty("resource");
    expect(notices).toMatchObject([{ source: { plugin: ns.id, resource: object }, data: { title: "Counter", kind: "attention" } }]);
    const denied = await run([]);
    expect(requests[1]!.tools.map(tool => tool.name)).toEqual(["resource_list", "resource_inspect", "resource_call", "resource_call_text", "resource_script"]);
    expect(denied.tools[0]?.kind).toBe("rejected");
    expect(notices).toHaveLength(1);
    expect(invoked).toBe(1);
    expect((await run(["prompt"])).tools[0]).toMatchObject({ kind: "succeeded", data: "Answer: Hello" });
    // Null means absent tool output; an unrepresentable final encoding fails while retaining the last valid progress value.
    emptyEncoding = true;
    const failed = await run(["prompt"]);
    expect(failed.tools[0]).toMatchObject({ kind: "failed", data: "Waiting" });
    // Progress and completion do not raise additional attention notices.
    expect(notices.map(event => event.data.kind)).toEqual(["attention", "attention", "attention"]);
    subscription.close();
  });

  // Attribution comes from the call and request context; a declaration after settlement must not land on a later call.
  it("records subjects declared by a top-level tool with its call and deferred request subjects with the request", async () => {
    const c = counter(), other = pluginNamespace("test.usage");
    using warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const path = `${Array(6).fill("a".repeat(91)).join("/")}/guide.md`;
    let late: (() => void) | undefined;
    const declaration = defineTopLevelTool({
      id: other.name("use"), name: "use", description: "Use a subject.", guidelines: [],
      argsSchema: z.strictObject({}).describe("No parameters."), resultSchema: z.null().describe("Nothing."), effect: "read", execution: "parallel",
      async execute(_args, context) {
        context.recordUsage({ kind: "", id: "x", relation: "read" });
        context.recordUsage({ kind: "skill", id: "a", source: "/user", relation: "read", part: path });
        late = () => context.recordUsage({ kind: "skill", id: "late", relation: "read" });
        return { kind: "succeeded", data: null };
      },
    });
    const plugin = definePlugin({ namespace: other, modules: [defineModule(() => ({ topLevelTools: [declaration] }))] });
    let calls = 0;
    const { service, sessionId } = open([c.plugin, plugin], () => ({ format: () => "test/1", validate() {}, prepare() {
      return { async *stream() {
        if (calls++ === 0) {
          yield { type: "part.start", part: { id: "u", kind: "toolcall", inputKind: "structured", name: "use", callId: "use" } };
          yield { type: "part.end", partId: "u", input: { kind: "structured", value: {} } };
          yield { type: "finish", reason: "tool-calls", usage: null };
        } else {
          yield { type: "part.start", part: { id: "t", kind: "text" } };
          yield { type: "part.delta", partId: "t", delta: "done" };
          yield { type: "part.end", partId: "t" };
          yield { type: "finish", reason: "stop", usage: null };
        }
      } };
    } }));
    const target = await configureModel(service);
    const object = { id: await create(service, sessionId), sessionId, kind: Counter.kind };
    const run = (allow: string[], usage: { kind: string; id: string; relation: string; quantity?: number }[]) => c.context().execution.run({
      access: object, interactive: true, target, requestParentId: null, tools: { allow }, signal: new AbortController().signal, observer: { event() {} },
      system: { blocks: [] }, messages: [], usage,
    });
    const result = await run(["use"], [{ kind: "skill-catalog", id: "catalog", relation: "context", quantity: 120 }]);
    expect(result.tools.map(tool => tool.kind)).toEqual(["succeeded"]);
    late!();
    expect((await run([], [{ kind: "", id: "bad", relation: "context" }])).reason).toBe("completed");
    expect(warning).toHaveBeenCalledTimes(2);
    const read = (subjectKind: string) => service.telemetry.execute({ type: "query", filter: { from: null, to: null, utcOffsetMinutes: 0 }, query: { kind: "subjects", subject: { kind: subjectKind } } });
    expect(read("skill")).toMatchObject({ kind: "query", result: { rows: [{ id: "a", source: "/user", requests: 1, successfulCalls: 1 }] } });
    expect(service.telemetry.execute({ type: "query", filter: { from: null, to: null, utcOffsetMinutes: 0 },
      query: { kind: "subject-activity", subject: { kind: "skill", id: "a" }, granularity: "day" },
    })).toMatchObject({ kind: "query", result: { files: [{ label: path, calls: 1 }] } });
    expect(read("skill-catalog")).toMatchObject({ kind: "query", result: { rows: [{ id: "catalog", requests: 1, quantity: 120 }] } });
  });

  it("records subjects declared by a resource tool with its call and drops invalid or late declarations", async () => {
    const c = counter(), other = pluginNamespace("test.resource.usage");
    using warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Receiver = other.resource("receiver", z.strictObject({}));
    const CreateReceiver = defineCreation(Receiver, { id: other.name("create-receiver"), schema: z.null() });
    const tool = defineTool({ id: other.name("inspect_usage"), name: "inspect_usage", description: "Record usage.", guidelines: [],
      argsSchema: z.strictObject({}).describe("No arguments.") });
    const implementation = defineImplementation({
      id: other.name("inspect_usage.impl"), resource: Counter, tool, targetSchema: z.null().describe("Whole counter."),
      schema: z.null().describe("Nothing."), effect: "read", execution: "parallel",
    });
    let late: (() => void) | undefined;
    let otherContext!: PluginContext;
    const plugin = definePlugin({ namespace: other, modules: [defineModule(plugin => {
      otherContext = plugin;
      return {
        resources: [implementResource(Receiver, View, {
          links: { receive: true },
          creation: implementCreation(CreateReceiver, { create: () => ({ title: "Receiver", data: {} }) }),
          project: () => ({ value: 0 }),
          inspect: async () => ({}),
        })],
        tools: [implementTool(implementation, {
          async call(_data, _target, _args, context) {
            context.recordUsage({ kind: "", id: "bad", relation: "call" });
            context.recordUsage({ kind: "mcp-tool", id: "search", source: "docs", relation: "call" });
            late = () => context.recordUsage({ kind: "mcp-tool", id: "late", source: "docs", relation: "call" });
            return { kind: "succeeded", data: null };
          },
        })],
      };
    })] });
    let calls = 0;
    let counterId = "";
    const { service, sessionId } = open([c.plugin, plugin], () => ({ format: () => "test/1", validate() {}, prepare() {
      return { async *stream() {
        if (calls++ === 0) {
          yield { type: "part.start", part: { id: "rc", kind: "toolcall", inputKind: "structured", name: "resource_call", callId: "rc" } };
          yield { type: "part.end", partId: "rc", input: { kind: "structured", value: { resource_id: counterId, tool: "inspect_usage", target: null, args: {} } } };
          yield { type: "finish", reason: "tool-calls", usage: null };
        } else {
          yield { type: "part.start", part: { id: "t", kind: "text" } };
          yield { type: "part.delta", partId: "t", delta: "done" };
          yield { type: "part.end", partId: "t" };
          yield { type: "finish", reason: "stop", usage: null };
        }
      } };
    } }));
    const target = await configureModel(service);
    counterId = await create(service, sessionId);
    await service.sessions.execute({ type: "resource.create", sessionId, kind: Receiver.kind, creation: { id: CreateReceiver.id }, input: null, position: { x: 1, y: 0 } });
    const receiverId = service.sessions.current(sessionId).workbench.objects.find(object => object.kind === Receiver.kind)!.id;
    await service.sessions.execute({ type: "link.set", sessionId, receiverId, resourceId: counterId, linked: true });
    const run = () => otherContext.execution.run({
      access: { id: receiverId, sessionId, kind: Receiver.kind }, interactive: true, target, requestParentId: null,
      tools: { allow: ["inspect_usage"] }, signal: new AbortController().signal, observer: { event() {} }, system: { blocks: [] }, messages: [],
    });
    const first = await run();
    expect(first.tools.map(item => item.kind)).toEqual(["succeeded"]);
    late!();
    expect((await run()).reason).toBe("completed");
    expect(warning).toHaveBeenCalledTimes(1);
    const read = (id: string) => service.telemetry.execute({
      type: "query", filter: { from: null, to: null, utcOffsetMinutes: 0 }, query: { kind: "subjects", subject: { kind: "mcp-tool", id } },
    });
    expect(read("search")).toMatchObject({ kind: "query", result: { rows: [{ id: "search", source: "docs", requests: 1, successfulCalls: 1 }] } });
    expect(read("late")).toMatchObject({ kind: "query", result: { rows: [] } });
  });

  // Top-level tools override complete declarations in user-list order; failed contributions reserve no names, and model declarations and execution identities share the same winner.
  it.each(["loaded", "setup-failed", "validation-failed"] as const)("same-name top-level tools replace built-in ask_user when the latter's state is %s", async state => {
    const c = counter(), first = pluginNamespace("test.first"), last = pluginNamespace("test.last");
    const invoked: string[] = [];
    const previous = defineTopLevelTool({
      id: first.name("ask"), name: "ask_user", description: "First question UI.", guidelines: [],
      argsSchema: z.strictObject({ number: z.number() }).describe("Question number."), resultSchema: z.number().describe("Answer number."),
      effect: "read", execution: "parallel",
      async execute(value) { invoked.push(first.id); return { kind: "succeeded", data: value.number }; },
    });
    const replacement = defineTopLevelTool({
      id: last.name("ask"), name: "ask_user", description: "Replacement question UI.", guidelines: [],
      argsSchema: z.strictObject({ prompt: z.string() }).describe("Question prompt."),
      resultSchema: z.string().describe("Answer text."), effect: "read", execution: "parallel",
      async execute(value) { invoked.push(last.id); return { kind: "succeeded", data: value.prompt }; },
    });
    const missingAction = defineAction(last.resource("missing", z.object({})), { id: last.name("missing"), schema: z.null() });
    const later = definePlugin({ namespace: last, modules: [
      defineModule(() => ({ topLevelTools: [replacement],
        ...(state === "validation-failed" ? { preparers: [{ id: "invalid", contract: missingAction, prepare: () => ({ action: "accept" as const }) }] } : {}) })),
      defineModule(() => { if (state === "setup-failed") throw new Error("Setup failed."); return {}; }),
    ] });
    // The normal case deliberately initializes the later entry first to verify user-list precedence; failure cases keep the first entry independently available.
    const earlier = definePlugin({ namespace: first,
      modules: [defineModule(() => ({ topLevelTools: [previous] }))] });
    const requests: ModelInput[] = [];
    const { service, sessionId } = open([c.plugin, earlier, later], () => ({
      format: () => "test/1", validate() {}, prepare(input) {
        requests.push(input);
        return { async *stream() {
          yield { type: "part.start", part: { id: "q", kind: "toolcall", inputKind: "structured", name: "ask_user", callId: "question" } };
          yield { type: "part.end", partId: "q", input: { kind: "structured", value: (state === "loaded" ? { prompt: "Hello" } : { number: 42 }) as Json } };
          yield { type: "finish", reason: "tool-calls", usage: null };
        } };
      },
    }), undefined, new Map([[first.id, state === "loaded" ? [last.id] : []]]));
    const target = await configureModel(service);
    const object = { id: await create(service, sessionId), sessionId, kind: Counter.kind };
    const result = await c.context().execution.run({
      access: object, interactive: true, target, requestParentId: c.context().session(sessionId).snapshot().position.nodeId,
      system: { blocks: [] }, messages: [], tools: { allow: ["ask_user"] }, signal: new AbortController().signal, observer: { event() {} },
    });
    const selected = state === "loaded" ? replacement : previous;
    expect(service.sessions.plugins.find(plugin => plugin.id === last.id)?.status).toBe(state === "loaded" ? "loaded" : "failed");
    expect(requests[0]!.tools.filter(tool => tool.name === "ask_user")).toMatchObject([{
      description: selected.description, parameters: { type: "object" },
    }]);
    expect(result.tools[0]).toMatchObject({
      kind: "succeeded", implementation: { id: selected.id }, data: state === "loaded" ? "Hello" : 42,
    });
    expect(invoked).toEqual([state === "loaded" ? last.id : first.id]);
  });

  // External contributions may associate other plugins' objects, while the host still protects declaration instances, origins, and private-data boundaries.
  it("typed calls bind real associated objects and backend origins and reject forged contracts, cross-session references, and invalid output", async () => {
    const c = counter(), other = pluginNamespace("test.questions");
    const query = defineCall(other.name("query"), { scope: "object", input: z.string().trim(), output: z.string() });
    const invalid = defineCall(other.name("invalid"), { scope: "object", input: z.null(), output: z.number() });
    const plugin = definePlugin({ namespace: other, modules: [defineModule(() => ({
      calls: [
        implementCall(query, async (input, context) => {
          expect(context.source).toEqual({ plugin: ns.id, resource: null });
          expect(context.object.ref.kind).toBe(Counter.kind);
          expect(context.object.snapshot()?.title).toBe("Counter");
          expect(() => context.object.get(State)).toThrow("another plugin");
          expect(context.object).not.toHaveProperty("commit");
          return input;
        }),
        implementCall(invalid, async () => "not a number" as never),
      ],
    }))] });
    const { service, sessionId } = open([c.plugin, plugin]);
    const id = await create(service, sessionId);
    const object = { id, sessionId, kind: Counter.kind };
    expect(await c.context().ipc.calls.invoke(query, " value ", { object })).toBe("value");
    await expect(c.context().ipc.calls.invoke({ ...query }, "value", { object })).rejects.toMatchObject({ code: "invalid_argument" });
    const otherSession = service.sessions.tree.create("Other");
    await expect(service.sessions.calls.invoke(query.id, "value", { object: { ...object, sessionId: otherSession } }, null)).rejects.toMatchObject({ code: "unavailable" });
    await expect(service.sessions.calls.invoke(invalid.id, null, { object }, null)).rejects.toThrow();
  });

  // Read-only calls do not occupy timelines; cancellation and host close still wait for actual handler completion.
  it.each(["renderer", "plugin"] as const)("%s read-only calls do not mark resources busy and still wait for actual cleanup after cancellation", async source => {
    const c = counter(), other = pluginNamespace("test.questions");
    const wait = defineCall(other.name("wait"), { scope: "object", input: z.null(), output: z.null() });
    let signal!: AbortSignal, release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const plugin = definePlugin({ namespace: other, modules: [defineModule(() => ({
      calls: [implementCall(wait, async (_input, context) => { signal = context.signal; await gate; return null; })],
    }))] });
    const { service, sessionId } = open([c.plugin, plugin]);
    const object = { id: await create(service, sessionId), sessionId, kind: Counter.kind };
    const controller = new AbortController();
    const waiting = source === "renderer"
      ? service.sessions.calls.invoke(wait.id, null, { object, signal: controller.signal }, null)
      : c.context().ipc.calls.invoke(wait, null, { object, signal: controller.signal });
    const rejected = expect(waiting).rejects.toThrow();
    try {
      expect(service.sessions.running).toBe(false);
      expect(service.sessions.current(sessionId).progress).toMatchObject({ busyObjectIds: [] });
      controller.abort();
      expect(signal.aborted).toBe(true);
      expect(service.sessions.running).toBe(false);
      expect(service.sessions.current(sessionId).progress.busyObjectIds).toEqual([]);
    } finally { release(); }
    await rejected;
    expect(service.sessions.running).toBe(false);
  });

  it("actions validate identity, resource ownership, and input against host contracts and rejected calls leave no writes", async () => {
    const c = counter();
    const { service, sessionId } = open([c.plugin]);
    const objectId = await create(service, sessionId);
    const before = service.sessions.tree.nodes(sessionId).map(flat).length;
    for (const command of [
      { ...resourceCall(ChangeCount, { amount: 1 }), id: "test.counter/missing" },
      { id: SubmitAgentInput.id, input: { amount: 1 } },
      { id: ChangeCount.id, input: { amount: "wrong" } },
    ]) {
      await expect(service.sessions.execute({ type: "resource.command", sessionId, objectId, command })).rejects.toMatchObject({ code: "invalid_request" });
    }
    expect(service.sessions.tree.nodes(sessionId).map(flat)).toHaveLength(before);
    expect(c.context().object(sessionId, Counter, objectId).get(State)).toBe(1);
  });
  it("publishes the new card before replying to its creation request", async () => {
    const changed = vi.fn<(event: SessionChanged) => void>();
    const { service, sessionId } = open([counter().plugin], undefined, changed);
    const existing = await create(service, sessionId);
    await service.sessions.execute({ type: "watch", sessionId });
    const reply = await service.sessions.execute({ type: "resource.create", sessionId, kind: Counter.kind,
      creation: { id: CreateCounter.id }, input: 2, position: { x: 800, y: 0 } });
    if (reply.kind !== "resource.created") throw new Error("Expected the new resource identity.");
    expect(reply.objectId).not.toBe(existing);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ kind: "session.changed",
      workbench: expect.objectContaining({ objects: expect.arrayContaining([
        expect.objectContaining({ id: reply.objectId, presentation: expect.objectContaining({ data: { value: 2 } }) }),
      ]) }),
    }));
  });
  it("creation inputs parse once and create uses transformed results after preparation acceptance", async () => {
    const transform = vi.fn((value: number) => value + 1);
    const contract = defineCreation(Counter, { id: ns.name("transform"), schema: z.number().transform(transform) });
    const created = vi.fn((_value: number) => ({ title: "Counter", data: {} }));
    const prepare = vi.fn((_value: number) => ({ action: "accept" as const }));
    const plugin = definePlugin({ namespace: ns, modules: [defineModule(() => ({
      resources: [implementResource(Counter, View, {
        creation: implementCreation(contract, { prepare, create: created }), project: () => ({ value: 0 }), inspect: async () => null,
      })],
    }))] });
    const { service, sessionId } = open([plugin]);
    await service.sessions.execute({ type: "resource.create", sessionId, kind: Counter.kind,
      creation: { id: contract.id }, input: 0, position: { x: 0, y: 0 } });
    expect(transform).toHaveBeenCalledOnce();
    expect(prepare.mock.calls[0]?.[0]).toBe(1);
    expect(created.mock.calls[0]?.[0]).toBe(1);
  });
  it("action preparation reuses parsed results and replacements parse once as new input through the resource owner's schema", async () => {
    const transform = vi.fn((value: string) => Number(value) + 1);
    const action = defineAction(Counter, { id: ns.name("transform"), schema: z.string().regex(/^\d+$/u).transform(transform) });
    const seen: number[] = [], executed = vi.fn();
    const c = counter();
    const plugin = definePlugin({ ...c.plugin, modules: [defineModule(context => {
      const contribution = c.plugin.modules[0]!.setup(context);
      return { ...contribution, resources: contribution.resources!.map(resource => ({
        ...resource, actions: [implementAction(action, {
          prepare(value) { seen.push(value); return { action: "accept" }; },
          async execute(value) { executed(value); },
        })],
      })) };
    })] });
    let replacement = "10", rejected = false;
    const preparers = definePlugin({ namespace: pluginNamespace("test.prepare"), modules: [defineModule(() => ({
      preparers: [
        implementPreparer(action, { id: "accept", prepare(value) { seen.push(value); return { action: "accept" }; } }),
        implementPreparer(action, { id: "replace", prepare() { return { action: "replace" as const, input: replacement }; } }),
        implementPreparer(action, { id: "after", prepare(value) { seen.push(value); return rejected ? { action: "reject", code: "blocked", message: "Blocked by preparer." } : { action: "accept" }; } }),
      ],
    }))] });
    const { service, sessionId } = open([plugin, preparers]);
    const objectId = await create(service, sessionId);
    const invoke = () => service.sessions.execute({ type: "resource.command", sessionId, objectId, command: resourceCall(action, "0") });
    await invoke();
    expect(seen).toEqual([1, 11, 11]);
    expect(transform.mock.calls.map(([value]) => value)).toEqual(["0", "10"]);
    expect(executed).toHaveBeenCalledExactlyOnceWith(11);
    replacement = "invalid";
    await expect(invoke()).rejects.toMatchObject({ code: "invalid_request" });
    expect(executed).toHaveBeenCalledTimes(1);
    replacement = "10"; rejected = true;
    await expect(invoke()).rejects.toThrow("Blocked by preparer.");
    expect(executed).toHaveBeenCalledTimes(1);
  });
  it("close cancels and awaits in-flight preparation without releasing host facilities before preparation ends", async () => {
    const c = counter();
    let preparationSignal!: AbortSignal;
    let begin!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { begin = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const observer = definePlugin({ namespace: pluginNamespace("test.prepare-close"), modules: [defineModule(() => ({
      preparers: [{ id: "hold", contract: ChangeCount, async prepare(_input, { signal }) {
        preparationSignal = signal; begin(); await held; return { action: "accept" };
      } }],
    }))] });
    const { service, sessionId } = open([c.plugin, observer]);
    const objectId = await create(service, sessionId);
    const invocation = service.sessions.execute({ type: "resource.command", sessionId, objectId, command: resourceCall(ChangeCount, { amount: 1 }) });
    const rejected = expect(invocation).rejects.toThrow();
    await started;
    let closed = false;
    const closing = service.close().then(() => { closed = true; });
    services.splice(services.indexOf(service), 1);
    expect(preparationSignal.aborted).toBe(true);
    await Promise.resolve();
    expect(closed).toBe(false);
    release();
    await Promise.all([closing, rejected]);
    expect(closed).toBe(true);
  });
  it("home input preparation replacements must satisfy submission contracts and failures create no sessions", async () => {
    const namespace = pluginNamespace("test.first-input");
    const prepare = vi.fn(() => ({ action: "replace" as const, input: {} as never }));
    const plugin = definePlugin({ namespace, modules: [defineModule(() => ({
      preparers: [implementPreparer(SubmitAgentInput, { id: "empty-input", prepare })],
    }))] });
    const { service } = open([plugin]);
    const target = await configureModel(service);
    const before = service.sessions.tree.list();
    await expect(service.sessions.entries.invoke(ConversationEntry.id, { submissionId: nanoid(16),
      selection: { agent: "general", model: `${target.provider}/${target.model}`, thinking: null },
      parts: [{ kind: "text", text: "First" }], folderId: null }, {}, null)).rejects.toMatchObject({ code: "invalid_argument" });
    expect(prepare).toHaveBeenCalledOnce();
    expect(service.sessions.tree.list()).toEqual(before);
    expect(service.sessions.running).toBe(false);
  });
  it("saves and runs the prepared Home input with the same resource identity", async () => {
    const namespace = pluginNamespace("test.first-replacement");
    let preparedRef: ObjectReader["ref"] | undefined;
    const plugin = definePlugin({ namespace, modules: [defineModule(() => ({
      preparers: [implementPreparer(SubmitAgentInput, { id: "replace-input", prepare(input, context) {
        preparedRef = context.object.ref;
        return { action: "replace", input: { ...input, parts: [{ kind: "text" as const, text: "Prepared" }] } };
      } })],
    }))] });
    const request = deferred<ModelInput["messages"]>();
    const { service } = open([plugin], () => ({
      format: () => "test", validate() {},
      prepare(input) {
        request.resolve(input.messages);
        return { async *stream() { yield { type: "finish", reason: "stop", usage: null } as const; } };
      },
    }));
    const target = await configureModel(service);
    const result = await service.sessions.entries.invoke(ConversationEntry.id, { submissionId: nanoid(16),
      selection: { agent: "general", model: `${target.provider}/${target.model}`, thinking: null },
      parts: [{ kind: "text", text: "Original" }], folderId: null }, {}, null) as { sessionId: string };
    const view = service.sessions.current(result.sessionId);
    expect(service.sessions.tree.nodes(result.sessionId).find(node => node.contract === AgentInputMessage.id)?.data).toMatchObject({ parts: [{ kind: "text", text: "Prepared" }] });
    expect(view.title).toBe("Prepared");
    expect(preparedRef).toEqual({ sessionId: result.sessionId, id: view.workbench.objects[0]!.id, kind: "asterism.builtin/agent" });
    expect(await request.promise).toContainEqual(expect.objectContaining({ kind: "input", parts: [{ kind: "text", text: "Prepared" }] }));
  });

  it("opens the Agent with the first Home message even when no model is configured", async () => {
    const ended = deferred<z.infer<typeof AgentTurnEnded.schema>>();
    const listener = definePlugin({ namespace: pluginNamespace("test.home-model-failure"), setup(plugin) {
      plugin.ipc.events.subscribe(AgentTurnEnded, {}, event => { if (event.data.settled) ended.resolve(event.data); });
      return {};
    } });
    const { service } = open([listener]);
    const parts = [{ kind: "text", text: "Keep this message" }];
    const { sessionId, agentId } = await service.sessions.entries.invoke(ConversationEntry.id, { submissionId: nanoid(16),
      selection: { agent: "general", model: null, thinking: null }, parts, folderId: null }, {}, null) as z.infer<typeof ConversationEntry.output>;
    const { workbench } = service.sessions.current(sessionId);
    expect(workbench.canvasVisible).toBe(false);
    expect(workbench.islands.find(island => island.id === workbench.focusedIslandId)?.view).toMatchObject({
      kind: "object", objectId: agentId,
    });
    const input = service.sessions.tree.nodes(sessionId).find(node => node.contract === AgentInputMessage.id);
    expect(input?.data).toMatchObject({ parts });
    expect(await ended.promise).toMatchObject({ reason: "failed", inputId: input?.id });
    expect(service.sessions.current(sessionId).workbench.objects.find(object => object.id === agentId)?.presentation).toMatchObject({
      data: { feedback: [expect.objectContaining({ level: "error", message: expect.stringContaining("no configured model") })] },
    });
  });

  it("leaves no session behind when a Home resource cannot be prepared", async () => {
    const { root, service } = open([]);
    const before = service.sessions.tree.list();
    const create = (resources: SessionResources) =>
      service.sessions.entries.invoke(ConversationEntry.id, { resources }, {}, null);
    await expect(create({ directories: [join(root, "does-not-exist")], creations: ["asterism.builtin/web.create"] }))
      .rejects.toMatchObject({ code: "invalid_request" });
    await expect(create({ creations: ["asterism.builtin/directory.create"] }))
      .rejects.toMatchObject({ code: "invalid_argument" });
    await expect(create({ creations: ["missing.plugin/unknown.create"] }))
      .rejects.toMatchObject({ code: "not_found" });
    expect(service.sessions.tree.list()).toEqual(before);
  });

  it("opens the Home canvas without a message and shares only directories, Web and MCP with the pool", async () => {
    const projectDir = mkdtempSync(join(tmpdir(), "asterism-home-assembly-"));
    roots.push(projectDir);
    const ext = pluginNamespace("test.home-ext");
    const Memory = ext.resource("memory", z.strictObject({}));
    const MemoryView = ext.data("memory.view", z.strictObject({}));
    const CreateMemory = defineCreation(Memory, { id: ext.name("memory.create"), schema: z.strictObject({}) });
    const extPlugin = definePlugin({
      namespace: ext,
      modules: [
        defineModule(() => ({
          resources: [implementResource(Memory, MemoryView, {
            creation: implementCreation(CreateMemory, { create: () => ({ title: "Memory", data: {} }) }),
            project: () => ({}),
            inspect: async () => ({}),
          })],
        })),
        defineAgentCreation({ id: CreateMemory.id, creation: CreateMemory, description: "Attach a session memory resource." }),
      ],
    });
    const { service } = open([extPlugin]);
    const { sessionId, agentId } = await service.sessions.entries.invoke(ConversationEntry.id, {
      resources: {
        directories: [projectDir],
        creations: ["asterism.builtin/web.create", "asterism.builtin/mcp.create", "asterism.builtin/subagent-pool.create", CreateMemory.id],
      },
    }, {}, null) as z.infer<typeof ConversationEntry.output>;
    const { workbench } = service.sessions.current(sessionId);
    expect(workbench).toMatchObject({ canvasVisible: true, focusedIslandId: null, islands: [] });
    expect(service.sessions.tree.nodes(sessionId).some(node => node.contract === AgentInputMessage.id)).toBe(false);

    const pool = workbench.objects.find(object => object.kind === "asterism.builtin/subagent-pool")!;
    const linkedKinds = (receiverId: string) => workbench.links
      .filter(link => link.receiverId === receiverId)
      .map(link => workbench.objects.find(object => object.id === link.resourceId)!.kind)
      .sort();
    const shared = ["asterism.builtin/directory", "asterism.builtin/mcp", "asterism.builtin/web"];
    expect(linkedKinds(agentId)).toEqual([...shared, pool.kind, Memory.kind].sort());
    expect(linkedKinds(pool.id)).toEqual(shared);
  });

  it("attaches directories to an Agent by deduplicating paths, reusing existing directories, and reporting already-linked ones", async () => {
    const dirA = mkdtempSync(join(tmpdir(), "asterism-attach-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "asterism-attach-b-"));
    try {
      const { service } = open([]);
      const { sessionId } = await service.sessions.entries.invoke(ConversationEntry.id, {
        submissionId: nanoid(16),
        selection: { agent: "general", model: null, thinking: null },
        folderId: null,
      }, {}, null) as { sessionId: string };
      const agent = service.sessions.current(sessionId).workbench.objects.find(object => object.kind === "asterism.builtin/agent")!;
      const agentRef = { sessionId, id: agent.id, kind: agent.kind };

      // Duplicate paths in a single call create and link one directory resource.
      expect(await service.sessions.calls.invoke(AttachAgentDirectories.id, { paths: [dirA, dirA] }, { object: agentRef }, null))
        .toEqual({ created: 1, linked: 1, alreadyLinked: 0 });
      // Repeating an already-linked directory counts it as alreadyLinked while creating and linking a new one.
      expect(await service.sessions.calls.invoke(AttachAgentDirectories.id, { paths: [dirA, dirB] }, { object: agentRef }, null))
        .toEqual({ created: 1, linked: 1, alreadyLinked: 1 });

      const afterAttach = service.sessions.current(sessionId).workbench;
      const dirs = afterAttach.objects.filter(object => object.kind === "asterism.builtin/directory");
      expect(dirs).toHaveLength(2);
      expect(afterAttach.links).toEqual(expect.arrayContaining(dirs.map(dir => ({ receiverId: agent.id, resourceId: dir.id }))));

      // Unlinking an existing directory and re-attaching it reuses the existing resource without creating a duplicate.
      await service.sessions.execute({ type: "link.set", sessionId, receiverId: agent.id, resourceId: dirs[1]!.id, linked: false });
      expect(await service.sessions.calls.invoke(AttachAgentDirectories.id, { paths: [dirB] }, { object: agentRef }, null))
        .toEqual({ created: 0, linked: 1, alreadyLinked: 0 });
      const finalWorkbench = service.sessions.current(sessionId).workbench;
      expect(finalWorkbench.objects.filter(object => object.kind === "asterism.builtin/directory")).toHaveLength(2);
      expect(finalWorkbench.links).toContainEqual({ receiverId: agent.id, resourceId: dirs[1]!.id });
    } finally {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });

  it("delivers a newly committed image on the next model request without granting access off that path", async () => {
    let context!: PluginContext;
    const settled = [deferred<void>(), deferred<void>()];
    let turn = 0;
    const listener = definePlugin({ namespace: pluginNamespace("test.image-input"), setup(plugin) {
      context = plugin;
      plugin.ipc.events.subscribe(AgentTurnEnded, {}, event => {
        if (event.data.settled) settled[turn++]?.resolve();
      });
      return {};
    } });
    const requests: ModelInput["messages"][] = [];
    const { service } = open([listener], () => ({
      format: () => "test", validate() {},
      prepare(input) {
        if (input.tools.length) requests.push(input.messages);
        return { async *stream() {
          yield { type: "part.start", part: { id: "body", kind: "text" } } as const;
          yield { type: "part.delta", partId: "body", delta: "Received." } as const;
          yield { type: "part.end", partId: "body" } as const;
          yield { type: "finish", reason: "stop", usage: null } as const;
        } };
      },
    }));
    const target = await configureModel(service, ["image"]);
    const { sessionId } = await service.sessions.entries.invoke(ConversationEntry.id, {
      submissionId: nanoid(16), selection: { agent: "general", model: `${target.provider}/${target.model}`, thinking: null },
      parts: [{ kind: "text", text: "Start a conversation" }], folderId: null,
    }, {}, null) as { sessionId: string };
    await settled[0]!.promise;
    const session = context.session(sessionId);
    const beforeImage = session.snapshot();
    const agent = beforeImage.resources.all().find(resource => resource.ref.kind === "asterism.builtin/agent")!.ref;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jr6sAAAAASUVORK5CYII=", "base64");
    const ref = await context.content.withScope(async content => {
      const file = await content.stage(png);
      await session.invoke(SubmitAgentInput, agent, { submissionId: nanoid(16), mode: "follow", sender: { kind: "user" },
        parts: [{ kind: "text", text: "Look at this screenshot" }, { kind: "file", file, mediaType: "image/png", filename: "screenshot.png" }],
      }, { content });
      return file;
    });
    await settled[1]!.promise;
    const input = requests.at(-1)?.at(-1);
    if (input?.kind !== "input") throw new Error("Expected the submitted image in the next input");
    expect(input.parts).toContainEqual({ kind: "text", text: "Look at this screenshot" });
    expect(input.parts.filter(part => part.kind === "file")).toEqual([
      { kind: "file", data: new Uint8Array(png), mediaType: "image/png", filename: "screenshot.png" },
    ]);
    await vi.waitFor(() => expect(service.sessions.running).toBe(false));
    await service.sessions.execute({ type: "select", sessionId, nodeId: beforeImage.position.nodeId });
    await expect(service.content.execute({ type: "read.open", source: { sessionId, objectId: agent.id }, ref }))
      .rejects.toMatchObject({ code: "foreign_resource" });
  });

  it("observes accepted inputs independently of delivery and reports turn boundaries without splitting steering", async () => {
    const accepted: z.infer<typeof AgentInputAccepted.schema>[] = [];
    const acceptedResources: boolean[] = [];
    const endings: z.infer<typeof AgentTurnEnded.schema>[] = [];
    const delivered: SessionRecord[] = [];
    const prepared: string[] = [];
    const requests: ModelInput["messages"][] = [];
    const entered = Array.from({ length: 3 }, () => deferred<void>());
    const release = Array.from({ length: 3 }, () => actionGate());
    const firstTurn = deferred<void>(), settled = deferred<void>();
    let observer!: PluginContext;
    const listener = definePlugin({ namespace: pluginNamespace("test.agent-events"), modules: [defineModule(plugin => {
      observer = plugin;
      plugin.ipc.events.subscribe(AgentInputAccepted, {}, event => {
        accepted.push(event.data);
        const snapshot = plugin.session(event.source!.resource!.sessionId).snapshot();
        acceptedResources.push(snapshot.resources.all().some(resource => resource.ref.id === event.source!.resource!.id));
      });
      plugin.ipc.events.subscribe(AgentTurnEnded, {}, event => {
        endings.push(event.data);
        if (event.data.settled) settled.resolve(); else firstTurn.resolve();
      });
      return {
        preparers: [implementPreparer(SubmitAgentInput, {
          id: "prepare-message",
          prepare(input) {
            const text = input.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n");
            if (text === "Reject") return { action: "reject", code: "blocked", message: "Input rejected." };
            prepared.push(text);
            return { action: "replace", input: { ...input, parts: [{ kind: "text" as const, text: `Prepared: ${text}` }] } };
          },
        })],
        observers: [{ id: "delivered", committed({ records }) {
          delivered.push(...records.filter(record => AgentInputMessage.decode(record)?.status === "known"));
        } }],
      };
    })] });
    const c = counter();
    const { service, sessionId } = open([c.plugin, listener], () => ({
      format: () => "test", validate() {},
      prepare(input) {
        const index = requests.push(input.messages) - 1;
        return { async *stream() {
          entered[index]!.resolve();
          await release[index]!.promise;
          yield { type: "part.start", part: { id: "body", kind: "text" } } as const;
          yield { type: "part.delta", partId: "body", delta: `Response ${index + 1}` } as const;
          yield { type: "part.end", partId: "body" } as const;
          yield { type: "finish", reason: "stop", usage: null } as const;
        } };
      },
    }));
    const target = await configureModel(service);
    const source = await c.context().session(sessionId).create(CreateCounter, 1);
    const sourceRef = { sessionId: source.sessionId, id: source.id, kind: source.kind };
    const initial = {
      submissionId: nanoid(16), selection: { agent: "general", model: `${target.provider}/${target.model}`, thinking: null },
      parts: [{ kind: "text" as const, text: "Home" }], folderId: null,
    };
    await expect(service.sessions.entries.invoke(ConversationEntry.id, {
      ...initial, submissionId: nanoid(16), parts: [{ kind: "text", text: "Reject" }],
    }, {}, null)).rejects.toThrow("Input rejected.");
    expect(accepted).toEqual([]);
    const result = await service.sessions.entries.invoke(ConversationEntry.id, initial, {}, null) as { sessionId: string };
    await entered[0]!.promise;
    const session = observer.session(result.sessionId);
    const agent = session.snapshot().resources.all().find(resource => resource.ref.kind === "asterism.builtin/agent")!.ref;
    const steer = {
      submissionId: nanoid(16), mode: "steer" as const, parts: [{ kind: "text" as const, text: "Steering" }],
      sender: { kind: "agent" as const, resource: sourceRef, name: "Reviewer" },
    };
    const follow = {
      submissionId: nanoid(16), mode: "follow" as const, parts: [{ kind: "text" as const, text: "Event facts" }],
      sender: { kind: "event" as const, resource: sourceRef, name: "Counter" },
    };
    await session.invoke(SubmitAgentInput, agent, steer);
    await session.invoke(SubmitAgentInput, agent, follow);
    await session.invoke(SubmitAgentInput, agent, steer);
    await expect(session.invoke(SubmitAgentInput, agent, {
      submissionId: nanoid(16), mode: "steer", parts: [{ kind: "text", text: "Reject" }],
    })).rejects.toThrow("Input rejected.");
    expect(prepared).toEqual(["Home", "Steering", "Event facts", "Steering"]);
    expect(accepted.map(({ input, queued }) => [input.submissionId, input.sender.kind, input.parts, queued])).toEqual([
      [initial.submissionId, "user", [{ kind: "text", text: "Prepared: Home" }], false],
      [steer.submissionId, "agent", [{ kind: "text", text: "Prepared: Steering" }], true],
      [follow.submissionId, "event", [{ kind: "text", text: "Prepared: Event facts" }], true],
    ]);
    expect(delivered).toHaveLength(1);
    expect(acceptedResources).toEqual([true, true, true]);
    release[0]!.resolve();
    await entered[1]!.promise;
    expect(endings).toEqual([]);
    expect(JSON.stringify(requests[1])).toContain("Prepared: Steering");
    expect(JSON.stringify(requests[1])).not.toContain("Prepared: Event facts");
    expect(delivered).toHaveLength(2);
    expect(AgentInputMessage.decode(delivered[1]!)).toMatchObject({ status: "known", data: { startsTurn: false } });
    release[1]!.resolve();
    await firstTurn.promise;
    await entered[2]!.promise;
    expect(endings[0]).toMatchObject({ inputId: delivered[0]!.id, reason: "completed", settled: false });
    expect(AgentInputMessage.decode(delivered[2]!)).toMatchObject({ status: "known", data: { startsTurn: true } });
    const history = session.snapshot().records.all({ scope: "timeline" });
    const firstEnd = history.find(record => record.id === endings[0]!.position.nodeId)!;
    expect(firstEnd.sequence).toBeLessThan(delivered[2]!.sequence);
    expect(Execution.decode(firstEnd)).toMatchObject({ status: "known", data: { block: { kind: "text", text: "Response 2" } } });
    release[2]!.resolve();
    await settled.promise;
    expect(endings).toHaveLength(2);
    expect(endings[1]).toMatchObject({ inputId: delivered[2]!.id, reason: "completed", settled: true });
    expect(endings[1]!.position).toEqual(session.snapshot().position);
    expect(JSON.stringify(requests[2])).toContain("Prepared: Event facts");
    expect(await service.sessions.entries.invoke(ConversationEntry.id, initial, {}, null)).toEqual(result);
    expect(accepted).toHaveLength(3);
    expect(requests).toHaveLength(3);
  });

  it("resets unattended turn intent for queued follow-up drafts and isolates RunConversationCommand output", async () => {
    const c = counter(), entered = deferred<void>(), release = actionGate(), next = deferred<void>(), finish = actionGate();
    const requests: boolean[] = [];
    const { service } = open([c.plugin], () => ({
      format: () => "test", validate() {},
      prepare(input) {
        const first = requests.length === 0;
        requests.push(input.tools.some(tool => tool.name === "ask_user"));
        return { async *stream() {
          (first ? entered : next).resolve();
          await (first ? release : finish).promise;
          yield { type: "part.start", part: { id: "body", kind: "text" } } as const;
          yield { type: "part.delta", partId: "body", delta: first ? "First response" : "Later response" } as const;
          yield { type: "part.end", partId: "body" } as const;
          yield { type: "finish", reason: "stop", usage: null } as const;
        } };
      },
    }));
    await configureModel(service);
    const plugin = c.context();
    const interaction = plugin.sessions.registerInteraction({ kind: "workspace" });
    const settled = deferred<AgentTurnEndReason>();
    const sub = plugin.ipc.events.subscribe(AgentTurnEnded, {}, ({ data }) => {
      if (data.settled) settled.resolve(data.reason);
    });
    await sub.ready;
    const submissionId = nanoid(16);
    const command = service.sessions.headlessCommands.invokeTask(RunConversationCommand.id, {
      submissionId,
      selection: { agent: "general", model: "test/test", thinking: null },
      prompt: "First",
    });
    await entered.promise;
    const sessionSummary = plugin.sessions.list()[0]!;
    const session = plugin.session(sessionSummary.id);
    const agent = session.snapshot().resources.all()[0]!.ref;
    const later = { submissionId: nanoid(16), mode: "follow" as const, parts: [{ kind: "text" as const, text: "Later" }] };
    await expect(session.invoke(SubmitAgentInput, agent, { ...later, requireIdle: true })).rejects.toMatchObject({ code: "conflict" });
    // A refused attempt must not consume its submission identity or leave a follow-up in the queue.
    await session.invoke(SubmitAgentInput, agent, later);
    release.resolve();
    await next.promise;
    expect(await command).toMatchObject({ status: "completed", text: "First response" });
    expect(requests).toEqual([false, true]);
    finish.resolve();
    expect(await settled.promise).toBe("completed");
    await expect(service.sessions.headlessCommands.invokeTask(RunConversationCommand.id, {
      submissionId,
      selection: { agent: "general", model: "test/test", thinking: null },
      prompt: "Repeated",
    })).rejects.toMatchObject({ code: "conflict" });
    sub.close();
    interaction.close();
  });

  it("aborting RunConversationCommand cancels the Agent and waits for its cancelled boundary", async () => {
    const c = counter(), entered = deferred<void>(), aborted = deferred<void>(), release = actionGate();
    const ended = deferred<AgentTurnEndReason>();
    const { service } = open([c.plugin], () => ({
      format: () => "test", validate() {},
      prepare() { return { async *stream(signal) {
        signal.addEventListener("abort", () => aborted.resolve(), { once: true });
        entered.resolve();
        await release.promise;
        yield { type: "finish", reason: "stop", usage: null } as const;
      } }; },
    }));
    await configureModel(service);
    const plugin = c.context();
    const sub = plugin.ipc.events.subscribe(AgentTurnEnded, {}, ({ data }) => {
      if (data.settled) ended.resolve(data.reason);
    });
    await sub.ready;
    const abort = new AbortController();
    let settledCommand = false;
    const command = service.sessions.headlessCommands.invokeTask(RunConversationCommand.id, {
      selection: { agent: "general", model: "test/test", thinking: null },
      prompt: "Stop me",
    }, { signal: abort.signal }).finally(() => { settledCommand = true; });
    await entered.promise;
    abort.abort();
    await aborted.promise;
    // The command must wait for the Agent's cancelled turn boundary rather than unwinding early.
    await Promise.resolve();
    expect(settledCommand).toBe(false);
    release.resolve();
    await expect(command).rejects.toMatchObject({ name: "AbortError" });
    expect(await ended.promise).toBe("cancelled");
    sub.close();
  });

  it.each(["failed", "cancelled"] as const)("reports a settled %s turn without claiming normal completion", async reason => {
    const ended = deferred<z.infer<typeof AgentTurnEnded.schema>>();
    const entered = deferred<void>(), release = actionGate();
    const endings: z.infer<typeof AgentTurnEnded.schema>[] = [];
    let observer!: PluginContext;
    const plugin = definePlugin({ namespace: pluginNamespace("test.agent-ending"), setup(context) {
      observer = context;
      context.ipc.events.subscribe(AgentTurnEnded, {}, event => { endings.push(event.data); ended.resolve(event.data); });
      return {};
    } });
    const { service } = open([plugin], () => ({
      format: () => "test", validate() {},
      prepare() { return { async *stream() {
        entered.resolve();
        await release.promise;
        if (reason === "failed") throw new Error("Model request failed.");
        yield { type: "finish", reason: "stop", usage: null } as const;
      } }; },
    }));
    const target = await configureModel(service);
    const { sessionId } = await service.sessions.entries.invoke(ConversationEntry.id, {
      submissionId: nanoid(16), selection: { agent: "general", model: `${target.provider}/${target.model}`, thinking: null },
      parts: [{ kind: "text", text: "Work" }], folderId: null,
    }, {}, null) as { sessionId: string };
    await entered.promise;
    const session = observer.session(sessionId);
    const agent = session.snapshot().resources.all()[0]!.ref;
    if (reason === "cancelled") await session.invoke(CancelAgent, agent, {});
    release.resolve();
    expect(await ended.promise).toMatchObject({ settled: true, reason });
    expect(endings).toHaveLength(1);
  });

  it("current data is isolated by session and object and other plugin contracts cannot write into this scope", async () => {
    const c = counter(), { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId, 3), session = c.context().session(sessionId);
    session.commit(writer => { writer.set(State, 8); });
    expect(session.get(State)).toBe(8);
    expect(c.context().object(sessionId, Counter, id).get(State)).toBe(3);
    expect(c.context().session(service.sessions.tree.create("Other")).get(State)).toBeNull();
    const foreign = pluginNamespace("other.plugin").data("state", z.number());
    expect(() => session.commit(writer => { writer.set(foreign, 1); })).toThrow();
    expect(session.get(State)).toBe(8);
  });

  it("data-only commits notify views without appending records or calling record observers", async () => {
    const observed: SessionRecord[] = [], notifications: string[] = [];
    const c = counter({ observe: record => observed.push(record) });
    const { service, sessionId } = open([c.plugin], undefined, event => notifications.push(event.kind));
    await create(service, sessionId);
    await service.sessions.execute({ type: "watch", sessionId });
    const session = c.context().session(sessionId), before = session.snapshot().records.all({ scope: "session" });
    observed.length = notifications.length = 0;
    session.commit(writer => { writer.set(State, 8); });
    expect(session.get(State)).toBe(8);
    expect(session.snapshot().records.all({ scope: "session" })).toEqual(before);
    expect(observed).toEqual([]);
    expect(notifications).toContain("session.changed");
  });

  it("nested commit failures roll back data and records together without delivering uncommitted state to views or observers", async () => {
    const observed: SessionRecord[] = [], notifications: string[] = [];
    const c = counter({ observe: record => observed.push(record) });
    const { service, sessionId } = open([c.plugin], undefined, event => notifications.push(event.kind));
    const id = await create(service, sessionId, 3), session = c.context().session(sessionId), object = c.context().object(sessionId, Counter, id);
    const before = session.snapshot().records.all({ scope: "session" });
    session.commit(writer => { writer.set(State, 8); }); observed.length = notifications.length = 0;
    expect(() => session.commit(writer => {
      writer.set(State, 9);
      object.commit(inner => { inner.set(State, 10); inner.append(Changed, { value: 10 }); });
      throw new Error("Rollback.");
    })).toThrow("Rollback.");
    expect(session.get(State)).toBe(8); expect(object.get(State)).toBe(3);
    expect(session.snapshot().records.all({ scope: "session" })).toEqual(before);
    expect(observed).toEqual([]); expect(notifications).toEqual([]);
  });

  it("data reads follow actual shapes; compatible declarations keep reading while incompatible declarations reject without rewriting original values", async () => {
    const c = counter();
    const nextState = ns.data("state", z.number().int());
    const { service, sessionId } = open([c.plugin]);
    const session = c.context().session(sessionId);
    session.commit(writer => { writer.set(nextState, 12); });
    expect(session.get(nextState)).toBe(12);
    expect(session.get(State)).toBe(12);
    expect(() => session.get(ns.data("state", z.string()))).toThrow();
    expect(session.get(State)).toBe(12);
  });

  it("unsupported database versions reject opening without changing existing plugin data or records", async () => {
    const c = counter(), { root, service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId, 42);
    await service.close(); services.splice(services.indexOf(service), 1);
    const file = join(root, applicationStorage.databaseDirectory, applicationStorage.databaseFile);
    const db = new DatabaseSync(file);
    const version = Number(db.prepare("PRAGMA user_version").get()!.user_version);
    try { db.exec("PRAGMA user_version = 999"); } finally { db.close(); }
    expect(() => new ApplicationService(root)).toThrow(DatabaseVersionError);
    const unchanged = new DatabaseSync(file);
    try {
      expect(unchanged.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 999 });
      unchanged.exec("PRAGMA user_version = " + version);
    } finally { unchanged.close(); }
    const reopened = new ApplicationService(root, { plugins: [c.plugin] }); services.push(reopened);
    expect(c.context().object(sessionId, Counter, id).get(State)).toBe(42);
    expect(c.context().session(sessionId).snapshot().records.first(Changed, { scope: "timeline" })).toMatchObject({ data: { value: 42 } });
  });

  it("resources independent of Agent create with events and state in one transaction and envelopes associate real resource kinds", async () => {
    const observed: SessionRecord[] = [];
    let createdValue: number | null = null;
    const c = counter({ observe: record => observed.push(record), afterCreate: object => { createdValue = object.get(State); } });
    const { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId, 3);
    expect(createdValue).toBe(3);
    const snapshot = c.context().session(sessionId).snapshot();
    expect(snapshot.resources.get(Counter, id)?.status).toBe("known");
    expect(snapshot.records.first(Changed, { scope: "timeline" })).toMatchObject({ status: "known", data: { value: 3 }, record: { source: { plugin: "test.counter", resource: { id, kind: Counter.kind } } } });
    expect(observed.map(record => record.contract.id)).toEqual([Changed.id, "resource_created"]);
    expect(service.sessions.current(sessionId).workbench.objects.find(object => object.id === id)?.presentation.data).toEqual({ value: 3 });
    const session = c.context().session(sessionId);
    session.commit(writer => { writer.append(Changed, { value: 4 }); });
    expect(session.snapshot().records.last(Changed, { scope: "session" })).toMatchObject({
      record: { source: { plugin: ns.id, resource: null } }, data: { value: 4 },
    });
  });

  it("SDK tools use the same host catalog and validate typed arguments and output at the adapter boundary", async () => {
    const c = counter();
    const tool = defineTool({ id: "test.tools/counter_read", name: "counter_read", description: "Read the counter.", guidelines: [],
      argsSchema: z.strictObject({}).describe("No arguments.") });
    const implementation = defineImplementation({
      ...ns.data("read-result", z.codec(z.string(), z.number(), { decode: Number, encode: String }).describe("The current counter value.")),
      resource: Counter, tool, targetSchema: z.null().describe("The whole counter."), effect: "read", execution: "parallel",
    });
    let toolObject!: ObjectExecutor;
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({
      tools: [implementTool(implementation, { async call(_data, _target, _args, context) {
        toolObject = context.object;
        // SDK caller is a host-provided read-only identity snapshot separate from writable target-object facades.
        expect(context.caller).toEqual({ ref: { sessionId: context.object.ref.sessionId, id: "caller", kind: "test/agent" }, title: "Caller" });
        expect(Object.isFrozen(context.caller.ref)).toBe(true);
        context.publish(context.object.get(State)!);
        return { kind: "succeeded", data: context.object.get(State)! };
      }, toModel: value => String(value + 1) })],
    }))] });
    let tools!: ToolRegistry;
    const original = runtimeModules.loadPlugins;
    vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
      const modules = original(...args); tools = modules.tools; return modules;
    });
    const { service, sessionId } = open([plugin]);
    await create(service, sessionId, 4);
    const resource = foldWorkbench(service.sessions.tree.timeline(sessionId).map(flat)).objects[0]!;
    const adapted = tools.match(resource)[0]!;
    const invocation = adapted.prepare(resource, null, {}, { ref: { sessionId, id: "caller", kind: "test/agent" }, title: "Caller" });
    if (!("execute" in invocation)) throw new Error("Expected a tool invocation.");
    const progress: unknown[] = [];
    expect(await invocation.execute(new AbortController().signal, data => progress.push(data))).toEqual({ kind: "succeeded", data: "4" });
    expect(progress).toEqual(["4"]);
    expect(invocation.toModel!("4")).toBe("5");
    expect(() => toolObject.commit(writer => { writer.set(State, 5); })).toThrow();
    expect(() => toolObject.session.commit(writer => { writer.set(State, 5); })).toThrow();
    expect(() => toolObject.session.title.set("Late")).toThrow();
  });

  it("creation failures roll back object state and records and temporary object facades cannot outlive failed creation", async () => {
    let provisional!: ObjectExecutor;
    const observed: SessionRecord[] = [];
    const c = counter({ failCreate: true, onCreate: object => { provisional = object; }, observe: record => observed.push(record) });
    const { service, sessionId } = open([c.plugin]);
    await expect(create(service, sessionId)).rejects.toThrow("Creation failed.");
    expect(service.sessions.tree.nodes(sessionId).map(flat)).toEqual([]);
    expect(observed).toEqual([]);
    expect(() => provisional.get(State)).toThrow();
    expect(() => provisional.commit(writer => { writer.set(State, 9); })).toThrow();
  });

  it("asynchronous commits roll back and escaped writers expire after commit ends", async () => {
    const c = counter(), { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId), object = c.context().object(sessionId, Counter, id);
    const before = object.session.snapshot().records.all({ scope: "session" });
    let escaped!: ObjectWriter;
    expect(() => object.commit(((writer: ObjectWriter) => {
      escaped = writer; writer.set(State, 99); writer.append(Changed, { value: 99 }); return Promise.resolve();
    }) as unknown as Parameters<ObjectExecutor["commit"]>[0])).toThrow();
    expect(() => escaped.set(State, 123)).toThrow();
    expect(object.get(State)).toBe(1);
    expect(object.session.snapshot().records.all({ scope: "session" })).toEqual(before);
  });

  it("record writes accept declared instances only and reject same-ID forged schemas and undeclared records", async () => {
    const c = counter(), { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId), object = c.context().object(sessionId, Counter, id);
    const before = object.session.snapshot().records.all({ scope: "session" });
    expect(ResourceCreated.decodeAll(before)).toMatchObject([{ status: "known", data: { id, type: Counter.kind, title: "Counter" } }]);
    expect(() => object.commit(writer => { writer.append(ResourceRemoved, { id }); })).toThrow();
    const forged = defineRecord(Changed.id, { schema: z.object({ value: z.string() }) });
    expect(() => object.commit(writer => { writer.append(forged, { value: "invalid" }); })).toThrow();
    const undeclared = defineRecord(ns.name("undeclared"), { schema: z.number() });
    expect(() => object.commit(writer => { writer.append(undeclared, 1); })).toThrow();
    expect(object.session.snapshot().records.all({ scope: "session" })).toEqual(before);
  });

  it("the host validates session, resource ownership, and current path for object handles", async () => {
    const c = counter(); const { service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId);
    const object = c.context().object(sessionId, Counter, id);
    expect(() => c.context().object("wrong", Counter, id)).toThrow();
    expect(() => c.context().object(sessionId, Counter, "missing")).toThrow();
    expect(() => c.context().object(sessionId, { ...Counter, kind: "foreign.plugin/thing" }, id)).toThrow();
    await service.sessions.execute({ type: "object.remove", sessionId, objectId: id });
    expect(() => object.commit(writer => { writer.set(State, 5); })).toThrow();
  });

  it("event-only session plugins declare only their domains; observer appends queue and retain original batch snapshots", () => {
    const eventNs = pluginNamespace("test.events");
    const Input = defineRecord(eventNs.name("input"), { schema: z.string() });
    const Follow = defineRecord(eventNs.name("follow"), { schema: z.string() });
    let context!: PluginContext;
    const seen: [string, number][] = [];
    const positions: number[] = [];
    const plugin = definePlugin({ namespace: eventNs, modules: [defineModule(plugin => {
      context = plugin;
      return { records: [Input, Follow], observers: [
        { id: "append", committed(event) {
          if (event.records.some(record => Input.decode(record))) event.session.commit(writer => { writer.append(Follow, "second"); });
        } },
        { id: "read", committed(event) {
          seen.push([event.records[0]!.contract.id, event.snapshot.records.all({ scope: "session" }).length]);
        }, cursorChanged(event) {
          positions.push(event.snapshot.records.all({ scope: "timeline" }).length);
        } },
      ] };
    })] });
    const { service, sessionId } = open([plugin]);
    context.session(sessionId).commit(writer => { writer.append(Input, "first"); });
    expect(seen).toEqual([[Input.id, 1], [Follow.id, 2]]);
    expect(positions).toEqual([1, 2]);
    expect(service.sessions.tree.nodes(sessionId).map(flat)).toHaveLength(2);
  });

  // Appends and explicit cursor selection notify the final timeline; current-data writes and read-only queries do not.
  it("cursor observation is independent of record commits; batch and nested commits notify only final positions and rollbacks never notify", async () => {
    const eventNs = pluginNamespace("test.cursor");
    const Entry = defineRecord(eventNs.name("entry"), { schema: z.string() });
    const Current = eventNs.data("current", z.number());
    let context!: PluginContext;
    const commits: string[][] = [], paths: string[][] = [], published: string[] = [];
    const plugin = definePlugin({ namespace: eventNs, modules: [defineModule(plugin => {
      context = plugin;
      return { records: [Entry], observers: [{
        id: "cursor",
        committed(event) { commits.push(event.records.map(record => record.id)); },
        cursorChanged(event) {
          expect(event).not.toHaveProperty("records");
          const path = event.snapshot.records.all({ scope: "timeline" }).map(record => record.id);
          paths.push(path);
        },
      }] };
    })] });
    let current!: ApplicationService;
    const { service, sessionId } = open([plugin], undefined, event => {
      if (event.kind === "session.changed") published.push(current.sessions.tree.cursor(event.sessionId) ?? "empty");
    });
    current = service;
    await service.sessions.execute({ type: "watch", sessionId });
    const session = context.session(sessionId);
    const ids: string[] = [];
    session.commit(writer => {
      ids.push(writer.append(Entry, "first"));
      session.commit(nested => { ids.push(nested.append(Entry, "second")); });
      ids.push(writer.append(Entry, "third"));
    });
    expect(commits).toEqual([ids]);
    expect(paths).toEqual([ids]);
    expect(published).toEqual([ids[2]]);
    const first = ids[0]!;
    service.sessions.current(sessionId);
    session.commit(writer => { writer.set(Current, 1); });
    expect(paths).toHaveLength(1);
    expect(commits).toHaveLength(1);
    expect(() => session.commit(writer => {
      writer.append(Entry, "rolled back");
      throw new Error("Rollback");
    })).toThrow("Rollback");
    expect(paths).toHaveLength(1);
    expect(commits).toHaveLength(1);
    await service.sessions.execute({ type: "select", sessionId, nodeId: first });
    expect(paths).toEqual([ids, [first]]);
    expect(commits).toHaveLength(1);
    expect(published.at(-1)).toBe(first);
    await service.sessions.execute({ type: "select", sessionId, nodeId: first });
    expect(paths).toHaveLength(2);
    let branch!: string;
    session.commit(writer => { branch = writer.append(Entry, "branch"); });
    expect(paths.at(-1)).toEqual([first, branch]);
    await service.sessions.execute({ type: "select", sessionId, nodeId: null });
    expect(paths.at(-1)).toEqual([]);
    expect(commits).toEqual([ids, [branch]]);
  });

  it("titles and events written within commits take effect in one transaction; later exceptions roll back and observers see only consistent state", () => {
    const seen: [string, number][] = [];
    const c = counter({ observe: (record, plugin) => {
      const changed = Changed.decode(record);
      if (changed?.status === "known") seen.push([plugin.session(record.sessionId).title.get(), changed.data.value]);
    } });
    const { service, sessionId } = open([c.plugin]);
    const session = c.context().session(sessionId);
    expect(() => session.commit(writer => {
      session.title.set("Rolled back");
      writer.append(Changed, { value: 1 });
      throw new Error("Reject this commit.");
    })).toThrow("Reject this commit.");
    expect(session.title.get()).toBe("Counter");
    expect(session.snapshot().records.last(Changed, { scope: "session" })).toBeNull();
    expect(seen).toEqual([]);
    session.commit(writer => {
      session.title.set("Applied");
      writer.append(Changed, { value: 2 });
    });
    expect(session.title.get()).toBe("Applied");
    expect(session.snapshot().records.last(Changed, { scope: "session" })).toMatchObject({ data: { value: 2 } });
    expect(seen).toEqual([["Applied", 2]]);
    const other = service.sessions.tree.create("Other");
    expect(() => session.commit(() => {
      c.context().session(other).title.set("Foreign");
    })).toThrow();
    expect(c.context().session(other).title.get()).toBe("Other");
  });

  it("public run lets callers persist tool inputs before execution and fill results without moving the record", async () => {
    const c = counter();
    const Execution = defineRecord(ns.name("execution"), { schema: modelRunRecordSchema });
    const ToolOperation = defineOperationRecord(ns.name("tool-operation"), { input: modelToolCallBlockSchema, output: toolOutcomeSchema });
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({ records: [Execution, ToolOperation] }))] });
    const inputs: ModelInput[] = [];
    const { service, sessionId } = open([plugin], () => ({ validate() {}, format: () => "test-adapter", prepare(input) {
      inputs.push(structuredClone(input));
      return { async *stream() {
        yield { type: "part.start", part: { id: "c", kind: "toolcall", inputKind: "structured", callId: "c", name: "resource_list" } };
        yield { type: "part.end", partId: "c", input: { kind: "structured", value: {} } };
        yield { type: "finish", reason: "tool-calls", usage: null };
      } };
    } }));
    const target = await configureModel(service);
    const id = await create(service, sessionId);
    const object = c.context().object(sessionId, Counter, id);
    const before = object.session.snapshot();
    let operationId!: string;
    let pending: SessionRecord | undefined;
    const result = await c.context().execution.run({ access: object.ref, interactive: true, requestParentId: before.position.nodeId,
      userAgent: "PluginAgent/1.0",
      target, system: { blocks: [] }, messages: [{ kind: "input", parts: [{ kind: "text", text: "First projection" }] }], signal: new AbortController().signal,
      observer: { event(event) {
        if (event.type === "progress") return;
        object.commit(writer => {
          if (event.type === "tool.begin") operationId = writer.begin(ToolOperation, event.block);
          else if (event.type === "tool.complete") writer.complete(ToolOperation, operationId, event.block.outcome!);
          else writer.append(Execution, modelRunRecordSchema.parse(event));
        });
        if (event.type === "tool.begin") pending = object.session.snapshot().records.last(ToolOperation, { scope: "timeline" })!.record;
      } },
    });
    expect(result).toMatchObject({ reason: "completed", tools: [{ kind: "succeeded" }], source: { adapter: "test-adapter" } });
    expect(pending).toMatchObject({ id: operationId, pending: true, data: { output: null } });
    const saved = object.session.snapshot();
    expect(saved.position.nodeId).toBe(operationId);
    expect(saved.records.query(ToolOperation, { scope: "timeline" })).toMatchObject([{
      status: "known", record: { id: operationId, pending: false }, data: { input: { callId: "c", input: { kind: "structured", value: {} } }, output: { kind: "succeeded" } },
    }]);
    const count = service.sessions.tree.nodes(sessionId).map(flat).length;
    await c.context().execution.run({ access: object.ref, interactive: true, requestParentId: object.session.snapshot().position.nodeId,
      userAgent: "PluginAgent/1.0", conversationId: "agent-conv",
      target, system: { blocks: [] }, messages: [{ kind: "input", parts: [{ kind: "text", text: "Second projection" }] }], signal: new AbortController().signal,
      observer: { event() {} },
    });
    expect(inputs.map(input => input.messages)).toEqual([[{ kind: "input", parts: [{ kind: "text", text: "First projection" }] }], [{ kind: "input", parts: [{ kind: "text", text: "Second projection" }] }]]);
    // run obtains session identity from validated objects; the host must preserve plugin UA, session IDs, and optional conversationId across rounds.
    expect(inputs.map(({ userAgent, sessionId, conversationId }) => ({ userAgent, sessionId, conversationId }))).toEqual([
      { userAgent: "PluginAgent/1.0", sessionId, conversationId: undefined },
      { userAgent: "PluginAgent/1.0", sessionId, conversationId: "agent-conv" },
    ]);
    expect(service.sessions.tree.nodes(sessionId).map(flat)).toHaveLength(count);
  });

  it("public stream fixes explicit input without saving history or implicitly adding host tools", async () => {
    const c = counter(), inputs: ModelInput[] = [];
    const { service, sessionId } = open([c.plugin], () => ({ validate() {}, format: () => "test-adapter", prepare(input) {
      inputs.push(input);
      return { async *stream() { yield { type: "finish" as const, reason: "stop", usage: null }; } };
    } }));
    const target = await configureModel(service), count = service.sessions.tree.nodes(sessionId).length;
    const streamRequest = {
      userAgent: "PluginStream/1.0", sessionId, conversationId: "stream-conv",
      target, system: { blocks: [] }, messages: [{ kind: "input" as const, parts: [{ kind: "text" as const, text: "Generate a title" }] }], signal: new AbortController().signal,
    };
    const stream = [];
    const iterable = c.context().languageModels.stream(streamRequest);
    const first = iterable[Symbol.asyncIterator]().next();
    streamRequest.messages[0]!.parts[0]!.text = "Changed after the request began";
    streamRequest.userAgent = "Changed/2.0";
    streamRequest.sessionId = "changed-session";
    streamRequest.conversationId = "changed-conv";
    const head = await first;
    if (!head.done) stream.push(head.value);
    for await (const event of iterable) stream.push(event);
    expect(inputs[0]!.tools).toEqual([]);
    expect(inputs[0]).toMatchObject({ userAgent: "PluginStream/1.0", sessionId, conversationId: "stream-conv" });
    expect(inputs[0]!.messages).toEqual([{ kind: "input", parts: [{ kind: "text" as const, text: "Generate a title" }] }]);
    expect(stream.at(-1)).toMatchObject({ type: "finish", source: { adapter: "test-adapter" } });
    expect(service.sessions.tree.nodes(sessionId).map(flat)).toHaveLength(count);
    expect(service.sessions.running).toBe(false);
  });

  it.each(["cancel", "close"] as const)("active SDK requests follow finalization rules and partial content can commit to timelines after %s", async mode => {
    const c = counter();
    const Execution = defineRecord(ns.name("execution"), { schema: modelRunRecordSchema });
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({ records: [Execution] }))] });
    const { service, sessionId } = open([plugin], () => ({ validate() {}, format: () => "test", prepare() {
      return { async *stream(signal) {
        yield { type: "part.start", part: { id: "t", kind: "text" } };
        yield { type: "part.delta", partId: "t", delta: "Partial" };
        await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener("abort", () => resolve(), { once: true }); });
        signal.throwIfAborted();
      } };
    } }));
    const target = await configureModel(service);
    const id = await create(service, sessionId);
    const ref = { sessionId, id, kind: Counter.kind };
    const object = c.context().object(sessionId, Counter, id);
    const controller = new AbortController();
    const events: ModelRunEvent[] = [];
    let ready!: () => void;
    const started = new Promise<void>(resolve => { ready = resolve; });
    const request = { access: ref, interactive: true, requestParentId: c.context().session(sessionId).snapshot().position.nodeId,
      target, system: { blocks: [] }, messages: [], signal: controller.signal,
      observer: { event(event: ModelRunEvent): undefined {
        events.push(event);
        if (event.type === "progress" && event.blocks.some(block => block.kind === "text" && block.text === "Partial")) ready();
        if (event.type !== "progress") object.commit(writer => { writer.append(Execution, modelRunRecordSchema.parse(event)); });
      } },
    };
    const done = object.withBusy(() => c.context().execution.run(request), { signal: controller.signal });
    try {
      await started;
      expect(service.sessions.running).toBe(true);
      expect(service.sessions.current(sessionId).progress.busyObjectIds).toContain(id);
    } finally {
      if (mode === "cancel") controller.abort();
      else {
        await service.close();
        services.splice(services.indexOf(service), 1);
      }
    }
    expect(await done).toMatchObject({ reason: "cancelled" });
    const saved = events.filter(event => event.type !== "progress");
    expect(saved).toMatchObject([{
      type: "block", block: { kind: "text", text: "Partial", complete: false, completion: { termination: { reason: "cancelled" } } },
    }]);
    if (mode === "cancel") expect(service.sessions.running).toBe(false);
    else expect(() => object.session.snapshot()).toThrow();
  });
});
// Published operations retain their submission position while their result completes independently of the current branch.
describe("Pending operation records", () => {
  it("delivers publication and completion from an observer in order while coalescing the UI update", async () => {
    const c = counter(), phases: string[] = [], updates: SessionChanged[] = [];
    let publishedSnapshot!: ReturnType<ObjectReader["session"]["snapshot"]>, completedSnapshot!: ReturnType<ObjectReader["session"]["snapshot"]>;
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({
      records: [Operation], observers: [{ id: ns.name("immediate-completion"),
        committed({ records, snapshot, session }) {
          const pending = records.find(record => record.contract.id === Operation.id);
          if (!pending) return;
          phases.push("published"); publishedSnapshot = snapshot;
          session.commit(writer => { writer.complete(Operation, pending.id, { report: "Immediate result" }); });
        },
        completed({ snapshot }) {
          phases.push("completed"); completedSnapshot = snapshot;
        },
      }],
    }))] });
    const { service, sessionId } = open([plugin], undefined, event => updates.push(event));
    await service.sessions.execute({ type: "watch", sessionId });
    c.context().session(sessionId).commit(writer => { writer.begin(Operation, { task: "Immediate" }); });
    expect(phases).toEqual(["published", "completed"]);
    expect(publishedSnapshot.records.first(Operation, { scope: "timeline" })).toMatchObject({ record: { pending: true }, data: { output: null } });
    expect(completedSnapshot.records.first(Operation, { scope: "timeline" })).toMatchObject({ record: { pending: false } });
    const changes = updates.filter((event): event is Extract<SessionChanged, { kind: "session.changed" }> => event.kind === "session.changed");
    expect(changes).toHaveLength(1);
    expect(applySessionNodes([], changes[0]!.nodes, changes[0]!.completed)).toMatchObject([
      { pending: false, data: { input: { task: "Immediate" }, output: { report: "Immediate result" } } },
    ]);
  });

  it("completes a shared ancestor once, preserves captured snapshots, and delivers replacements without advancing history", async () => {
    const c = counter(), published: SessionRecord[] = [], completed: SessionRecord[] = [], updates: SessionChanged[] = [];
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({
      records: [Operation],
      observers: [{ id: ns.name("operations"),
        committed({ records }) { published.push(...records.filter(record => record.contract.id === Operation.id)); },
        completed({ records }) { completed.push(...records); },
      }],
    }))] });
    const { service, sessionId, root } = open([plugin], undefined, update => updates.push(update));
    const session = c.context().session(sessionId);
    await service.sessions.execute({ type: "watch", sessionId });
    let first!: string, second!: string;
    session.commit(writer => {
      first = writer.begin(Operation, { task: "First task" }, { group: "batch" });
      second = writer.begin(Operation, { task: "Second task" });
    });
    const captured = session.snapshot();
    session.commit(writer => { writer.append(Changed, { value: 1 }); });
    const oldBranch = session.snapshot().position.nodeId;
    await service.sessions.execute({ type: "select", sessionId, nodeId: second });
    session.commit(writer => { writer.append(Changed, { value: 2 }); });
    const current = service.sessions.current(sessionId), count = current.nodes.length;
    const currentBodies = service.sessions.tree.nodes(sessionId);
    updates.length = 0;
    session.commit(writer => {
      writer.complete(Operation, second, { report: "Second report" });
      writer.complete(Operation, first, { report: "First report" });
    });

    expect(session.snapshot().position.nodeId).toBe(current.cursor);
    expect(service.sessions.tree.nodes(sessionId)).toHaveLength(count);
    expect(published.map(record => record.id)).toEqual([first, second]);
    expect(completed.map(record => [record.id, record.sequence])).toEqual([[second, 2], [first, 1]]);
    // The first read can happen after completion; it still observes the originally captured pending state.
    expect(captured.records.query(Operation, { scope: "timeline" })).toMatchObject([
      { record: { id: first, pending: true, group: "batch" }, data: { input: { task: "First task" }, output: null } },
      { record: { id: second, pending: true }, data: { input: { task: "Second task" }, output: null } },
    ]);
    expect(session.snapshot().records.query(Operation, { scope: "timeline" })).toMatchObject([
      { record: { id: first, pending: false }, data: { input: { task: "First task" }, output: { report: "First report" } } },
      { record: { id: second, pending: false }, data: { input: { task: "Second task" }, output: { report: "Second report" } } },
    ]);
    const update = updates.find((event): event is Extract<SessionChanged, { kind: "session.changed" }> => event.kind === "session.changed")!;
    expect(update.nodes).toEqual([]);
    const rendered = applySessionNodes(currentBodies, update.nodes, update.completed);
    expect(rendered.map(node => node.id)).toEqual(current.nodes.map(node => node.id));
    expect(rendered.find(node => node.id === first)).toMatchObject({ pending: false, group: "batch", data: { output: { report: "First report" } } });
    expect(current.nodes.find(node => node.id === first)?.pending).toBe(true);
    await service.sessions.execute({ type: "select", sessionId, nodeId: oldBranch });
    expect(session.snapshot().records.first(Operation, { scope: "timeline" })).toMatchObject({ data: { output: { report: "First report" } } });
    await service.sessions.execute({ type: "select", sessionId, nodeId: null });
    expect(session.snapshot().records.query(Operation, { scope: "timeline" })).toEqual([]);
    await service.close(); services.splice(services.indexOf(service), 1);
    const reopened = new ApplicationService(root, { plugins: [plugin] }); services.push(reopened);
    expect(c.context().session(sessionId).snapshot().records.first(Operation, { scope: "session", group: "batch" }))
      .toMatchObject({ record: { id: first, pending: false, group: "batch" }, data: { output: { report: "First report" } } });
  });

  it("keeps input and final results immutable and checks record contract and emitting resource", async () => {
    const c = counter();
    const Other = defineOperationRecord(ns.name("other-operation"), { input: Operation.inputSchema, output: Operation.outputSchema });
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({ records: [Operation, Other] }))] });
    const { service, sessionId } = open([plugin]);
    const session = c.context().session(sessionId);
    const first = await session.create(CreateCounter, 0), second = await session.create(CreateCounter, 1);
    const object = c.context().object(sessionId, Counter, first.id), other = c.context().object(sessionId, Counter, second.id);
    let id!: string, alreadyFinal!: string;
    object.commit(writer => {
      id = writer.begin(Operation, { task: "Original" });
      alreadyFinal = writer.append(Operation, { input: { task: "Already done" }, output: { report: "Existing" } });
    });
    const original = service.sessions.tree.node(sessionId, id);
    expect(() => other.commit(writer => { writer.complete(Operation, id, { report: "Wrong writer" }); })).toThrow("another writer");
    expect(() => object.commit(writer => { writer.complete(Other, id, { report: "Wrong contract" }); })).toThrow("another writer");
    expect(() => object.commit(writer => { writer.complete(Operation, alreadyFinal, { report: "Replacement" }); })).toThrow("not pending");
    // A plugin can finish its resource's operation during cleanup even after that resource has left the current path.
    session.remove(first);
    session.commit(writer => { writer.complete(Operation, id, { report: "Stopped" }); });
    expect(service.sessions.tree.node(sessionId, id)).toEqual({ ...original, pending: false,
      data: { input: { task: "Original" }, output: { report: "Stopped" } } });
    expect(() => session.commit(writer => { writer.complete(Operation, id, { report: "Replacement" }); })).toThrow("not pending");
  });

  it("rolls back pending completions and their notifications, including caught nested commit failures", async () => {
    const c = counter(), completed: SessionRecord[] = [], updates: SessionChanged[] = [];
    const plugin = definePlugin({ ...c.plugin, modules: [...c.plugin.modules, defineModule(() => ({
      records: [Operation], observers: [{ id: ns.name("completion"), completed({ records }) { completed.push(...records); } }],
    }))] });
    const { service, sessionId } = open([plugin], undefined, event => updates.push(event));
    const session = c.context().session(sessionId);
    await service.sessions.execute({ type: "watch", sessionId });
    let id!: string;
    session.commit(writer => { id = writer.begin(Operation, { task: "Keep pending on failure" }); });
    expect(() => session.commit(writer => {
      writer.complete(Operation, id, { report: "Rolled back" });
      throw new Error("Abort commit");
    })).toThrow("Abort commit");
    session.commit(writer => {
      try {
        session.commit(nested => {
          nested.complete(Operation, id, { report: "Nested rollback" });
          throw new Error("Abort nested commit");
        });
      } catch { /* The outer transaction still commits an unrelated record. */ }
      writer.append(Changed, { value: 3 });
    });
    expect(service.sessions.tree.node(sessionId, id)).toMatchObject({ pending: true, data: { output: null } });
    expect(completed).toEqual([]);
    expect(updates.filter(event => event.kind === "session.changed" && event.completed?.length)).toEqual([]);
    session.commit(writer => { writer.complete(Operation, id, { report: "Committed" }); });
    expect(completed).toMatchObject([{ id, pending: false, data: { output: { report: "Committed" } } }]);
  });
});


// Sleep and archive share one unavailability boundary; only explicit opens wake a sleeping session.
describe("Session sleep", () => {
  it("leaves idle sessions unmounted at startup, keeps keep-awake sessions running, and wakes on open", async () => {
    const lifetimes: AbortSignal[] = [];
    const c = counter({ attach: signal => lifetimes.push(signal) });
    const { root, service, sessionId } = open([c.plugin]);
    const id = await create(service, sessionId, 3);
    const awake = service.sessions.tree.create("Background work");
    await create(service, awake, 7);
    service.sessions.tree.setKeepAwake(awake, true);
    for (const session of [sessionId, awake]) service.sessions.tree.open(session, "2000-01-01T00:00:00.000Z");
    await service.close();
    services.splice(services.indexOf(service), 1);

    const restarted = new ApplicationService(root, { plugins: [c.plugin] });
    services.push(restarted);
    const context = c.context();
    expect(lifetimes).toHaveLength(3); // Only the keep-awake resource reattached.
    expect(context.sessions.list({ lifecycles: ["active"] }).map(item => item.id)).toEqual([awake]);
    await restarted.sessions.execute({ type: "watch", sessionId: awake });
    expect(restarted.sessions.tree.catalogEntry(awake).lastOpenedAt).toBe("2000-01-01T00:00:00.000Z");
    expect(context.sessions.list({ lifecycles: ["sleeping"] }).map(item => item.id)).toEqual([sessionId]);
    expect(() => context.session(sessionId)).toThrow();
    expect(() => context.object(sessionId, Counter, id).get(State)).toThrow();

    // A pin can resolve its saved target, but passive observation must never reactivate the resource.
    expect(await restarted.sessions.execute({ type: "resources.read", sessionId })).toEqual({
      kind: "resources", objects: [{ id, kind: Counter.kind, title: "Counter" }],
    });
    await expect(restarted.sessions.execute({ type: "watch", sessionId })).rejects.toMatchObject({ code: "not_found" });
    expect(restarted.sessions.tree.catalogEntry(sessionId)).toMatchObject({ lifecycle: "sleeping", lastOpenedAt: "2000-01-01T00:00:00.000Z" });
    expect(lifetimes).toHaveLength(3);
    await restarted.sessions.execute({ type: "open", sessionId });
    expect(lifetimes).toHaveLength(4);
    expect(context.object(sessionId, Counter, id).get(State)).toBe(3);
    expect(context.sessions.list({ lifecycles: ["sleeping"] })).toEqual([]);

    await restarted.sessions.execute({ type: "archive", sessionId });
    expect(lifetimes[3]!.aborted).toBe(true);
    expect(context.sessions.list({ lifecycles: ["archived"] }).map(item => item.id)).toEqual([sessionId]);
    await expect(restarted.sessions.execute({ type: "resources.read", sessionId })).rejects.toMatchObject({ code: "not_found" });
    await expect(restarted.sessions.execute({ type: "open", sessionId })).rejects.toMatchObject({ code: "not_found" });
  });
});
