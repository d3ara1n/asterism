import { describe, expect, it } from "vitest";
import type { Json } from "@asterism-app/sdk/contracts";
import { agentToolHistoryStorage } from "./agent-tool-history.ts";
import { delegationStorage } from "./subagent-activity.ts";

const migrate = agentToolHistoryStorage.migrations[1];
const execution = "asterism.builtin/agent.execution";
const toolExecution = "asterism.builtin/agent.tool-execution";

// Saved format before tagged inputs, independent of current schemas and writers.
const invocation = { resource: { id: "d", title: "Directory", kind: "asterism.builtin/directory" },
  implementation: { id: "asterism.builtin.directory.read" }, startedAt: 123 };
const call = {
  kind: "toolcall", callId: "call-1", name: "resource_call", responseId: "response-1", ordinal: 2,
  requestParentId: "request-parent", source: { model: "p/m", adapter: "test", scope: "scope" },
  complete: false, continuation: { signature: "retained" }, outcome: null, invocation,
  startedAt: 100, endedAt: 120,
};
const args = { resource_id: "d", target: { path: "notes.txt" }, tool: "read" };

function block(value: Json) { return { type: "block", block: value }; }

describe("Agent tool history migration from version 1 to 2", () => {
  it.each(["", '  {"path":"notes'])("preserves unfinished draft text %j without introducing parsed input", text => {
    const unfinished = { ...call, endedAt: null };
    expect(migrate(execution, block({ ...unfinished, arguments: null, argumentsText: text }))).toEqual(
      block({ ...unfinished, input: null, draft: { kind: "structured", text } }),
    );
  });

  it("retains a parsed JSON null as structured input rather than treating it as missing", () => {
    expect(migrate(execution, block({ ...call, arguments: null, argumentsText: null }))).toEqual(
      block({ ...call, input: { kind: "structured", value: null }, draft: null }),
    );
  });

  const outcome = { ...invocation, finishedAt: 456, kind: "failed", data: { arguments: ["result data"], argumentsText: null },
    model: [{ kind: "text", text: "Cannot read." }], error: { code: "read_failed", message: "Cannot read." } };

  it.each([{ state: "pending", output: null }, { state: "finalized", output: outcome }])(
    "changes only the saved tool input in a $state operation", ({ output }) => {
      const saved = Object.freeze({ input: Object.freeze({ ...call, arguments: args, argumentsText: null }), output });
      expect(migrate(toolExecution, saved)).toEqual({
        input: { ...call, input: { kind: "structured", value: args }, draft: null }, output,
      });
    },
  );

  it("leaves already-tagged rows alone in a mixed-format history", () => {
    const currentBlock = block({ ...call, input: { kind: "freeform", text: '  {"literal":true}\r\n' }, draft: null });
    const currentOperation = { input: { ...call, input: { kind: "structured", value: [null, false] }, draft: null }, output: outcome };
    expect(migrate(execution, currentBlock)).toBe(currentBlock);
    expect(migrate(toolExecution, currentOperation)).toBe(currentOperation);
  });

  it("leaves non-tool execution blocks alone", () => {
    const text = block({ kind: "text", responseId: "response-1", requestParentId: null, ordinal: 0,
      complete: true, continuation: null, source: call.source, text: 'Tool output: {"arguments":null}' });
    expect(migrate(execution, text)).toBe(text);
  });
});

