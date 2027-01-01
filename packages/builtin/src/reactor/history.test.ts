import { expect, it } from "vitest";
import { Execution, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { toRecord } from "@asterism-app/runtime/plugins/records.ts";
import { agentSource, call as tool, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import { savedTimeline } from "../agent/conversation/timeline.ts";
import type { NewNode } from "@asterism-app/runtime/shared/session.ts";
import { RunEnded } from "./contract.ts";
import { historyFixture } from "../shared/history-fixture.ts";
import { daysBefore, indexRuns, observeRuns, recentTools, runSummary, summarySelection } from "./history.ts";

const input = message("r", "Review this change", true, {
  kind: "event", resource: { sessionId: "s", id: "repo", kind: "example/github" }, name: "Repository",
});
const end = event(RunEnded.id, { reason: "completed", error: null });
const completion = { usage: null, finishReason: "stop", rawFinishReason: null, providerResponseId: null };
const toolInput = Execution.schema.parse(tool("r", "tools", 1, "read", { outcome: null }).data).block;
const pending = { ...event(ToolExecution.id, { input: toolInput, output: null }), pending: true };
const settled = { ...event(ToolExecution.id, { input: toolInput, output: { kind: "succeeded", data: null, model: [] } }), pending: false };

function preview(...nodes: NewNode[]) {
  const records = nodes.map((value, i) => toRecord(node(String(i), i ? String(i - 1) : null, { group: "run", ...value }), i + 1));
  const selection = summarySelection(indexRuns(records).get("run")!);
  return { key: selection.key, records: records.filter(record => selection.ids.includes(record.id)) };
}

it("shows only the last usable body in model order, even with trailing reasoning", () => {
  const { records } = preview(input,
    text("r", "final", 1, "Reviewed and approved"),
    text("r", "final", 0, "Review complete"),
    text("r", "final", 2, " \n"),
    text("r", "final", 3, "Discarded", { phantom: true }),
    thinking("r", "final", 4, "Reasoning", { phantom: true, completion }), end);
  expect(runSummary(records).text).toBe("Reviewed and approved");
});

it("shows a run failure without a response, but does not repeat a failed response's diagnostic", () => {
  const failed = event(RunEnded.id, { reason: "failed", error: "Service unavailable" }, { source: agentSource("r") });
  const partial = text("r", "attempt", 0, "Partial", { complete: false, completion: { ...completion,
    termination: { reason: "failed", origin: "model", code: "provider_error", message: "Request failed",
      details: { message: "Service unavailable" }, retryable: false } } });
  const notices = (...attempts: NewNode[]) => {
    const { records } = preview(input, ...attempts, failed);
    return savedTimeline(records, "r", false, runSummary(records).feedback, { group: "run" }).items.filter(item => item.kind === "notice");
  };
  expect(notices()).toMatchObject([{ level: "error", message: "Service unavailable" }]);
  expect(notices(partial)).toMatchObject([{ message: "Request failed", details: { message: "Service unavailable" } }]);
});

it("does not present text from a tool response as the run's final account", () => {
  const { records } = preview(input, text("r", "tools", 0, "Checking the logs"),
    tool("r", "tools", 1, "inspect", { completion }), end);
  expect(runSummary(records).text).toBe("Review this change");
});

it("keeps the input when the last response has no body instead of borrowing tool progress or a prior attempt", () => {
  const { records } = preview(input,
    text("r", "tools", 0, "Checking"), settled,
    text("r", "retry", 0, "Earlier attempt"), thinking("r", "final", 0), end);
  expect(runSummary(records).text).toBe("Review this change");
});

it("refreshes a run on tool completion and ending, not on another run's input", () => {
  const progress = text("r", "tools", 0, "Checking");
  const active = preview(input, progress, settled);
  expect(preview(input, progress, pending).key).not.toBe(active.key);
  const finished = preview(input, progress, settled, end);
  expect(finished.key).not.toBe(active.key);
  expect(runSummary(finished.records).text).toBe("Review this change");
  expect(preview(input, progress, settled, end, { ...input, group: "other" }).key).toBe(finished.key);
});

const call = (name: string, implementation: string | null = null) => ({ name, implementation });

it("observes an earlier run's tool completion without rebuilding the other run's detail", () => {
  const a = node("a", null, { ...input, group: "a" });
  const b = node("b", "tool", { ...input, group: "b" });
  const operation = (value: NewNode) => node("tool", "a", { ...value, source: agentSource("r"), group: "a" });
  const before = historyFixture([a, operation(pending), b]).remote;
  const after = historyFixture([a, operation(settled), b]).remote;
  const list = observeRuns(null, before, "r", null)!;
  const detail = observeRuns(null, before, "r", "b")!;
  const next = observeRuns(list, after, "r", null)!;
  expect(next.runs.get("a")!.tools[0]!.pending).toBe(false);
  expect(observeRuns(detail, after, "r", "b")).toBe(detail);
  const other = node("other", "b", { ...input, source: agentSource("other"), group: "a" });
  expect(observeRuns(next, historyFixture([a, operation(settled), b, other]).remote, "r", null)).toBe(next);
});

it("retains a selected run across interleaved inputs but observes its ending and removal from the path", () => {
  const a = node("a", null, { ...input, group: "a" });
  const b = node("b", "a", { ...input, group: "b" });
  const finish = node("end", "b", { ...end, source: agentSource("r"), group: "a" });
  const detail = observeRuns(null, historyFixture([a]).remote, "r", "a")!;
  expect(observeRuns(detail, historyFixture([a, b]).remote, "r", "a")).toBe(detail);
  const finished = observeRuns(detail, historyFixture([a, b, finish]).remote, "r", "a")!;
  expect(finished.runs.get("a")?.end?.id).toBe("end");
  const branch = historyFixture([node("fork", null, { ...input, group: "b" })]).remote;
  expect(observeRuns(finished, branch, "r", "a")!.runs.has("a")).toBe(false);
});

it("moves a repeated tool to the front and counts hidden distinct tools rather than calls", () => {
  const { shown, hidden } = recentTools([call("read"), call("grep"), call("exec"), call("read"), call("write"), call("write")], 3);
  expect(shown.map(tool => tool.call.name)).toEqual(["write", "read", "exec"]);
  expect(hidden).toBe(1);
});

it("distinguishes one tool name bound to different implementations", () => {
  const { all } = recentTools([call("read", "a/directory.read"), call("read", "b/note.read"), call("read", "a/directory.read")], 3);
  expect(all.map(tool => tool.call.implementation)).toEqual(["a/directory.read", "b/note.read"]);
});

it("counts calendar days in local time instead of elapsed 24-hour periods", () => {
  const now = new Date(2026, 0, 1, 0, 30).getTime();
  expect(daysBefore(new Date(2025, 11, 31, 23, 50).getTime(), now)).toBe(1);
  expect(daysBefore(new Date(2026, 0, 1, 0, 1).getTime(), now)).toBe(0);
  expect(daysBefore(new Date(2025, 11, 30, 0, 40).getTime(), now)).toBe(2);
});
