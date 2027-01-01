import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineCreation, pluginNamespace, thinkingLevels, type ChannelValue, type Json, type ModelRunObserver, type ResourceRef } from "@asterism-app/sdk/contracts";
import { definePlugin, defineTopLevelTool, implementCreation, implementResource, type PluginContext, type PluginDefinition } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { agentServices, defineAgentContextTransform, type AgentToolContext } from "@asterism-app/builtin-api/runtime";
import { BuiltinApplicationService, configureBuiltin } from "../../../../packages/builtin/src/testing.ts";
import { pruningPrompt, summaryPrompt } from "../../../../packages/builtin/src/agent/maintenance-prompts.ts";
import { CreateSubagentPool, Delegation, PoolChannel, snapshotSchema, type TaskSnapshot } from "../../../../packages/builtin/src/subagents/contract.ts";
import { CreateNote } from "../../../../packages/builtin/src/notes/contract.ts";
import { applicationTempRoot } from "../storage/temporary.ts";
import type { ModelEvent, ModelInput } from "../model/contract.ts";

const namespace = pluginNamespace("test.pool-caller");
const Actor = namespace.resource("actor", z.object({}));
const ActorView = namespace.data("view", z.object({}));
const CreateActor = defineCreation(Actor, { id: namespace.name("create"), schema: z.object({}) });
const roots: string[] = [], apps: BuiltinApplicationService[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(accept => { resolve = accept; });
  return { promise, resolve };
}
async function until(latch: ReturnType<typeof gate>, signal: AbortSignal) {
  let abort!: () => void;
  const aborted = new Promise<void>(resolve => {
    abort = resolve;
    if (signal.aborted) resolve(); else signal.addEventListener("abort", abort, { once: true });
  });
  try { await Promise.race([latch.promise, aborted]); signal.throwIfAborted(); }
  finally { signal.removeEventListener("abort", abort); }
}
function* report(text: string): Generator<ModelEvent> {
  yield { type: "part.start", part: { id: "text", kind: "text" } };
  yield { type: "part.delta", partId: "text", delta: text };
  yield { type: "part.end", partId: "text" };
  yield { type: "finish", reason: "stop", usage: { input: 5, output: 2, total: 7, reasoning: null, cacheRead: 0, cacheWrite: null } };
}
function* call(resource: string, tool: string, target: Json = null, args: Json = {}): Generator<ModelEvent> {
  yield { type: "part.start", part: { id: "call", kind: "toolcall", inputKind: "structured", callId: "call", name: "resource_call" } };
  yield { type: "part.end", partId: "call", input: { kind: "structured", value: { resource_id: resource, tool, target, args } } };
  yield { type: "finish", reason: "tool-calls", usage: null };
}
function inputText(input: ModelInput) {
  return input.messages.flatMap(message => message.kind === "input" || message.kind === "context"
    ? message.parts.flatMap(part => part.kind === "text" ? [part.text] : []) : []);
}
async function fixture(child: (input: ModelInput, signal: AbortSignal) => AsyncIterable<ModelEvent>, plugins: PluginDefinition[] = [],
  observer: ModelRunObserver = { event() {} }) {
  const root = mkdtempSync(join(tmpdir(), "asterism-pool-")); roots.push(root);
  const systemTemp = join(root, "temp");
  mkdirSync(systemTemp);
  for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, systemTemp);
  const auditRoot = join(applicationTempRoot(root), builtin.id, "subagent-audits");
  const auditPath = (runId: string) => join(auditRoot, runId, "audit.jsonl");
  let context!: PluginContext;
  const caller = definePlugin({ namespace, setup(plugin) {
    context = plugin;
    return { resources: [implementResource(Actor, ActorView, {
      links: { receive: true }, creation: implementCreation(CreateActor, { create: () => ({ title: "Caller", data: {} }) }),
      project: () => ({}), inspect: async () => ({}),
    })] };
  } });
  const options = { plugins: [caller, ...plugins], adapterFactory: () => ({
    format: () => "pool-test", validate() {},
    prepare(input: ModelInput) {
      if (input.system.blocks.some(block => block.id === "test.parent")) {
        const command = JSON.parse(inputText(input)[0]!) as { resource_id: string; tool: string; target: Json; args: Json };
        return { async *stream() { yield* call(command.resource_id, command.tool, command.target, command.args); } };
      }
      return { stream: (signal: AbortSignal) => child(input, signal) };
    },
  }) };
  let app = new BuiltinApplicationService(root, options); apps.push(app);
  await app.configuration.execute({ type: "languageModelProvider.save", id: null, value: {
    id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, transport: "http", compaction: "summary", compatibility: [], apiKey: "",
  } });
  await app.configuration.execute({ type: "languageModel.save", id: null, value: {
    providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
    capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] },
    generation: { temperature: null, topP: null, maxOutputTokens: null },
  } });
  await configureBuiltin(app, { type: "role.save", id: "default", value: { id: "default", model: "test/test" } });
  const sessionId = app.sessions.tree.create("Pool");
  const actor = await context.session(sessionId).create(CreateActor, {});
  const createPool = async () => {
    const pool = await context.session(sessionId).create(CreateSubagentPool, {});
    context.session(sessionId).link(actor, pool);
    return pool;
  };
  const invoke = async (pool: ResourceRef, tool: string, target: Json = null, args: Json = {}, signal = new AbortController().signal, caller: ResourceRef = actor, agent = "general") => {
    const result = await context.execution.run({
      access: caller, agent, interactive: true, target: { provider: "test", model: "test" }, signal, requestParentId: null,
      system: { blocks: [{ id: "test.parent", text: "Private parent context" }] },
      messages: [{ kind: "input", parts: [{ kind: "text", text: JSON.stringify({ resource_id: pool.id, tool: tool === "list" ? tool : `subagent_${tool}`, target, args }) }] }],
      observer,
    });
    return result.tools[0]!;
  };
  const delegate = async (pool: ResourceRef, task: string, extra: Record<string, Json> = {}) => {
    const result = await invoke(pool, "delegate", null, { role: "explorer", task, ...extra });
    expect(result.kind).toBe("succeeded");
    return snapshotSchema.parse(result.data);
  };
  return { systemTemp, auditPath, get app() { return app; }, get context() { return context; }, sessionId, actor, createPool, invoke, delegate,
    async check(pool: ResourceRef, id: string): Promise<TaskSnapshot> { return snapshotSchema.parse((await invoke(pool, "check", { id })).data); },
    async restart() {
      await app.close(); apps.splice(apps.indexOf(app), 1);
      app = new BuiltinApplicationService(root, options); apps.push(app);
    },
  };
}