describe("Agent tool history migration from version 3 to 4", () => {
  const migrateV4 = agentToolHistoryStorage.migrations[3];
  const exposeImpl = { id: "asterism.builtin/resource.expose" };
  const linkImpl = { id: "asterism.builtin/resource.link" };
  const exposeInvocation = { implementation: exposeImpl, startedAt: 123 };
  const exposeArgs = { resource_id: "room-1", exposed: true };
  const linkArgs = { receiver_id: "room-1", resource_id: "self", linked: true };
  const exposeCall = {
    ...call, name: "resource_expose", phantom: false, invocation: exposeInvocation,
    input: { kind: "structured", value: exposeArgs }, draft: null,
  };
  const exposeOutcome = {
    ...exposeInvocation, finishedAt: 456, kind: "succeeded", data: exposeArgs,
    model: [{ kind: "text", text: JSON.stringify(exposeArgs) }],
  };

  it("converts finalized resource_expose blocks and tool operations to resource_link with self as resource_id", () => {
    expect(migrateV4(execution, block({ ...exposeCall, complete: true, outcome: exposeOutcome }))).toEqual(
      block({
        ...exposeCall, name: "resource_link", complete: true,
        invocation: { implementation: linkImpl, startedAt: 123 },
        input: { kind: "structured", value: linkArgs },
        outcome: { ...exposeOutcome, implementation: linkImpl, data: linkArgs, model: [{ kind: "text", text: JSON.stringify(linkArgs) }] },
      }),
    );
    expect(migrateV4(toolExecution, { input: exposeCall, output: exposeOutcome })).toEqual({
      input: {
        ...exposeCall, name: "resource_link",
        invocation: { implementation: linkImpl, startedAt: 123 },
        input: { kind: "structured", value: linkArgs },
      },
      output: { ...exposeOutcome, implementation: linkImpl, data: linkArgs, model: [{ kind: "text", text: JSON.stringify(linkArgs) }] },
    });
  });

  it("converts nested resource_expose summaries inside resource_script outcomes", () => {
    const scriptCall = {
      ...call, name: "resource_script", phantom: false,
      invocation: { implementation: { id: "core.resource-script" }, startedAt: 10 },
      input: { kind: "structured", value: { code: "return await tools.resource_expose({ resource_id: 'r', exposed: true });" } },
      draft: null,
    };
    const scriptOutcome = {
      implementation: { id: "core.resource-script" }, startedAt: 10, finishedAt: 20, kind: "succeeded",
      data: { calls: [{ id: "1", name: "resource_expose", kind: "succeeded", implementation: exposeImpl }], logs: [] },
      model: [{ kind: "text", text: "{}" }],
    };
    expect(migrateV4(toolExecution, { input: scriptCall, output: scriptOutcome })).toEqual({
      input: scriptCall,
      output: {
        ...scriptOutcome,
        data: { calls: [{ id: "1", name: "resource_link", kind: "succeeded", implementation: linkImpl }], logs: [] },
      },
    });
  });

  it("leaves already-migrated resource_link and unrelated records untouched", () => {
    const current = {
      input: { ...exposeCall, name: "resource_link", invocation: { implementation: linkImpl, startedAt: 123 }, input: { kind: "structured", value: linkArgs } },
      output: { ...exposeOutcome, implementation: linkImpl, data: linkArgs, model: [{ kind: "text", text: JSON.stringify(linkArgs) }] },
    };
    expect(migrateV4(toolExecution, current)).toBe(current);
    const other = block({ ...call, phantom: false, input: { kind: "structured", value: args }, draft: null });
    expect(migrateV4(execution, other)).toBe(other);
  });
});

describe("Agent tool history migration from version 4 to 5", () => {
  const migrateV5 = agentToolHistoryStorage.migrations[4];
  const inspect = { ...call, name: "resource_inspect", invocation: { implementation: { id: "core.resource-inspect" } },
    input: { kind: "structured", value: { resource_id: "d" } }, draft: null, phantom: false };
  const read = { name: "read", implementation: invocation.implementation, args: {}, target: {} };
  const old = { resource_id: "d", state: null, tools: [read] };
  const outcome = { ...inspect.invocation, kind: "succeeded", data: old, model: [{ kind: "text", text: JSON.stringify(old) }] };

  it("adds unreported endpoints even for null state and tags pre-freeform tools without rewriting model feedback", () => {
    const converted = { ...outcome, data: { ...old, links: { incoming: [], outgoing: [] }, tools: [{ ...read, kind: "structured" }] } };
    expect(migrateV5(execution, block({ ...inspect, outcome }))).toEqual(block({ ...inspect, outcome: converted }));
    expect(migrateV5(toolExecution, { input: inspect, output: outcome })).toEqual({ input: inspect, output: converted });
  });

  it("preserves recorded endpoints, freeform input and schema-only results", () => {
    const tools = [{ name: "patch", implementation: { id: "test/patch" }, kind: "freeform", result: {} }];
    const schema = { input: { ...inspect, input: { kind: "structured", value: { resource_id: "d", detail: "schema" } } },
      output: { ...outcome, data: { resource_id: "d", tools } } };
    expect(migrateV5(toolExecution, schema)).toBe(schema);
    const recorded = { input: inspect, output: { ...outcome, data: { ...old, tools, links: { incoming: ["x"], outgoing: ["self"] } } } };
    expect(migrateV5(toolExecution, recorded)).toBe(recorded);
  });

  it("leaves lookalike data from other tools alone", () => {
    const other = { input: call, output: outcome };
    expect(migrateV5(toolExecution, other)).toBe(other);
  });
});

it("preserves the recorded script and provider finish without inferring application termination or a checkpoint", () => {
  const migrate = agentToolHistoryStorage.migrations[5];
  const contract = { id: "asterism.builtin/agent.request-context" };
  const input = { kind: "structured", value: { code: "return 1" } };
  const completion = { finishReason: "stop", extensions: [{ contract, data: { tools: ["resource_script"] } }] };
  const row = { input: { kind: "toolcall", name: "resource_script", input, completion }, output: null };
  expect(migrate("asterism.builtin/agent.tool-execution", row)).toEqual({ ...row, input: { ...row.input,
    completion: { finishReason: "stop", termination: { reason: "unknown" },
      extensions: [{ contract, data: { tools: ["resource_script"], checkpointId: { unknown: true } } }] } } });
});

