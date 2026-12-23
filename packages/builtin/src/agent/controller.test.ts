import { createAttachmentProjection } from "./attachments.ts";
import { diagnosticHistory } from "./diagnostics/history.ts";
import { projectForAgent } from "./test-projection.ts";
import { AgentRequests } from "./request-scope.ts";
import { describe, expect, it, vi } from "vitest";
import type { DataContract, Json, ModelCompletion, ModelEvent, ModelLiveBlock, ModelRunResult, ThinkingLevel } from "@asterism-app/sdk/contracts";
import { ResourceNoticeRaised } from "@asterism-app/sdk/contracts";
import type { ExecutionServices, LanguageModelServices, ObjectExecutor, ObjectWriter, PluginTasks, TopLevelToolContext } from "@asterism-app/sdk/runtime";
import { AgentInputMessage, AgentTurnEnded, AskUserResult, ContextPruning, ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import type { NewNode, SessionNode } from "@asterism-app/runtime/shared/session.ts";
import { createAgentController } from "./controller.ts";
import { createContextRecallTool } from "./context-recall/runtime.ts";
import { estimateItems } from "./context-budget.ts";
import { AgentDrafts, AgentSelection } from "./data.ts";
import { deliverDrafts, setDraftMode } from "./drafts.ts";
import { createAgentFeedback } from "./feedback-state.ts";

import { createSelection } from "./selection.ts";
import { projectAgentTurnState } from "./state-projection.ts";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
const gate = () => ({ entered: deferred(), release: deferred() });

// Registration and task entry are separate so cancellation can exercise both lifecycle paths.
function manualTasks() {
  const pending = new Map<string, { run: (signal: AbortSignal) => Promise<void>; abort: AbortController; entered: boolean }>();
  const tasks: PluginTasks = {
    start(key, run) {
      if (pending.has(key)) return false;
      pending.set(key, { run, abort: new AbortController(), entered: false });
      return true;
    },
    has: key => pending.has(key),
    cancel(key) {
      const task = pending.get(key);
      if (!task) return;
      task.abort.abort();
      if (!task.entered) pending.delete(key);
    },
  };
  return { tasks, async enter() {
    const [key, task] = [...pending.entries()][0]!;
    task.entered = true;
    try { await task.run(task.abort.signal); }
    finally { pending.delete(key); }
  } };
}

const completion = { usage: null, finishReason: "stop", rawFinishReason: null, providerResponseId: null } satisfies ModelCompletion;
const completedRun: ModelRunResult = { reason: "completed", responseId: null, source: null, completion,
  tools: [], response: null, timing: null };
function history(completed = true): NewNode[] {
  return [message("a", "Earlier goal"), text("a", "old", 0, "Earlier answer", { requestParentId: "0", completion }),
    // This retained turn fills the recent-content budget but remains well below the automatic threshold of a 200k model.
    message("a", "Recent request " + "r".repeat(80_000)),
    text("a", "recent", 0, "Recent answer", { requestParentId: "2", complete: completed, ...(completed ? { completion } : {}) })];
}

function fixture(options: { completed?: boolean; prompt?: string; window?: number | null; native?: boolean; recall?: boolean;
  levels?: ThinkingLevel[]; values?: NewNode[]; summaryGate?: ReturnType<typeof gate> } = {}) {
  const path: SessionNode[] = [];
  const append = (value: NewNode) => {
    const id = String(path.length);
    path.push(node(id, path.at(-1)?.id ?? null, value));
    return id;
  };
  for (const value of options.values ?? history(options.completed)) append(value);
  const snapshot = () => sessionSnapshot(nodeView("s", "", path, path.at(-1)?.id ?? null));
  const data = new Map<string, Json>([
    [AgentSelection.id, { selection: { agent: "general", model: null, thinking: null } }],
    [AgentDrafts.id, [
      { id: "steer", mode: "steer", parts: [{ kind: "text", text: "Steer next request" }], sender: { kind: "user" } },
      { id: "follow", mode: "follow", parts: [{ kind: "text", text: "Follow up next turn" }], sender: { kind: "user" } },
    ]],
  ]);
  const writer: Pick<ObjectWriter, "append" | "set"> = {
    append: (contract, value) => append(event(contract.id, value, { source: agentSource("a") })),
    set: (contract, value) => { data.set(contract.id, value); },
  };
  const publish = vi.fn();
  // Only the storage/event boundary is substituted; record decoding and all Agent projections are real.
  const object = {
    ref: agentSource("a").resource,
    content: { size: () => 5 * 1024 * 1024 }, session: { snapshot }, snapshot: () => ({ title: "Agent" }),
    get: <T extends Json>(contract: DataContract<T>) => (data.get(contract.id) ?? null) as T | null,
    commit: (work: (writer: ObjectWriter) => undefined) => work(writer as ObjectWriter),
    invalidate: vi.fn(), events: { publish },
  } as unknown as ObjectExecutor;
  const driver = manualTasks();
  const feedback = createAgentFeedback();
  const stream = vi.fn<LanguageModelServices["stream"]>(async function* () {
    yield { type: "part.start", part: { id: "summary", kind: "text" } } satisfies ModelEvent;
    yield { type: "part.delta", partId: "summary", delta: "Earlier goal and answer" } satisfies ModelEvent;
    yield { type: "part.end", partId: "summary" } satisfies ModelEvent;
    yield { type: "finish", reason: "stop", usage: null } satisfies ModelEvent;
    // Hold even a fully generated summary before stream exhaustion to test cancellation before commit.
    if (options.summaryGate) {
      options.summaryGate.entered.resolve();
      await options.summaryGate.release.promise;
    }
  });
  const models: LanguageModelServices = { stream, validate: vi.fn(), run: vi.fn(), list: () => options.window === undefined ? [] : [{
    model: "p/m", provider: "p", name: "Model", contextWindow: options.window, cost: null, generation: { maxOutputTokens: null },
    protocol: "openai-responses", compaction: options.native ? "native" : "summary",
    capabilities: { reasoning: !!options.levels, tools: true, thinkingLevels: options.levels ?? [], inputModalities: ["image"] },
  }] };
  let activities = 0;
  const execution: ExecutionServices = {
    withRequest(policy, work) {
      return work({ signal: policy.signal, linked: [], model: models.list()[0],
        declarations: options.recall ? [{ kind: "structured", name: "context_recall", description: "", parameters: {} }] : [],
        stream: (input, options) => stream({ ...input, target: policy.target, signal: policy.signal }, options),
        run: (input, options) => execution.run({ ...policy, ...input }, options) });
    },
    openInstanceActivity: () => () => {},
    async withActivity(_ref, work, options) {
      activities++;
      try { return await work({ signal: options?.signal ?? new AbortController().signal, progress() {} }); }
      finally { activities--; }
    },
    run: vi.fn<ExecutionServices["run"]>(async () => completedRun),
    withProgress: (_ref, work) => work({ event() {} }),
  };
  const selection = createSelection({
    agents: () => [{ id: "general", builtin: false, enabled: true, availableToAgents: false, description: "", systemPrompt: "", modelRole: "default", examples: [],
      subagent: { instructions: "", budget: { maxRequests: 1, maxDurationSeconds: 1 } }, resources: null, excludeResources: null, delegates: null }],
    roles: () => [{ id: "default", builtin: true, enabled: true, model: "p/m", thinking: null, description: "" }],
  });
  const prepare = () => ({ blocks: [], skills: [], catalogBlock: null, system: { blocks: [] } });
  const consumeUsage = vi.fn();
  const requests = new AgentRequests();
  const controller = createAgentController({ requests, projectAttachments: createAttachmentProjection(""), selection, tasks: driver.tasks, models, execution, feedback, userAgent: "test",
    usage: { consume: consumeUsage },
    requestObject: () => object, prepareRequest: { estimate: prepare, forRequest: async () => ({ ...prepare(),
      system: { blocks: options.prompt ? [{ id: "resource", text: options.prompt }] : [] } }) },
  });
  return { activities: () => activities, requests, controller, object, path, snapshot, driver, feedback, stream, execution, publish, consumeUsage,
    turn: () => projectAgentTurnState(snapshot(), "a"),
    notices: () => publish.mock.calls.filter(([contract]) => contract === ResourceNoticeRaised).map(([, value]) => value.kind),
    turnEnds: () => publish.mock.calls.filter(([contract]) => contract === AgentTurnEnded),
  };
}

it("summarizes each notified call once, without leaking unrelated inputs or reviving a settled question", async () => {
  const f = fixture();
  const summaries = f.controller.islandSummaries;
  const deps = { models: { stream: f.stream }, usage: { consume: f.consumeUsage }, userAgent: "test", utility: () => ({ provider: "p", model: "m" }) };
  const signal = new AbortController().signal;
  const first = { kind: "toolcall", id: "first", responseId: "r", ordinal: 0, state: "executing", name: "ask_user",
    invocation: { implementation: { id: AskUserResult.id } }, noticeAt: 10, result: null, draft: null,
    input: { kind: "structured", value: { questions: [{ type: "text", id: "q", question: "Which branch?", context: "Private context" }] } },
  } satisfies ModelLiveBlock;
  const second = { ...first, id: "second", ordinal: 1, name: "extension", invocation: { implementation: { id: "test/extension" } } };
  const ordinary = { ...second, id: "third", ordinal: 2, noticeAt: undefined };
  const hold = gate();
  f.stream.mockImplementationOnce(async function* () {
    hold.entered.resolve();
    await hold.release.promise;
    yield { type: "part.start", part: { id: "a", kind: "text" } };
    yield { type: "part.delta", partId: "a", delta: "Old question" };
    yield { type: "finish", reason: "stop", usage: null };
  });
  summaries.observe(f.object.ref, { type: "progress", blocks: [first, second, ordinary] });
  const pending = summaries.request(f.object, signal, deps);
  await hold.entered.promise;
  summaries.observe(f.object.ref, { type: "progress", blocks: [second, ordinary] });
  await summaries.request(f.object, signal, deps);
  hold.release.resolve();
  await pending;
  expect(f.stream).toHaveBeenCalledTimes(2);
  const inputs = f.stream.mock.calls.map(([request]) => JSON.stringify(request.messages));
  expect(inputs[0]).toContain("Which branch?");
  expect(inputs[0]).not.toContain("Private context");
  expect(inputs[1]).not.toContain("Which branch?");
  expect(summaries.view(f.object)).toEqual({ tools: { second: "Earlier goal and answer" }, result: null });
});

it("predicts once from the completed reply without extending history or occupying the conversation", async () => {
  const f = fixture({ values: [message("a", "Review the plan")], prompt: "Project context", window: 200_000, levels: ["high", "low"] });
  f.object.commit(writer => {
    writer.set(AgentDrafts, []);
    writer.set(AgentSelection, { selection: { agent: "general", model: null, thinking: "high" } });
  });
  vi.mocked(f.execution.run).mockImplementation(async request => {
    request.observer.event({ type: "block", block: {
      kind: "text", text: "Ready to proceed?", responseId: "answer", ordinal: 0, complete: true, phantom: false,
      source: { model: "p/m", adapter: "test/1", scope: "s" }, requestParentId: "0", continuation: null, completion,
    } });
    return completedRun;
  });
  f.controller.start(f.object);
  await f.driver.enter();
  const offer = f.controller.prediction(f.object);
  if (offer?.status !== "idle") throw new Error("Expected a prediction opportunity.");
  const before = f.path.length;
  f.controller.predict(f.object, offer.replyId);
  expect(f.controller.running(f.object)).toBe(false);
  await f.driver.enter();
  const request = f.stream.mock.calls[0]![0];
  const work = vi.mocked(f.execution.run).mock.calls[0]![0];
  expect(request.messages.slice(0, -1)).toEqual([...work.messages, expect.objectContaining({
    kind: "output", parts: [expect.objectContaining({ text: "Ready to proceed?" })],
  })]);
  expect(request.system).toEqual(work.system);
  expect(request.conversationId).toEqual(work.conversationId);
  expect(work.target.thinking).toBe("high");
  expect(request.target).toEqual({ ...work.target, thinking: "low" });
  expect(f.path).toHaveLength(before);
  f.controller.predict(f.object, offer.replyId);
  expect(f.controller.prediction(f.object)?.status).toBe("ready");
  f.controller.start(f.object);
  expect(f.controller.prediction(f.object)).toBeNull();
  f.controller.cancel(f.object);
});

it("retires a failed prediction without retrying or reporting a conversation error", async () => {
  const f = fixture();
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  f.controller.start(f.object);
  await f.driver.enter();
  const offer = f.controller.prediction(f.object);
  if (offer?.status !== "idle") throw new Error("Expected a prediction opportunity.");
  f.stream.mockImplementation(async function* () { throw new Error("Provider unavailable"); });
  f.controller.predict(f.object, offer.replyId);
  await expect(f.driver.enter()).rejects.toThrow("Provider unavailable");
  f.controller.predict(f.object, offer.replyId);
  expect(f.controller.prediction(f.object)).toBeNull();
  expect(f.stream).toHaveBeenCalledTimes(1);
  expect(f.feedback.get(f.object).entries).toEqual([]);
  expect(f.notices()).toEqual(["success"]);
});

it("delivers one follow-up per turn without blocking steering behind later follow-ups", () => {
  const { object, path } = fixture({ values: [] });
  const draft = (id: string, mode: "follow" | "steer" | "none") => ({
    id, mode, parts: [{ kind: "text" as const, text: id }], sender: { kind: "user" as const },
  });
  const held = draft("held", "none"), second = draft("second", "follow");
  object.commit(writer => { writer.set(AgentDrafts, [
    held, draft("first", "follow"), draft("note", "steer"), second, draft("update", "steer"),
  ]); });

  deliverDrafts(object, "turn");
  expect(path.map(node => node.data)).toMatchObject([
    { startsTurn: true, parts: [{ text: "first" }] },
    { startsTurn: false, parts: [{ text: "note" }] },
    { startsTurn: false, parts: [{ text: "update" }] },
  ]);
  expect(object.get(AgentDrafts)).toEqual([held, second]);
  expect(deliverDrafts(object, "request")).toBe(false);
  deliverDrafts(object, "turn");
  expect(path.at(-1)?.data).toMatchObject({ startsTurn: true, parts: [{ text: "second" }] });
  expect(object.get(AgentDrafts)).toEqual([held]);
});

it("allows holding an incoming event but not converting it into a follow-up task", () => {
  const { object } = fixture({ values: [] });
  const id = "notification";
  object.commit(writer => { writer.set(AgentDrafts, [{
    id, mode: "steer", parts: [{ kind: "text", text: "Mention" }],
    sender: { kind: "event", resource: { sessionId: "s", id: "room", kind: "asterism.builtin/room" }, name: "Room" },
  }]); });
  setDraftMode(object, { id, mode: "none" });
  expect(() => setDraftMode(object, { id, mode: "follow" })).toThrow();
  expect(object.get(AgentDrafts)).toMatchObject([{ mode: "none" }]);
});

it("uses the prepared resource prompt and retains recent whole groups within a 32k budget", async () => {
  // Six thousand fixed tokens leave 18k for history and a 9k retention target. Two 5k inputs cover it.
  const values = Array.from({ length: 4 }, (_, i) => message("a", String(i) + "x".repeat(20_000)));
  const f = fixture({ values, window: 32_000, prompt: "X".repeat(24_000) });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(vi.mocked(f.execution.run).mock.calls[0]![0].messages.map(m => m.kind)).toEqual(["context", "input", "input"]);
  expect(f.stream).toHaveBeenCalledTimes(1);
});

it("retries only the failed native segment and resumes with the last committed checkpoint", async () => {
  // Each message uses about 10k. In a 70k window a segment fits five messages and retains two.
  const values = Array.from({ length: 11 }, (_, i) => message("a", `${i} ` + "x".repeat(40_000)));
  values.splice(1, 0, call("a", "r", 0, "tool", { requestParentId: "0" }));
  const f = fixture({ values, window: 70_000, native: true });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  let n = 0, interrupted = false;
  f.stream.mockImplementation(async function* () {
    if (n === 1 && !interrupted) {
      interrupted = true;
      throw Object.assign(new Error("Connection closed"), { retryable: true, responseHeaders: { "retry-after": "0" } });
    }
    yield { type: "compaction", checkpoint: { kind: "native", protocol: "openai-responses", payload: ++n } };
    yield { type: "finish", reason: "stop", usage: null };
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream.mock.calls.map(([r]) => [r.compact, r.checkpoint?.payload])).toEqual([[true, undefined], [true, 1], [true, 1]]);
  expect(f.stream.mock.calls.map(([r]) => r.purpose)).toEqual(["compaction", "compaction", "compaction"]);
  const requests = [...f.stream.mock.calls.map(([r]) => r), vi.mocked(f.execution.run).mock.calls[0]![0]];
  expect(requests[3]!.checkpoint?.payload).toBe(2);
  expect(requests.map(r => r.messages.flatMap(item => item.kind === "input" && item.parts[0]?.kind === "text"
    ? [Number.parseInt(item.parts[0].text)] : []))).toEqual([[0, 1, 2], [3, 4, 5], [3, 4, 5], [6, 7, 8, 9, 10]]);
});

it("stops after native compaction failure without submitting a summary or a work request", async () => {
  const f = fixture({ window: 26_000, native: true });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const original = f.path.length;
  const response = { connection: { id: "p" }, endpoint: "https://example.test", model: "m", status: 200, receivedAt: 1, headers: {} };
  f.stream.mockImplementationOnce(async function* () {
    yield { type: "finish", reason: "stop", usage: null, response };
    throw Object.assign(new Error("Native compaction rejected"), {
      code: "native_compaction_failed", details: { message: "Encrypted content rejected", httpStatus: 400 },
    });
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream).toHaveBeenCalledTimes(1);
  expect(f.execution.run).not.toHaveBeenCalled();
  expect(f.consumeUsage).toHaveBeenCalledExactlyOnceWith(response);
  expect(f.path).toHaveLength(original);
  expect(f.feedback.get(f.object).entries[0]?.details).toMatchObject({
    code: "native_compaction_failed", causes: [{ httpStatus: 400, message: "Encrypted content rejected" }],
  });
  expect(f.feedback.get(f.object).entries).toHaveLength(1);
});

it("keeps completed segments when a later summary fails and never submits the oversized work request", async () => {
  const values = Array.from({ length: 12 }, (_, i) => message("a", `Input ${i} ` + "x".repeat(40_000)));
  const f = fixture({ values, window: 70_000 });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const stream = f.stream.getMockImplementation()!;
  f.stream.mockImplementationOnce(stream).mockImplementationOnce(async function* () {
    yield { type: "finish", reason: "length", usage: null };
  });
  f.controller.start(f.object);
  await f.driver.enter();
  const [first, second] = f.stream.mock.calls;
  expect(first![0].messages.filter(item => item.kind === "input")).toHaveLength(6); // Five inputs and the summary instruction.
  expect(second![0].messages.slice(0, 2)).toMatchObject([
    { kind: "context", parts: [{ text: expect.stringContaining("Earlier goal and answer") }] },
    { kind: "input", parts: [{ text: expect.stringMatching(/^Input 3 /) }] },
  ]);
  expect(f.path.filter(node => node.contract === ContextCheckpoint.id)).toHaveLength(1);
  expect(f.execution.run).not.toHaveBeenCalled();
});

it("allows short requests below the former minimum reserve", async () => {
  const f = fixture({ window: 8_192, values: [message("a", "Small request")] });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream).not.toHaveBeenCalled();
  expect(f.execution.run).toHaveBeenCalledTimes(1);
  expect(f.turnEnds()[0]?.[1]).toMatchObject({ reason: "completed" });
});

it("stops before sending an indivisible tool group larger than the segment budget", async () => {
  const f = fixture({ window: 70_000, values: [call("a", "large", 0, "tool", {
    requestParentId: null, outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: "x".repeat(300_000) }] },
  }), message("a", "Continue")] });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream).not.toHaveBeenCalled();
  expect(f.execution.run).not.toHaveBeenCalled();
  expect(f.notices()).toEqual(["error"]);
});