describe("Shared Subagent Pool", () => {
  it("checks the caller's delegation allowlist before creating a task and honors role and policy changes", async () => {
    const f = await fixture(async function* () { yield* report("Done"); });
    const pool = await f.createPool();
    const submit = (role: string, agent = "general") => f.invoke(pool, "delegate", null, { role, task: "Task" }, undefined, f.actor, agent);
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", delegates: ["explorer"] } });
    await configureBuiltin(f.app, { type: "agent.save", id: "researcher", value: { id: "researcher", delegates: null } });
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", delegates: [] } });
    expect(await submit("advisor")).toMatchObject({ kind: "rejected", error: {
      code: "access_denied", message: 'Agent role "general" cannot delegate tasks to Agent role "advisor".',
    } });
    expect(await submit("general")).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    // The target's empty allowlist governs its own outgoing delegation, not whether it can receive a task.
    expect(await submit("explorer")).toMatchObject({ kind: "succeeded", data: { input: { id: "sub-1", role: "explorer" } } });
    expect(await submit("advisor", "researcher")).toMatchObject({ kind: "succeeded", data: { input: { id: "sub-2" } } });
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", delegates: [] } });
    expect(await submit("explorer")).toMatchObject({ kind: "rejected", error: { code: "access_denied" } });
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", delegates: null } });
    expect(await submit("advisor")).toMatchObject({ kind: "succeeded", data: { input: { id: "sub-3" } } });
    await configureBuiltin(f.app, { type: "agent.save", id: "reviewer", value: { id: "reviewer", enabled: false } });
    expect(await submit("reviewer")).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    expect(await submit("missing")).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    expect(await submit("explorer", "missing")).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    await configureBuiltin(f.app, { type: "agent.save", id: "general", value: { id: "general", availableToAgents: true } });
    expect(await submit("general")).toMatchObject({ kind: "succeeded", data: { input: { id: "sub-4", role: "general" } } });
    await f.invoke(pool, "wait", { ids: ["sub-1", "sub-2", "sub-3", "sub-4"] });
  });

  it("keeps an accepted task and its report after closing the role to new model selections", async () => {
    let noteId = "", requests = 0;
    const f = await fixture(async function* () {
      if (requests++ === 0) {
        await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", availableToAgents: false } });
        yield* call(noteId, "read");
      } else yield* report("Still working after visibility changed");
    });
    const pool = await f.createPool();
    const note = await f.context.session(f.sessionId).create(CreateNote, { title: "Material", content: "Task input" });
    noteId = note.id;
    f.context.session(f.sessionId).link(pool, note);
    const task = await f.delegate(pool, "Read the note and report");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    const completed = await f.check(pool, task.input.id);
    expect(completed).toMatchObject({ input: { role: "explorer" }, status: { outcome: "succeeded" },
      output: { result: "Still working after visibility changed" } });
    expect(requests).toBe(2);
    expect(await f.invoke(pool, "delegate", null, { role: "explorer", task: "New assignment" }))
      .toMatchObject({ kind: "rejected", error: { code: "not_found" } });
    await f.restart();
    expect(await f.check(pool, task.input.id)).toMatchObject({ input: { role: "explorer" }, status: { outcome: "succeeded" },
      output: { result: "Still working after visibility changed" } });
  });

  it("uses the subagent's role for nested delegation and applies allowlist edits on its next request", async () => {
    let innerId = "";
    const outcomes: { error: boolean; text: string }[] = [];
    const f = await fixture(async function* (input) {
      if (inputText(input).includes("Nested")) { yield* report("Nested report"); return; }
      const results = input.messages.filter(message => message.kind === "result");
      if (!results.length) {
        await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", delegates: null } });
        yield* call(innerId, "subagent_delegate", null, { role: "reviewer", task: "Nested" });
      } else if (results.length === 1) yield* call(innerId, "subagent_delegate", null, { role: "reviewer", task: "Nested" });
      else {
        for (const result of results) outcomes.push({ error: result.error,
          text: result.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("") });
        yield* report("Outer report");
      }
    });
    const outer = await f.createPool(), inner = await f.createPool(); innerId = inner.id;
    f.context.session(f.sessionId).link(outer, inner);
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", delegates: ["researcher"] } });
    const task = await f.delegate(outer, "Outer");
    await f.invoke(outer, "wait", { ids: [task.input.id] });
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]).toMatchObject({ error: true });
    expect(outcomes[0]!.text).toContain('Agent role "explorer" cannot delegate tasks to Agent role "reviewer".');
    expect(outcomes[1]).toMatchObject({ error: false });
    await f.invoke(inner, "wait", { ids: ["sub-1"] });
    expect(await f.check(inner, "sub-1")).toMatchObject({ input: { role: "reviewer" }, output: { result: "Nested report" } });
  });

  // Steering arriving during the final report is not delivered; the task still succeeds and reports the undelivered material.
  it.each([32, 1])("delivers steering at the next request boundary or reports it undelivered with maxRequests=%s", async limit => {
    const entered = gate(), release = gate(), observed: string[][] = [];
    const f = await fixture(async function* (input, signal) {
      observed.push(inputText(input));
      if (observed.length === 1) { entered.resolve(); await until(release, signal); yield* report("Initial report"); }
      else yield* report("Updated report");
    });
    const pool = await f.createPool();
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", subagent: { budget: { maxRequests: limit } } } });
    const task = await f.delegate(pool, "Initial task");
    await entered.promise;
    expect((await f.invoke(pool, "steer", { id: task.input.id }, { message: "Additional requirement" })).kind).toBe("succeeded");
    release.resolve();
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    const completed = await f.check(pool, task.input.id);
    if (limit > 1) {
      expect(observed).toEqual([["Initial task"], ["Initial task", "Additional requirement"]]);
      expect(completed).toMatchObject({ status: { outcome: "succeeded" }, output: { result: "Updated report", undelivered: [] } });
    } else {
      expect(observed).toEqual([["Initial task"]]);
      expect(completed).toMatchObject({ status: { outcome: "succeeded" }, output: { result: "Initial report", undelivered: ["Additional requirement"] } });
    }
  });

  it("limits active work to four, delivers queued steering, cancels queued tasks without running them, and keeps tasks running when a wait is cancelled", async () => {
    const released = gate(), fourth = gate(), fifth = gate();
    const inputs: string[][] = [];
    const f = await fixture(async function* (input, signal) {
      inputs.push(inputText(input));
      if (inputs.length === 4) fourth.resolve();
      if (inputs.length === 5) fifth.resolve();
      await until(released, signal);
      yield* report("Task report");
    });
    const pool = await f.createPool(), tasks: TaskSnapshot[] = [];
    for (let index = 0; index < 6; index++) tasks.push(await f.delegate(pool, `Task ${index + 1}`, { context: "Explicit background" }));
    await fourth.promise;
    expect(inputs).toHaveLength(4);
    expect((await f.check(pool, tasks[4]!.input.id)).status.phase).toBe("queued");
    expect(f.app.sessions.current(f.sessionId).progress.busyObjectIds).not.toContain(pool.id);
    expect((await f.invoke(pool, "steer", { id: tasks[4]!.input.id }, { message: "Queued instruction" })).kind).toBe("succeeded");
    // A queued task ends without execution: no model input, no audit, and its steering is reported undelivered.
    expect((await f.invoke(pool, "steer", { id: tasks[5]!.input.id }, { message: "Never delivered" })).kind).toBe("succeeded");
    expect(await f.invoke(pool, "cancel", { id: tasks[5]!.input.id })).toMatchObject({ kind: "succeeded", data: { status: { outcome: "cancelled" } } });
    expect((await f.check(pool, tasks[5]!.input.id)).output).toMatchObject({ undelivered: ["Never delivered"], usage: { requests: 0 } });
    expect(existsSync(dirname(f.auditPath(tasks[5]!.input.runId)))).toBe(false);
    const cancelledWait = new AbortController();
    const waiting = f.invoke(pool, "wait", { ids: tasks.map(task => task.input.id) }, {}, cancelledWait.signal);
    cancelledWait.abort(); await waiting;
    expect((await f.check(pool, tasks[0]!.input.id)).status.phase).toBe("running");
    const other = await f.context.session(f.sessionId).create(CreateActor, {});
    f.context.session(f.sessionId).link(other, pool);
    const cancelled = await f.invoke(pool, "cancel", { id: tasks[0]!.input.id }, { reason: "Work no longer needed" }, new AbortController().signal, other);
    expect(cancelled).toMatchObject({ kind: "succeeded", data: { status: { outcome: "cancelled", message: "Work no longer needed" } } });
    await fifth.promise;
    expect(inputs[4]).toEqual(["Explicit background", "Task 5", "Queued instruction"]);
    released.resolve();
    expect(inputs.flat()).not.toContain("Task 6");
    expect(inputs.flat().join(" ")).not.toContain("Private parent context");
    expect((await f.invoke(pool, "wait", { ids: tasks.map(task => task.input.id) })).kind).toBe("succeeded");
    const completed = await f.check(pool, tasks[4]!.input.id);
    expect(completed).toMatchObject({ status: { outcome: "succeeded" }, output: { result: "Task report", usage: { model: "test/test", requests: 1 } } });
  });

  it("keeps a wait bound to the selected records in first-requested order after rewind", async () => {
    const release = gate(), observing = gate();
    const f = await fixture(async function* (input, signal) {
      if (inputText(input).includes("Second")) await until(release, signal);
      yield* report("Done");
    }, [], { event(event) {
      if (event.type === "progress" && event.blocks.some(block => block.kind === "toolcall" && block.result?.data)) observing.resolve();
    } });
    const pool = await f.createPool();
    const before = f.app.sessions.tree.cursor(f.sessionId);
    const first = await f.delegate(pool, "First");
    const second = await f.delegate(pool, "Second");
    const waiting = f.invoke(pool, "wait", { ids: [second.input.id, first.input.id, `tasks/${second.input.id}`] });
    await observing.promise;
    await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: before });
    release.resolve();
    expect(await waiting).toMatchObject({ kind: "succeeded", data: { tasks: [
      { id: second.input.id, status: { outcome: "succeeded" } }, { id: first.input.id, status: { outcome: "succeeded" } },
    ] } });
    expect((await f.invoke(pool, "wait", { ids: [first.input.id] })).kind).toBe("rejected");
  });

  it("updates a finished detail on path changes but not when a different task completes", async () => {
    const f = await fixture(async function* () { yield* report("Saved report"); });
    const pool = await f.createPool();
    const before = f.app.sessions.tree.cursor(f.sessionId);
    const first = await f.delegate(pool, "First");
    await f.invoke(pool, "wait", { ids: [first.input.id] });
    const after = f.app.sessions.tree.cursor(f.sessionId);
    const frames: ChannelValue[] = [], received = gate();
    const channel = f.app.sessions.channels.connect(PoolChannel.id, pool, {
      deliver(value) { frames.push(value); received.resolve(); }, ended() {},
    });
    try {
      channel.receive({ id: first.input.id });
      await received.promise;
      const other = await f.delegate(pool, "Other");
      await f.invoke(pool, "wait", { ids: [other.input.id] });
      expect(frames).toHaveLength(1);
      await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: before });
      expect(frames.at(-1)).toMatchObject({ task: null, error: expect.any(String) });
      await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: after });
      expect(frames.at(-1)).toMatchObject({ task: { input: { id: first.input.id }, output: { result: "Saved report" } } });
    } finally { channel.close({ reason: "closed" }); }
  });

  it("keeps a failed save visible to wait, check and the card even after runtime cleanup", async () => {
    const release = gate();
    const f = await fixture(async function* (_input, signal) { await until(release, signal); yield* report("Unsaved"); });
    const pool = await f.createPool();
    const task = await f.delegate(pool, "Inspect");
    vi.spyOn(f.app.sessions.tree, "complete").mockImplementationOnce(() => { throw new Error("Cannot save"); });
    release.resolve();
    expect(await f.invoke(pool, "wait", { ids: [task.input.id] })).toMatchObject({
      kind: "succeeded", data: { tasks: [{ status: { outcome: "failed", code: "finalization_failed" } }] },
    });
    expect(await f.check(pool, task.input.id)).toMatchObject({ status: { code: "finalization_failed" }, output: { result: "Unsaved" } });
    const card = f.app.sessions.current(f.sessionId).workbench.objects.find(object => object.id === pool.id);
    expect(card?.presentation.data).toMatchObject({ tasks: [{ id: task.input.id, state: "failed" }] });
  });

  it("preserves the saved task result when the audit cannot be written", async () => {
    const f = await fixture(async function* () { yield* report("Report without an audit"); });
    const pool = await f.createPool();
    const warn = vi.spyOn(console, "warn");
    // Replace the captured temporary root with a file so directory creation fails without relying on permissions.
    rmSync(f.systemTemp, { recursive: true });
    writeFileSync(f.systemTemp, "Not a directory");
    const task = await f.delegate(pool, "Inspect");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    expect(await f.check(pool, task.input.id)).toMatchObject({
      status: { outcome: "succeeded", code: null }, output: { result: "Report without an audit" },
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Could not write subagent audit for ${task.input.runId}`));
  });

  it("persists task names and reports through rewind and restart, and resolves abandoned pending records without replay", async () => {
    let requests = 0;
    const f = await fixture(async function* () { requests++; yield* report("Persistent report"); });
    const pool = await f.createPool();
    const before = f.context.session(f.sessionId).snapshot().position.nodeId;
    const name = "  检查示例 / #1  ";
    const task = await f.delegate(pool, "Inspect", { name });
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    const delegated = f.context.session(f.sessionId).snapshot().records.first(Delegation, { scope: "timeline" })!;
    expect(delegated.record.pending).toBe(false);
    const audit = readFileSync(f.auditPath(task.input.runId), "utf8");
    expect(audit).toContain("Persistent report");
    expect(audit.trim().split("\n").map(line => JSON.parse(line)).find(entry => entry.type === "input").messages)
      .toEqual([{ kind: "input", parts: [{ kind: "text", text: "Inspect" }] }]);
    rmSync(dirname(f.auditPath(task.input.runId)), { recursive: true });
    await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: before });
    expect((await f.invoke(pool, "check", { id: task.input.id })).kind).toBe("rejected");
    await f.app.sessions.execute({ type: "select", sessionId: f.sessionId, nodeId: delegated.record.id });
    expect((await f.check(pool, task.input.id)).output.result).toBe("Persistent report");
    const { name: _name, ...legacyInput } = task.input;
    f.app.sessions.tree.appendToTimeline(f.sessionId, {
      contract: Delegation.id, source: { plugin: builtin.id, resource: { id: pool.id, sessionId: pool.sessionId, kind: pool.kind } }, model: null, recipient: null, pending: true,
      data: { input: { ...legacyInput, id: "sub-9", runId: "interrupted-run" }, output: null },
    });
    await f.restart();
    const listed = await f.invoke(pool, "list");
    expect(listed).toMatchObject({ kind: "succeeded", data: { tasks: [
      { id: task.input.id, name }, { id: "sub-9" },
    ] } });
    expect(listed.data).not.toHaveProperty(["tasks", "1", "name"]);
    expect((await f.check(pool, task.input.id)).output.result).toBe("Persistent report");
    expect((await f.check(pool, "sub-9")).status).toMatchObject({ outcome: "failed", code: "interrupted" });
    expect(requests).toBe(1);
    expect((await f.delegate(pool, "Next task")).input.id).toBe("sub-10");
  });

  it("uses pool links rather than caller links and preserves failed-task results as successful reads and waits", async () => {
    let noteId = "", rejected = false;
    const f = await fixture(async function* (input) {
      const result = input.messages.find(message => message.kind === "result");
      if (!result) yield* call(noteId, "read", null, { invalid: { "$asterism.content": "00000000-0000-4000-8000-000000000000" } });
      else { rejected = result.kind === "result" && result.error; yield* report("Access report"); }
    });
    const pool = await f.createPool();
    const note = await f.context.session(f.sessionId).create(CreateNote, { title: "Private", content: "Parent-only material" });
    noteId = note.id;
    f.context.session(f.sessionId).link(f.actor, note);
    const task = await f.delegate(pool, "Inspect the note");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    expect(rejected).toBe(true);
    expect((await f.check(pool, task.input.id)).status).toMatchObject({ outcome: "succeeded" });
    await configureBuiltin(f.app, { type: "role.save", id: "default", value: { id: "default", model: null } });
    const failed = await f.delegate(pool, "No model");
    expect((await f.invoke(pool, "wait", { ids: [failed.input.id] })).kind).toBe("succeeded");
    expect((await f.check(pool, failed.input.id)).status).toMatchObject({ outcome: "failed", code: "model_unavailable" });
  });

  it("applies edited role restrictions on the next subagent request while retaining the pool's links", async () => {
    let noteId = "", requests = 0;
    const outcomes: { error: boolean; text: string }[] = [];
    const f = await fixture(async function* (input) {
      requests++;
      const results = input.messages.filter(message => message.kind === "result");
      if (requests === 1) {
        await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: {
          id: "explorer", resources: null, excludeResources: null,
        } });
        yield* call(noteId, "read");
      } else if (requests === 2) yield* call(noteId, "read");
      else {
        for (const result of results) outcomes.push({ error: result.error,
          text: result.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("") });
        yield* report("Finished");
      }
    });
    const pool = await f.createPool();
    const note = await f.context.session(f.sessionId).create(CreateNote, { title: "Material", content: "Readable after the policy edit" });
    noteId = note.id; f.context.session(f.sessionId).link(pool, note);
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: {
      id: "explorer", excludeResources: ["asterism.builtin/note"],
    } });
    const task = await f.delegate(pool, "Read the note");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]).toMatchObject({ error: true });
    expect(outcomes[0]!.text).toContain('Agent role "explorer" cannot call tools on this resource.');
    expect(outcomes[1]).toMatchObject({ error: false });
    expect(outcomes[1]!.text).toContain("Readable after the policy edit");
  });

  it("reports pool link changes at the next request alongside the matching tool access", async () => {
    let pool: ResourceRef, note: ResourceRef;
    const observed: ModelInput[] = [];
    const f = await fixture(async function* (input) {
      observed.push(input);
      if (observed.length === 1) session.link(pool, note);
      if (observed.length === 2) session.unlink(pool, note);
      if (observed.length <= 3) yield* call(note.id, "read");
      else yield* report("Done");
    });
    const session = f.context.session(f.sessionId);
    pool = await f.createPool();
    note = await session.create(CreateNote, { title: "A & B", content: "Shared" });
    const task = await f.delegate(pool, "Follow changes");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    expect(inputText(observed[0]!)).toEqual(["Follow changes"]);
    expect(inputText(observed[1]!)).toEqual(["Follow changes", expect.stringContaining(`<resource_attached resource_id="${note.id}"`)]);
    expect(inputText(observed[3]!)).toEqual(["Follow changes", expect.stringContaining('title="A &amp; B"'),
      expect.stringContaining(`<resource_detached resource_id="${note.id}"`)]);
    expect(observed[3]!.messages.filter(item => item.kind === "result").map(item => item.error)).toEqual([true, false, true]);
  });

  it("delegates across linked pools with independent task IDs and linked-resource access", async () => {
    let innerPool = "", noteId = "";
    let innerRead = "";
    const f = await fixture(async function* (input) {
      const results = input.messages.filter(message => message.kind === "result");
      if (inputText(input).includes("Outer")) {
        if (results.length === 0) yield* call(innerPool, "subagent_delegate", null, { role: "explorer", task: "Inner" });
        else if (results.length === 1) yield* call(innerPool, "subagent_wait", { ids: ["sub-1"] });
        else yield* report("Outer report");
      } else {
        if (!results.length) yield* call(noteId, "read");
        else {
          innerRead = results.flatMap(result => result.parts.flatMap(part => part.kind === "text" ? [part.text] : [])).join("");
          yield* report("Inner report");
        }
      }
    });
    const outer = await f.createPool(), inner = await f.createPool(); innerPool = inner.id;
    const note = await f.context.session(f.sessionId).create(CreateNote, { title: "Shared material", content: "Pool-authorized material" });
    noteId = note.id;
    f.context.session(f.sessionId).link(outer, inner);
    f.context.session(f.sessionId).link(inner, outer);
    f.context.session(f.sessionId).link(inner, note);
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", delegates: ["explorer"] } });
    const task = await f.delegate(outer, "Outer");
    await f.invoke(outer, "wait", { ids: [task.input.id] });
    expect((await f.check(outer, "sub-1")).output.result).toBe("Outer report");
    expect((await f.check(inner, "sub-1")).output.result).toBe("Inner report");
    expect(innerRead).toContain("Pool-authorized material");
  });

  it("returns partial output on budget exhaustion and ends running tasks on pool removal", async () => {
    const entered = gate(), release = gate();
    let poolId = "";
    const f = await fixture(async function* (input, signal) {
      if (inputText(input).includes("Budget")) {
        yield { type: "part.start", part: { id: "text", kind: "text" } };
        yield { type: "part.delta", partId: "text", delta: "Available findings" };
        yield { type: "part.end", partId: "text" };
        yield* call(poolId, "subagent_check", { id: "sub-999" });
      }
      else { entered.resolve(); await until(release, signal); yield* report("Finished"); }
    });
    const pool = await f.createPool(); poolId = pool.id;
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", subagent: { budget: { maxRequests: 1 } } } });
    const budget = await f.delegate(pool, "Budget");
    await f.invoke(pool, "wait", { ids: [budget.input.id] });
    expect(await f.check(pool, budget.input.id)).toMatchObject({ status: { outcome: "partial", code: "budget_exceeded" }, output: { result: "Available findings" } });
    const running = await f.delegate(pool, "Long task");
    await entered.promise;
    f.context.session(f.sessionId).remove(pool);
    await f.app.close(); apps.splice(apps.indexOf(f.app), 1);
    const audit = readFileSync(f.auditPath(running.input.runId), "utf8");
    expect(audit).toContain('"outcome":"cancelled"');
  });

  it("excludes session-level and Agent-only top-level tools while retaining resource-domain and task progress tools", async () => {
    let declared: string[] = [];
    const f = await fixture(async function* (input) {
      declared = input.tools?.map(tool => tool.name) ?? [];
      yield* report("Catalog checked");
    });
    const pool = await f.createPool();
    const task = await f.delegate(pool, "Check tools");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    for (const excluded of [
      "ask_user", "creation_list", "creation_inspect", "resource_create",
      "resource_link", "resource_rename", "resource_remove",
      "session_name", "session_rename", "get_agent_state",
    ]) expect(declared).not.toContain(excluded);
    for (const kept of [
      "resource_list", "resource_inspect", "resource_call", "resource_call_text", "resource_script",
      "update_steps", "skill_read", "skill_refresh",
      "todo_lists", "todo_create_list", "todo_delete_list",
      "inspect_path", "list_agent", "list_models", "get_model", "shell_list_profile",
    ]) expect(declared).toContain(kept);
  });

  it("exposes the requesting conversation separately from the pool's session and expires the timeline handle", async () => {
    const ns = pluginNamespace("test.agent-timeline");
    let agent!: AgentToolContext;
    let projectedTimeline: string | undefined;
    let hasDelegation = false;
    const projection = defineAgentContextTransform({ id: ns.name("timeline"), transform(units, request) {
      projectedTimeline = request.timelineId;
      return units;
    } });
    const probe = definePlugin({ namespace: ns, modules: [projection], setup(plugin) {
      return { topLevelTools: [defineTopLevelTool({
        id: ns.name("read"), name: "read_conversation", description: "Read the requesting conversation.", guidelines: [],
        argsSchema: z.strictObject({}).describe("No arguments."), resultSchema: z.string().describe("Task input."),
        effect: "read", execution: "parallel",
        async execute(_, { caller, session }) {
          agent = agentServices(plugin).current(caller)!;
          hasDelegation = !!session.snapshot().records.first(Delegation, { scope: "timeline" });
          const { path } = agent.timeline.snapshot();
          const input = path.find(entry => entry.kind === "input");
          const part = input?.data.parts[0];
          return { kind: "succeeded", data: part?.kind === "text" ? part.text : "" };
        },
      })] };
    } });
    const f = await fixture(async function* (input) {
      const result = input.messages.find(item => item.kind === "result");
      if (result) {
        const first = result.parts[0];
        yield* report(first?.kind === "text" ? first.text : "No input");
        return;
      }
      yield { type: "part.start", part: { id: "r", kind: "toolcall", name: "read_conversation", inputKind: "structured", callId: "r" } };
      yield { type: "part.end", partId: "r", input: { kind: "structured", value: {} } };
      yield { type: "finish", reason: "tool-calls", usage: { input: 321, output: 19, total: 340, reasoning: null, cacheRead: 60, cacheWrite: null } };
    }, [probe]);
    const pool = await f.createPool();
    const task = await f.delegate(pool, "Read this task");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    expect((await f.check(pool, task.input.id)).output.result).toBe("Read this task");
    expect(hasDelegation).toBe(true);
    expect(agent).toMatchObject({ kind: "subagent", timelineId: task.input.runId, taskId: task.input.id });
    expect(projectedTimeline).toBe(task.input.runId);
    expect(agent.contextUsage.used).toBe(321);
    expect(() => agent.timeline.snapshot()).toThrow(/request has ended/);
  });

  it("compacts long-running subagent context with update_steps preserved, records audit and usage, and isolates compaction from request budget", async () => {
    let noteId = "";
    const seenWork: ModelInput[] = [];
    const pruningRequests: ModelInput[] = [];
    const seenSummaries: ModelInput[] = [];
    const f = await fixture(async function* (input) {
      if (inputText(input).at(-1) === pruningPrompt) {
        pruningRequests.push(input);
        yield { type: "part.start", part: { id: "k", kind: "text" } };
        yield { type: "part.delta", partId: "k", delta: "{}" };
        yield { type: "part.end", partId: "k" };
        yield { type: "finish", reason: "stop", usage: { input: 300, output: 10, total: 310, reasoning: null, cacheRead: 0, cacheWrite: null } };
        return;
      }
      if (inputText(input).at(-1) === summaryPrompt) {
        seenSummaries.push(input);
        yield { type: "part.start", part: { id: "s", kind: "text" } };
        yield { type: "part.delta", partId: "s", delta: "## Goal\nFinish note audit\n## Progress\nStep 1 done" };
        yield { type: "part.end", partId: "s" };
        yield { type: "finish", reason: "stop", usage: { input: 300, output: 40, total: 340, reasoning: null, cacheRead: 0, cacheWrite: null } };
        return;
      }
      seenWork.push(input);
      if (seenWork.length === 1) {
        yield { type: "part.start", part: { id: "steps", kind: "toolcall", inputKind: "structured", callId: "steps-1", name: "update_steps" } };
        yield { type: "part.end", partId: "steps", input: { kind: "structured", value: { steps: [
          { title: "Inspect large note", status: "in_progress" },
          { title: "Write final report", status: "pending" },
        ] } } };
        yield { type: "finish", reason: "tool-calls", usage: { input: 1000, output: 30, total: 1030, reasoning: null, cacheRead: 0, cacheWrite: null } };
      } else if (seenWork.length === 2 || seenWork.length === 3) {
        // Only the third request plus its note result crosses the 30k automatic threshold.
        for (const event of call(noteId, "read")) {
          if (event.type === "finish" && seenWork.length === 3)
            event.usage = { input: 20000, output: 20, total: 20020, reasoning: null, cacheRead: 0, cacheWrite: null };
          yield event;
        }
      } else {
        yield* report("Compacted final report");
      }
    });
    await f.app.configuration.execute({ type: "languageModel.save", id: "test/test", value: {
      providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: 40_000, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] },
      generation: { temperature: null, topP: null, maxOutputTokens: null },
    } });
    await configureBuiltin(f.app, { type: "agent.save", id: "explorer", value: { id: "explorer", subagent: { budget: { maxRequests: 4 } } } });
    const pool = await f.createPool();
    const largeContent = Array.from({ length: 500 }, (_, i) => `Line ${i}: ${"x".repeat(90)}`).join("\n");
    const note = await f.context.session(f.sessionId).create(CreateNote, { title: "Huge", content: largeContent });
    noteId = note.id;
    f.context.session(f.sessionId).link(pool, note);

    const task = await f.delegate(pool, "Audit the note");
    await f.invoke(pool, "wait", { ids: [task.input.id] });
    const completed = await f.check(pool, task.input.id);

    expect(completed.status).toMatchObject({ outcome: "succeeded" });
    expect(completed.output.result).toBe("Compacted final report");
    // 4 work requests fit within maxRequests=4 even though compaction ran in between.
    expect(completed.output.usage.requests).toBe(4);
    expect(seenWork.map(turn => turn.conversationId)).toEqual(Array(4).fill(`${f.sessionId}:${task.input.runId}`));
    expect(completed.output.activity).toContainEqual({ kind: "pruning", state: "done" });
    expect(completed.output.activity).toContainEqual({ kind: "compaction", state: "done" });
    expect(pruningRequests).toHaveLength(1);
    expect(seenSummaries).toHaveLength(1);
    const summary = seenSummaries[0]!;
    expect(summary.system).toEqual(seenWork[2]!.system);
    expect(summary.tools).toEqual(seenWork[2]!.tools);
    expect(summary.messages.slice(0, -1).map(item => item.kind)).toEqual(["input", "output", "result", "output", "result", "output", "result"]);
    expect(summary.messages[1]).toMatchObject({ parts: [{ kind: "toolcall", name: "update_steps",
      input: { value: { steps: [{ title: "Inspect large note" }, { title: "Write final report" }] } } }] });
    expect(inputText(seenWork[3]!)[0]).toContain("<summary>\n## Goal\nFinish note audit\n## Progress\nStep 1 done\n</summary>");

    const auditEntries = readFileSync(f.auditPath(task.input.runId), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(auditEntries).toContainEqual(expect.objectContaining({
      type: "compaction",
      status: "completed",
      content: { kind: "summary", text: "## Goal\nFinish note audit\n## Progress\nStep 1 done" },
    }));
  });

  it("stops before work on terminal compaction failure and otherwise starts from the initial summary", async () => {
    let failSummary = true;
    const seenWork: ModelInput[] = [];
    const f = await fixture(async function* (input) {
      if (inputText(input).at(-1) === summaryPrompt) {
        if (failSummary) throw new Error("Summary upstream unavailable");
        yield { type: "part.start", part: { id: "s", kind: "text" } };
        yield { type: "part.delta", partId: "s", delta: "## Goal\nSummarized background" };
        yield { type: "part.end", partId: "s" };
        yield { type: "finish", reason: "stop", usage: { input: 200, output: 20, total: 220, reasoning: null, cacheRead: 0, cacheWrite: null } };
        return;
      }
      seenWork.push(input);
      yield* report("Used initial summary");
    });
    await f.app.configuration.execute({ type: "languageModel.save", id: "test/test", value: {
      providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: 40_000, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] },
      generation: { temperature: null, topP: null, maxOutputTokens: null },
    } });
    const pool = await f.createPool();
    const hugeBackground = "B".repeat(100_000);

    const first = await f.delegate(pool, "First task", { context: hugeBackground });
    await f.invoke(pool, "wait", { ids: [first.input.id] });
    const firstDone = await f.check(pool, first.input.id);
    expect(firstDone.status).toMatchObject({ outcome: "failed", message: "Summary upstream unavailable" });
    expect(firstDone.output.activity).toContainEqual({ kind: "compaction", state: "failed" });
    expect(seenWork).toHaveLength(0);

    failSummary = false;
    const second = await f.delegate(pool, "Second task", { context: hugeBackground });
    await f.invoke(pool, "wait", { ids: [second.input.id] });
    const secondDone = await f.check(pool, second.input.id);
    expect(secondDone.status).toMatchObject({ outcome: "succeeded" });
    expect(secondDone.output.result).toBe("Used initial summary");
    expect(secondDone.output.activity).toContainEqual({ kind: "compaction", state: "done" });
    expect(secondDone.output.usage).toMatchObject({ requests: 1, input: 205, output: 22, total: 227 });
    expect(inputText(seenWork[0]!)[0]).toContain("<summary>\n## Goal\nSummarized background\n</summary>");
    expect(inputText(seenWork[0]!)[1]).toBe("Second task");
    expect(seenWork[0]!.conversationId).toBe(`${f.sessionId}:${second.input.runId}`);
  });
});