describe("saved subagent maintenance activity", () => {
  const migrate = agentToolHistoryStorage.migrations[5];
  const activity: Json[] = [{ kind: "shake", state: "done" }, { kind: "compression", state: "failed" }, { kind: "text", preview: "compression" }];
  const converted: Json[] = [{ kind: "pruning", state: "done" }, { kind: "compaction", state: "failed" }, { kind: "text", preview: "compression" }];
  const status = { phase: "running", activity: "shaking" };
  const running = { phase: "running", activity: "pruning" };

  it("keeps task content intact while converting the saved delegation's nested output", () => {
    const output = { result: "shake", activity };
    const record = { input: { task: "shaking" }, output: { output, finishedAt: "2026-11-01" } };
    expect(delegationStorage.migrations[1]("asterism.builtin/subagent.delegation", record)).toEqual({
      ...record, output: { ...record.output, output: { ...output, activity: converted } },
    });
  });

  it("converts a published check even without a completion, preserving the original model text and unrelated implementations", () => {
    const output = { implementation: { id: "asterism.builtin/subagent.check-result" }, kind: "succeeded",
      data: { status, output: { activity } }, model: [{ kind: "text", text: JSON.stringify(status) }] };
    const record = { input: call, output };
    expect(migrate(toolExecution, record)).toEqual({ input: call, output: { ...output, data: { status: running, output: { activity: converted } } } });
    const other = { input: call, output: { ...output, implementation: { id: "other/check" } } };
    expect(migrate(toolExecution, other)).toEqual(other);
  });

  it("converts inline wait entries and completion metadata on the same block", () => {
    const status = { phase: "running", activity: "compressing" };
    const outcome = { implementation: { id: "asterism.builtin/subagent.wait-result" }, data: { tasks: [{ status, activity }] } };
    const entry = { ...call, outcome, completion: { finishReason: "stop" } };
    expect(migrate(execution, block(entry))).toEqual(block({ ...entry,
      completion: { finishReason: "stop", termination: { reason: "unknown" } },
      outcome: { ...outcome, data: { tasks: [{ status: { phase: "running", activity: "compacting" }, activity: converted }] } },
    }));
  });
});

it("labels nested Peek and outer operation timings without rewriting an unrelated tool's data or inventing missing timings", () => {
  const migrate = agentToolHistoryStorage.migrations[6];
  const measured = { completion: { timing: { durationMs: 32 } } };
  const http = { completion: { timing: { durationMs: 32, transport: "http" } } };
  const untimed = { completion: { finishReason: "stop" } };
  const output = { implementation: { id: "asterism.builtin/mesh.peek" }, data: { requests: [measured, untimed] } };
  expect(migrate(toolExecution, { input: { ...call, ...measured }, output })).toEqual({
    input: { ...call, completion: { ...http.completion, extensions: [
      { contract: { id: "asterism.builtin/agent.input-has-files" }, data: null },
    ] } }, output: { ...output, data: { requests: [http, untimed] } },
  });
  const other = block({ ...call, outcome: { ...output, implementation: { id: "external/task" } } });
  expect(migrate(execution, other)).toEqual(other);
});

it("retains the measured catalog size with a default count and leaves unmeasured tool declarations out of version 8 completions", () => {
  const upgrade = agentToolHistoryStorage.migrations[8];
  const contract = { id: "asterism.builtin/agent.request-context" };
  const data = { checkpointId: "checkpoint", system: [{ kind: "system", from: "asterism.builtin/skills", characters: 345 }],
    tools: ["resource_list"] };
  const other = { contract: { id: "other/extension" }, data: { tools: ["abc"] } };
  const completion = { extensions: [other, { contract, data }] };
  const updated = { extensions: [other, { contract, data: { ...data,
    system: [{ kind: "skills", from: "asterism.builtin/skills", characters: 345, count: 0 }] } }] };
  expect(upgrade(execution, block({ kind: "text", completion }))).toEqual(block({ kind: "text", completion: updated }));
  expect(upgrade(toolExecution, { input: { ...call, completion }, output: null }))
    .toEqual({ input: { ...call, completion: updated }, output: null });
});