describe("Agent controller manual compaction", () => {
  it("reports a checkpoint write failure once, with no generation retry or separate execution error", async () => {
    const f = fixture();
    f.controller.compact(f.object);
    vi.spyOn(f.object, "commit").mockImplementation(() => {
      throw Object.assign(new Error("Checkpoint write failed"), { retryable: true });
    });
    await f.driver.enter();
    expect(f.stream).toHaveBeenCalledTimes(1);
    expect(f.feedback.get(f.object).entries).toMatchObject([
      { operation: "compaction", status: "failed", details: { message: "Checkpoint write failed" } },
    ]);
    expect(f.notices()).toEqual(["error"]);
    await f.controller.islandSummaries.request(f.object, new AbortController().signal, {
      models: { stream: f.stream }, usage: { consume: f.consumeUsage }, userAgent: "test", utility: () => ({ provider: "p", model: "m" }),
    });
    expect(JSON.stringify(f.stream.mock.calls.at(-1)![0].messages)).toContain("context_compaction_failed");
  });

  it("compacts the entire native input in one request even when a pruning instruction would overflow", async () => {
    const values = Array.from({ length: 6 }, (_, i) => message("a", `${i} ` + "x".repeat(40_000)));
    values.splice(1, 0, call("a", "r", 0, "tool", { requestParentId: "0" }));
    const options = { values, window: 0, native: true };
    const f = fixture(options);
    const messages = projectForAgent(f.snapshot(), "a");
    options.window = estimateItems(messages) + 1;
    f.stream.mockImplementation(async function* () {
      yield { type: "compaction", checkpoint: { kind: "native", protocol: "openai-responses", payload: "prefix" } };
      yield { type: "finish", reason: "stop", usage: null };
    });
    f.controller.compact(f.object);
    await f.driver.enter();
    expect(f.stream.mock.calls[0]![0].messages).toEqual(messages);
  });

  it("uses the whole continuation including native reasoning, long tool results and recent corrections for the checkpoint only", async () => {
    const continuation = { reasoningEncryptedContent: "encrypted" };
    const result = "log ".repeat(1500) + "fatal error";
    const f = fixture({ values: [
      message("a", "Investigate"),
      thinking("a", "r", 0, "", { requestParentId: "0", continuation }),
      call("a", "r", 1, "c", { requestParentId: "0",
        outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: result }] } }),
      message("a", "Recent correction " + "r".repeat(80_000)),
    ] });
    f.controller.compact(f.object);
    await f.driver.enter();
    const { messages } = f.stream.mock.calls[0]![0];
    expect(messages.map(item => item.kind)).toEqual(["input", "output", "result", "input", "input"]);
    expect(messages[1]).toMatchObject({ parts: [{ kind: "thinking", continuation }, { kind: "toolcall", callId: "c" }] });
    expect(messages[2]).toMatchObject({ callId: "c", outcome: { model: [{ text: result }] } });
    expect(messages[3]).toMatchObject({ parts: [{ text: expect.stringContaining("Recent correction") }] });
    expect(projectForAgent(f.snapshot(), "a").slice(1)).toEqual([]);
  });

  it("rejects a tool call during a summary without dispatching it or replacing history", async () => {
    const f = fixture();
    const before = structuredClone(f.path);
    f.stream.mockImplementation(async function* () {
      yield { type: "part.start", part: { kind: "toolcall", id: "c", name: "resource_call", callId: "c", inputKind: "structured" } };
    });
    f.controller.compact(f.object);
    await f.driver.enter();
    expect(f.execution.run).not.toHaveBeenCalled();
    expect(f.notices()).toEqual(["error"]);
    expect(f.path).toEqual(before);
  });

  it.each([
    { window: 200_000, completed: true }, { window: null, completed: true },
    { window: undefined, completed: true }, { window: 200_000, completed: false },
  ])("compacts with window=$window and completed=$completed without entering the conversation loop", async ({ window, completed }) => {
    const f = fixture({ window, completed });
    const drafts = structuredClone(f.object.get(AgentDrafts));
    expect(f.controller.compact(f.object)).toBe(true);
    await f.driver.enter();

    const projected = projectForAgent(f.snapshot(), "a");
    expect(projected[0]).toMatchObject({ kind: "context", parts: [{ kind: "text", text: expect.stringContaining("Earlier goal and answer") }] });
    expect(projected.slice(1)).toEqual([]);
    expect(f.object.get(AgentDrafts)).toEqual(drafts);
    expect(f.execution.run).not.toHaveBeenCalled();
    expect(f.turnEnds()).toEqual([]);
    expect(f.turn()).toBe(completed ? "completed" : "incomplete");
    expect(f.notices()).toEqual(["success"]);
    expect(f.feedback.get(f.object).entries).toEqual([]);
    expect(f.controller.running(f.object)).toBe(false);
  });

  it("can compact a lone attachment and does not resummarize an unchanged checkpoint", async () => {
    const f = fixture({ values: [event(AgentInputMessage.id, { startsTurn: true, sender: { kind: "user" },
      parts: [{ kind: "file", filename: "only.png", mediaType: "image/png",
        file: { "$asterism.content": "00000000-0000-4000-8000-000000000001" } }] }, { source: agentSource("a") })] });
    expect(f.controller.compact(f.object)).toBe(true);
    await f.driver.enter();
    expect(f.stream.mock.calls[0]![0].messages[0]).toMatchObject({ parts: [{ kind: "text", text: expect.stringContaining("only.png") }] });
    expect(projectForAgent(f.snapshot(), "a").map(item => item.kind)).toEqual(["context"]);
    expect(diagnosticHistory(f.snapshot(), "a", "timeline").requests[0]?.inputHasFiles).toBe(false);
    expect(f.controller.compact(f.object)).toBe(false);
    expect(f.stream).toHaveBeenCalledTimes(1);
  });

  it("finishes the captured range even below the pressure threshold and leaves later input out of all segments", async () => {
    const values = Array.from({ length: 4 }, (_, i) => message("a", `${i} ` + "x".repeat(20_000)));
    const f = fixture({ window: 16_000, values });
    f.controller.compact(f.object);
    f.path.push(node("later", "3", message("a", "New input")));
    await f.driver.enter();
    expect(f.stream.mock.calls).toHaveLength(2);
    expect(f.stream.mock.calls[1]![0].messages).toMatchObject([
      { kind: "context" }, { parts: [{ text: expect.stringContaining("2 xxx") }] },
      { parts: [{ text: expect.stringContaining("3 xxx") }] }, { kind: "input" },
    ]);
    expect(projectForAgent(f.snapshot(), "a")).toMatchObject([
      { kind: "context" }, { parts: [{ text: expect.stringContaining("New input") }] },
    ]);
    expect(f.feedback.get(f.object).manualThrough).toBe("3");
  });

  it("does not schedule work for an empty conversation", () => {
    const f = fixture({ values: [] });
    const before = structuredClone(f.path);
    expect(f.controller.compact(f.object)).toBe(false);
    expect(f.controller.running(f.object)).toBe(false);
    expect(f.path).toEqual(before);
    expect(f.feedback.get(f.object).entries).toEqual([]);
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.publish).not.toHaveBeenCalled();
  });

  it.each(["conversation", "compaction"] as const)("rejects compaction while a %s is queued or executing", async kind => {
    const hold = gate(), f = fixture({ summaryGate: hold });
    if (kind === "conversation") {
      vi.mocked(f.execution.run).mockImplementation(async () => {
        hold.entered.resolve();
        await hold.release.promise;
        return completedRun;
      });
      f.controller.start(f.object);
    } else f.controller.compact(f.object);
    expect(() => f.controller.compact(f.object)).toThrow(expect.objectContaining({ code: "conflict" }));
    const task = f.driver.enter();
    await hold.entered.promise;
    expect(() => f.controller.compact(f.object)).toThrow(expect.objectContaining({ code: "conflict" }));
    expect(() => f.controller.start(f.object)).toThrow(expect.objectContaining({ code: "conflict" }));
    f.controller.cancel(f.object);
    hold.release.resolve();
    await task;
  });

  it.each([true, false])("preserves the original turn when an incomplete summary stream returns failure (completed=%s)", async completed => {
    const f = fixture({ completed });
    const before = projectForAgent(f.snapshot(), "a");
    f.stream.mockImplementation(async function* () {
      yield { type: "part.start", part: { id: "summary", kind: "text" } };
      yield { type: "part.delta", partId: "summary", delta: "Unfinished summary" };
    });
    f.controller.compact(f.object);
    await f.driver.enter();

    expect(f.feedback.result(f.object)).toEqual({ operation: "compaction", reason: "failed" });
    expect(f.feedback.get(f.object).entries).toEqual([expect.objectContaining({ status: "failed", afterNodeId: "3" })]);
    expect(projectForAgent(f.snapshot(), "a")).toEqual(before);
    expect(f.turn()).toBe(completed ? "completed" : "incomplete");
    expect(f.notices()).toEqual(["error"]);
    expect(f.controller.running(f.object)).toBe(false);
  });

  it.each([true, false])("cancels a generated summary without changing the original turn (completed=%s)", async completed => {
    const hold = gate(), f = fixture({ completed, summaryGate: hold });
    const before = structuredClone(f.path), projected = projectForAgent(f.snapshot(), "a");
    f.controller.compact(f.object);
    const task = f.driver.enter();
    await hold.entered.promise;
    expect(f.feedback.get(f.object).entries).toEqual([expect.objectContaining({ status: "running", afterNodeId: "3" })]);
    expect(f.activities()).toBe(1);
    const settled = f.controller.settled(f.object, new AbortController().signal);
    f.controller.cancel(f.object);
    hold.release.resolve();
    await task;
    await settled;

    expect(f.path).toEqual(before);
    expect(projectForAgent(f.snapshot(), "a")).toEqual(projected);
    expect(f.turn()).toBe(completed ? "completed" : "incomplete");
    expect(f.feedback.get(f.object).entries).toEqual([expect.objectContaining({ status: "cancelled", afterNodeId: "3" })]);
    expect(f.notices()).toEqual([]);
    expect(f.activities()).toBe(0);
    expect(f.controller.running(f.object)).toBe(false);
    expect(f.execution.run).not.toHaveBeenCalled();
    expect(f.turnEnds()).toEqual([]);
  });

  it.each([true, false])("cleans up cancellation before task entry without interrupting the original turn (completed=%s)", async completed => {
    const f = fixture({ completed });
    const before = structuredClone(f.path);
    f.controller.compact(f.object);
    const settled = f.controller.settled(f.object, new AbortController().signal);
    f.controller.cancel(f.object);
    await settled;

    expect(f.controller.running(f.object)).toBe(false);
    expect(f.path).toEqual(before);
    expect(f.turn()).toBe(completed ? "completed" : "incomplete");
    expect(f.feedback.get(f.object).entries).toEqual([expect.objectContaining({ status: "cancelled", afterNodeId: "3" })]);
    expect(f.stream).not.toHaveBeenCalled();
    expect(f.turnEnds()).toEqual([]);
    expect(f.notices()).toEqual([]);
    expect(f.controller.compact(f.object)).toBe(true);
    await f.driver.enter();
    expect(f.path.at(-1)?.contract).toBe(ContextCheckpoint.id);
  });
});