describe("Agent tool history migration from version 7 to 8", () => {
  const upgrade = agentToolHistoryStorage.migrations[7];
  it("attributes pre-Reactor Board notifications without reinterpreting another plugin's recipients", () => {
    const recipient = { title: "Worker", events: ["board.assigned"] };
    const output = { implementation: { id: "asterism.builtin/board.plan" },
      data: { notified: [recipient] }, model: [{ kind: "text", text: "Notified: Worker" }] };
    const converted = { ...output, data: { notified: [{ kind: "agent", ...recipient }] } };
    expect(upgrade(toolExecution, { input: call, output })).toEqual({ input: call, output: converted });
    expect(upgrade(execution, block({ ...call, outcome: output }))).toEqual(block({ ...call, outcome: converted }));
    const other = { input: call, output: { ...output, implementation: { id: "other/plan" } } };
    expect(upgrade(toolExecution, other)).toBe(other);
  });
  const implementation = { id: "asterism.builtin/ask-user" };
  const input = { ...call, name: "ask_user", invocation: { implementation }, phantom: false, draft: null,
    input: { kind: "structured", value: { question: "Which branch?" } } };
  const question = { id: "q1", type: "text", question: "Which branch?" };
  const grouped = { ...input, input: { kind: "structured", value: { questions: [{ ...question, required: true }] } } };
  const data = { answer: "main\nwithout a push" };
  const outcome = { implementation, kind: "succeeded", data, model: [{ kind: "text", text: JSON.stringify(data) }] };

  it("pairs the original question with its reply in an inline block and updates the matching JSON projection", () => {
    const converted = { answers: [{ ...question, status: "answered", selected: [], text: data.answer }] };
    const record = upgrade(execution, block({ ...input, complete: true, outcome })) as { block: { outcome: { model: { text: string }[] } } };
    expect(record).toEqual(block({ ...grouped, complete: true,
      outcome: { ...outcome, data: converted, model: [{ kind: "text", text: expect.any(String) }] } }));
    expect(JSON.parse(record.block.outcome.model[0]!.text)).toEqual(converted);
  });

  it("retains option labels, custom answers and the group note separately from each question's qualification", () => {
    const choice = { id: "db", question: "Database?", type: "multiple", status: "answered",
      selected: [{ id: "pg", label: "Postgres" }], text: "DuckDB" };
    const skipped = { id: "size", question: "Size?", type: "text", status: "skipped", selected: [] };
    const output = { ...outcome, data: { message: "Local only", answers: [
      { ...choice, comment: "Read only" }, { ...skipped, comment: "Decide later" },
    ] }, model: [{ kind: "text", text: "Recorded independently." }] };
    const operation = { ...input, input: { kind: "structured", value: {} } };
    expect(upgrade(toolExecution, { input: operation, output })).toEqual({ input: operation, output: { ...output, data: {
      answers: [choice, skipped], message: "Local only\n\n[db] Database?\nRead only\n\n[size] Size?\nDecide later",
    } } });
  });

  it("keeps an unattributable reply without inventing a question or overwriting non-default model parts", () => {
    const operation = { ...input, input: { kind: "structured", value: {} } };
    const output = { ...outcome, model: [{ kind: "text", text: "Result:" }, ...outcome.model] };
    expect(upgrade(toolExecution, { input: operation, output })).toEqual({
      input: operation, output: { ...output, data: { answers: [], message: data.answer } },
    });
  });

  it("retains a blank response as quoted content rather than recording an invalid empty answer or a skip", () => {
    const output = { ...outcome, data: { answer: "  " }, model: [{ kind: "text", text: '{"answer":"  "}' }] };
    expect(upgrade(toolExecution, { input, output })).toMatchObject({
      input: grouped, output: { kind: "succeeded", data: { answers: [], message: '"  "' } },
    });
  });

  it("converts unanswered questions without manufacturing a response or losing progress or diagnostic information", () => {
    const cancelled = { implementation, kind: "cancelled", message: "Stopped", data: { requestId: "waiting" },
      model: [{ kind: "text", text: "cancelled: Stopped" }] };
    const failed = { implementation, kind: "failed", error: { code: "failed", message: "Offline" }, data: null,
      model: [{ kind: "text", text: "failed (failed): Offline" }] };
    for (const output of [null, cancelled, failed]) {
      expect(upgrade(toolExecution, { input, output })).toEqual({ input: grouped, output });
    }
  });

  it("leaves same-name replacements, unattributed rejections, script values and current calls alone", () => {
    const other = { id: "extension/ask" };
    const replacement = { input: { ...input, invocation: { implementation: other } }, output: { ...outcome, implementation: other } };
    const rejected = { input: { ...input, invocation: {} }, output: { kind: "rejected", data: null,
      error: { code: "invalid_arguments", message: "Invalid input" }, model: [] } };
    const script = { input: { ...call, name: "resource_script" },
      output: { implementation: { id: "core.resource-script" }, data: { value: outcome, logs: [data] } } };
    const current = { input: grouped, output: { ...outcome, data: { answers: [
      { ...question, status: "answered", selected: [], text: "main" },
    ] } } };
    for (const row of [replacement, rejected, script, current]) expect(upgrade(toolExecution, row)).toBe(row);
  });
});