it.each([false, true])("bounds invalid pruning output and continues with available context (can compact=%s)", async canCompact => {
  // One indivisible response can be reviewed but has no retention boundary.
  const values = canCompact ? [message("a", "Inspect"), call("a", "r", 0, "keep", { requestParentId: "0" }),
    message("a", "x".repeat(100_000))] : [call("a", "r", 0, "keep", { requestParentId: null,
      outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: "x".repeat(100_000) }] } })];
  const f = fixture({ window: 32_000, values });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  // The fixture always emits plain prose. It can summarize but cannot produce a JSON selection.
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream.mock.calls.map(([r]) => r.purpose)).toEqual(canCompact ? ["pruning", "compaction"] : ["pruning"]);
  expect(f.feedback.get(f.object).entries).toMatchObject([{ operation: "pruning", status: "fallback" }]);
  expect(f.path.slice(values.length).map(record => record.contract)).toEqual(canCompact ? [ContextCheckpoint.id] : []);
  expect(f.execution.run).toHaveBeenCalledTimes(1);
});

it.each(["model", "software"])("only skips a failed pruning request for provider failures (origin=%s)", async origin => {
  const file = { kind: "file" as const, filename: "result.png", mediaType: "image/png",
    file: { "$asterism.content": "00000000-0000-4000-8000-000000000001" } };
  const f = fixture({ window: 32_000, values: [message("a", "Inspect"), call("a", "r", 0, "image", {
    requestParentId: "0", outcome: { kind: "succeeded", data: null, model: [file] },
  }), message("a", "x".repeat(100_000))] });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  f.stream.mockImplementationOnce(() => { throw Object.assign(new Error("Unavailable"), { origin, retryable: true }); });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.stream.mock.calls[0]![0].messages[2]).toMatchObject({ outcome: { model: [{ kind: "text" }, file] } });
  if (origin === "model") {
    expect(f.feedback.get(f.object).entries).toMatchObject([{ operation: "pruning", status: "fallback" }]);
    expect(f.stream.mock.calls.map(([r]) => r.purpose)).toEqual(["pruning", "compaction"]);
    expect(f.stream.mock.calls[1]![0].messages[2]).toMatchObject({
      outcome: { model: [{ kind: "text", text: expect.stringContaining("result.png") }] },
    });
    expect(f.execution.run).toHaveBeenCalledTimes(1);
  } else {
    expect(f.feedback.get(f.object).entries).toMatchObject([{ operation: "pruning", status: "failed" }]);
    expect(f.stream).toHaveBeenCalledTimes(1);
    expect(f.execution.run).not.toHaveBeenCalled();
  }
});

it.each([false, true])("reviews once before resuming or compacting under continued pressure (still due=%s)", async stillDue => {
  const values = [message("a", "Inspect"), call("a", "r", 0, "provider-id", { requestParentId: "0",
    outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: "discard".repeat(stillDue ? 2500 : 14000) }] } }),
    call("a", "r", 1, "retain", { requestParentId: "0" })];
  if (stillDue) values.push(message("a", "x".repeat(100_000)));
  const f = fixture({ window: 32_000, values });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const responseMeta = { connection: { id: "p" }, endpoint: "https://example.test", model: "m", status: 200, receivedAt: 1, headers: {} };
  f.stream.mockImplementationOnce(async function* () {
    yield { type: "part.start", part: { id: "s", kind: "text" } };
    yield { type: "part.delta", partId: "s", delta: '{"T2":"Wrong file"}' };
    yield { type: "part.end", partId: "s" };
    yield { type: "finish", reason: "stop", usage: null, response: responseMeta };
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(f.consumeUsage).toHaveBeenCalledWith(responseMeta);
  expect(f.stream.mock.calls.map(([r]) => r.purpose)).toEqual(stillDue ? ["pruning", "compaction"] : ["pruning"]);
  expect(f.stream.mock.calls[0]![0].usage).toEqual([expect.objectContaining({ id: "general", source: "a", part: stillDue ? "3" : "0" })]);
  const review = f.stream.mock.calls[0]![0].messages;
  expect(review[2]).toMatchObject({ kind: "result", callId: "provider-id", outcome: {
    model: [{ text: expect.stringContaining('id="T2"') }, { text: expect.stringContaining("discard") }] } });
  expect(f.path.slice(values.length).map(record => record.contract)).toEqual(stillDue ? [ContextPruning.id, ContextCheckpoint.id] : [ContextPruning.id]);
  const next = stillDue ? f.stream.mock.calls[1]![0].messages : vi.mocked(f.execution.run).mock.calls[0]![0].messages;
  expect(JSON.stringify(next)).not.toContain("discard");
  expect(next[1]).toMatchObject({ kind: "output", parts: [{ text: expect.stringContaining('ref="T2"') }, { callId: "retain" }] });
  expect(JSON.stringify(next)).toContain("Wrong file");
  expect(f.execution.run).toHaveBeenCalledTimes(1);
});

it("recalls a failed exchange as a successful read only during the request that carries its removal", async () => {
  const f = fixture({ values: [
    message("a", "Inspect"),
    call("a", "r", 0, "missing", { requestParentId: "0", arguments: { path: "a<b" },
      outcome: { kind: "failed", error: { code: "missing", message: "Missing file" }, data: "private detail",
        model: [{ kind: "text", text: "File not found" }] } }),
    call("a", "r", 1, "kept", { requestParentId: "0" }),
    event(ContextPruning.id, { reasons: { "1": "Wrong path" }, model: "p/m", completion, tokensBefore: 100 }, { source: agentSource("a") }),
  ] });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const tool = createContextRecallTool(f.requests);
  let caller: TopLevelToolContext;
  const recall = (ref: string) => tool.execute({ ref }, caller);
  const reads: Awaited<ReturnType<typeof recall>>[] = [];
  vi.mocked(f.execution.run).mockImplementationOnce(async ({ executionId }) => {
    caller = { caller: { ref: f.object.ref, title: "Agent", executionId }, signal: new AbortController().signal } as TopLevelToolContext;
    reads.push(await recall("T2"), await recall("T3"));
    return completedRun;
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(reads[0]).toMatchObject({ kind: "succeeded", data: { outcome: "failed", input: { value: { path: "a<b" } } } });
  const parts = tool.toModel!(reads[0]!.data!);
  expect(parts).toMatchObject([{ text: expect.stringMatching(/outcome="failed".*a&lt;b/s) }, { text: "File not found" }, { kind: "text" }]);
  expect(JSON.stringify(reads[0])).not.toContain("private detail");
  expect(reads[1]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
  expect(await recall("T2")).toMatchObject({ kind: "rejected" });
});

it("recalls only the omitted part at its recorded position and only for the active request", async () => {
  const image = { kind: "file" as const, filename: "first.webp", mediaType: "image/webp",
    file: { "$asterism.content": "00000000-0000-4000-8000-000000000001" } };
  const f = fixture({ window: 32_000, recall: true, values: [
    event(AgentInputMessage.id, { startsTurn: true, sender: { kind: "user" },
      parts: [{ kind: "text", text: "Inspect" }, image] }, { source: agentSource("a") }),
    call("a", "r", 0, "shot", { requestParentId: "0", outcome: { kind: "succeeded", data: null,
      model: [{ ...image, filename: "latest.webp" }] } }),
  ] });
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const tool = createContextRecallTool(f.requests);
  let caller!: TopLevelToolContext;
  const recall = (ref: string) => tool.execute({ ref }, caller);
  const reads: Awaited<ReturnType<typeof recall>>[] = [];
  vi.mocked(f.execution.run).mockImplementationOnce(async ({ executionId }) => {
    caller = { caller: { ref: f.object.ref, title: "Agent", executionId }, signal: new AbortController().signal } as TopLevelToolContext;
    reads.push(await recall("A1.2"), await recall("A2.1"));
    return completedRun;
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(vi.mocked(f.execution.run).mock.calls[0]![0].messages[0]).toMatchObject({
    parts: [{ text: "Inspect" }, { text: expect.stringContaining('ref="A1.2"') }],
  });
  expect(tool.toModel!(reads[0]!.data!)).toMatchObject([{ kind: "text" }, image]);
  expect(reads[1]).toMatchObject({ kind: "rejected", error: { code: "not_found" } });
  expect(await recall("A1.2")).toMatchObject({ kind: "rejected" });
});

it("automatic compaction resumes the original conversation with the summary and retained input", async () => {
  const hold = gate(), f = fixture({ window: 26_000, summaryGate: hold });
  // No queued input: the execution below belongs to the original turn, not a draft-triggered second turn.
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  const retained = projectForAgent(f.snapshot(), "a").slice(2);
  f.controller.start(f.object);
  const task = f.driver.enter();
  await hold.entered.promise;
  expect(f.execution.run).not.toHaveBeenCalled();
  hold.release.resolve();
  await task;

  expect(f.execution.run).toHaveBeenCalledTimes(1);
  expect(vi.mocked(f.execution.run).mock.calls[0]![0]).toMatchObject({ conversationId: `${f.object.ref.sessionId}:${f.object.ref.id}` });
  const messages = vi.mocked(f.execution.run).mock.calls[0]![0].messages;
  expect(messages[0]).toMatchObject({ kind: "context", parts: [{ kind: "text", text: expect.stringContaining("Earlier goal and answer") }] });
  expect(messages.slice(1)).toEqual(retained);
  expect(f.stream).toHaveBeenCalledTimes(1);
  expect(f.turnEnds().map(([, value]) => value)).toEqual([expect.objectContaining({ reason: "completed", settled: true, inputId: "2" })]);
  expect(f.controller.running(f.object)).toBe(false);
});

// Selection changes during a request apply to the next request, not introspection of the active one.
it.each([false, true])("retains the captured request selection and clears it after execution (failed=%s)", async fail => {
  const f = fixture();
  f.object.commit(writer => { writer.set(AgentDrafts, []); });
  let requestId: string | undefined, current: ReturnType<AgentRequests["current"]>;
  vi.mocked(f.execution.run).mockImplementation(async request => {
    requestId = request.executionId;
    f.object.commit(writer => { writer.set(AgentSelection, { selection: { agent: "general", model: "other/model", thinking: "high" } }); });
    current = f.requests.current({ executionId: requestId });
    if (fail) throw new Error("Model request failed");
    return completedRun;
  });
  f.controller.start(f.object);
  await f.driver.enter();
  expect(current).toMatchObject({
    kind: "agent", timelineId: f.object.ref.id, state: { role: "general", model: "p/m", thinking: null },
  });
  expect(f.requests.current({ executionId: requestId })).toBeUndefined();
});
