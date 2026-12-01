import { createHash } from "node:crypto";
import { applyPatch, createTwoFilesPatch } from "diff";
import { describe, expect, it } from "vitest";
import { AgentInputMessage, agentChangeReportType, agentReportToModel, agentScheduledReportType, agentSentReportType, decodeExecution,
  reportedTextChangeSchema, textChangeDiff, ToolExecution, type AgentChangeReport, type ReportedTextChange } from "@asterism-app/builtin-api/contracts";
import type { Json, SessionRecord, ToolOutcome } from "@asterism-app/sdk/contracts";
import { editToModel, textChange } from "../shared/text.ts";
import { reportTextChange, reportedModelChange } from "../shared/text-report.ts";
import { composeChangePatches } from "./conversation/compose-change-patches.ts";
import { savedTimeline } from "./conversation/timeline.ts";
import { turnReports } from "./conversation/turn-reports.ts";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const report = (before: string | null, after: string | null, path = "file.txt", to = path): AgentChangeReport => ({
  type: agentChangeReportType,
  before: before === null ? null : { location: path, digest: digest(before) },
  after: after === null ? null : { location: to, digest: digest(after) },
  patch: { format: "unified", text: createTwoFilesPatch(path, to, before ?? "", after ?? "", "", "", { context: 0 }) },
});
const source = { plugin: "asterism.builtin", resource: { sessionId: "session", kind: "agent", id: "agent" } };
const record = (sequence: number, contract: { id: string }, data: SessionRecord["data"]): SessionRecord => ({
  id: String(sequence), sequence, sessionId: "session", parentId: sequence > 1 ? String(sequence - 1) : null,
  source, contract: { id: contract.id }, data, createdAt: "2026-11-22T00:00:00.000Z", context: null,
});
const directory = (id: string) => ({ id, kind: "directory", title: id });
function tool(sequence: number, reports: Json[], target = directory("dir"), kind: "succeeded" | "partial" | "unknown" = "succeeded") {
  const outcome: ToolOutcome = {
    kind, data: { agentReports: reports }, resource: target, implementation: { id: "external.edit" },
    model: [{ kind: "text", text: "Tool result." }],
    ...(kind === "succeeded" ? {} : { message: "Interrupted." }),
  } as ToolOutcome;
  return record(sequence, ToolExecution, ToolExecution.schema.parse({
    input: { kind: "toolcall", responseId: `response-${sequence}`, ordinal: 0, source: { model: "model", adapter: "adapter", scope: "scope" },
      requestParentId: null, continuation: null, callId: String(sequence), name: "external-edit",
      draft: null, input: { kind: "structured", value: {} }, completion: null, complete: false, phantom: false, outcome: null },
    output: outcome,
  }));
}

const summarize = (records: SessionRecord[]) => turnReports(records.map(record => {
  const decoded = decodeExecution(record);
  if (decoded?.status !== "known") throw new Error("Invalid tool fixture.");
  return { record, block: decoded.data.block };
})).changes;

describe("historical turn changes", () => {
  it("stores one patch for history and preserves the model receipt without sending the patch", () => {
    const initial = "old line\nuntouched\n", final = "new line\nuntouched\n";
    const original = textChange(initial, final, "note", [0]);
    const data = reportedTextChangeSchema.parse(reportTextChange(original, "", initial, final));
    expect(textChangeDiff(data)).toBe(original.diff);
    expect(textChangeDiff(reportedTextChangeSchema.parse(original))).toBe(original.diff);
    expect(agentReportToModel<ReportedTextChange>()(data)).not.toContain("old line");
    expect(agentReportToModel<ReportedTextChange>((base, reports) => editToModel(reportedModelChange(base, reports)))(data))
      .toBe(editToModel(original));
  });

  it("cancels a same-location inverse without counting it against other edits", () => {
    const result = summarize([
      tool(1, [report("B\n", "A\n"), report("B\nkeep\nD\n", "A\nkeep\nD\n", "another")]),
      tool(2, [report("A\n", "B\n"), report("A\nkeep\nD\n", "A\nkeep\nC\n", "another")]),
    ]);
    expect(result).toMatchObject({ files: 1, added: 2, removed: 2, partial: false });
    expect(result?.groups[0]?.files[0]?.after?.location).toBe("another");
  });

  it("maps shifted coordinates and preserves CRLF and missing final newlines in the replayable net patch", () => {
    const initial = "B\r\nkeep\r\nD";
    const middle = "one\r\nA\r\nkeep\r\nD";
    const final = "one\r\nA\r\nkeep\r\nC\r\n";
    const net = composeChangePatches([report(initial, middle), report(middle, final)]);
    expect(net).toMatchObject({ added: 3, removed: 2 });
    expect(applyPatch(initial, net!.text)).toBe(final);
  });

  it("crosses deletion and recreation without retaining the original file's unknown tail", () => {
    const initial = "A\nB\n";
    const middle = "A\nX\nB\n";
    const final = "A\nC\n";
    const net = composeChangePatches([report(initial, middle), report(middle, null), report(null, final)]);
    expect(net).toMatchObject({ added: 1, removed: 1 });
    expect(applyPatch(initial, net!.text)).toBe(final);
  });

  it("keeps independent resource identities and excludes unconfirmed writes from complete or partial totals", () => {
    const result = summarize([
      tool(1, [report("B\n", "A\n")]),
      tool(2, [report("D\n", "C\n")], directory("other"), "partial"),
      tool(3, [report("C\n", "E\n")], directory("other"), "unknown"),
      tool(4, [{ ...report("A\n", "F\n"), resource: { ref: { ...directory("dir"), sessionId: "session" }, title: "Different saved title" } }], directory("other")),
    ]);
    expect(result).toMatchObject({ files: 2, added: 2, removed: 2, partial: false });
    expect(result?.groups.map(group => [group.resource.title, group.files.length])).toEqual([["dir", 1], ["other", 1]]);
  });

  it("retains recorded steps when intervening unreported content makes a net diff unsafe", () => {
    const result = summarize([tool(1, [report("B\n", "A\n")]), tool(2, [report("E\n", "F\n")])]);
    expect(result).toMatchObject({ files: 1, added: 0, removed: 0, partial: true });
    expect(result?.groups[0]?.files[0]).toMatchObject({ net: null, steps: [{ format: "unified" }, { format: "unified" }] });
  });

  it("keeps a rename or empty creation, but omits a file created and deleted within the turn", () => {
    const result = summarize([
      tool(1, [report("text\n", "text\n", "old", "new"), report(null, "", "empty"), report(null, "text\n", "temp")]),
      tool(2, [report("text\n", null, "temp")]),
    ]);
    expect(result).toMatchObject({ files: 2, added: 0, removed: 0, partial: false });
    expect(result?.groups[0]?.files.map(file => [file.before?.location, file.after?.location])).toEqual([["old", "new"], [undefined, "empty"]]);
  });

  it("derives separate footers from finalized calls across real turn boundaries", () => {
    const input = (sequence: number, startsTurn: boolean) => record(sequence, AgentInputMessage, {
      startsTurn, sender: { kind: "user" }, parts: [{ kind: "text", text: "Edit" }],
    });
    const history = [input(1, true), tool(2, [report("B\n", "A\n")]), input(3, false),
      tool(4, [report("A\n", "A\nC\n")]), input(5, true), tool(6, [report("D\n", "E\n")])];
    const projected = savedTimeline(history, "agent", false);
    expect(projected.items.find(item => item.kind === "turn-metrics")).toMatchObject({ inputId: "1", changes: { added: 2, removed: 1 } });
    expect(projected.tail).toMatchObject({ inputId: "5", changes: { added: 1, removed: 1 } });
  });
});

it("keeps confirmed sends and scheduled triggers on their own turn, including partial receipts but not uncertain outcomes", () => {
  const input = (sequence: number) => record(sequence, AgentInputMessage, {
    startsTurn: true, sender: { kind: "user" }, parts: [{ kind: "text", text: "Send and schedule" }],
  });
  const chat = { id: "chat", kind: "chat", title: "Project" };
  const timer = { id: "timer", kind: "timer", title: "Follow-up" };
  const scheduled = { type: agentScheduledReportType, nextAt: Date.parse("2026-12-01T01:00:00Z"), message: "Review" };
  const history = [input(1),
    tool(2, [{ type: agentSentReportType, messageId: "accepted" }, { type: agentScheduledReportType, nextAt: null }], chat, "partial"),
    tool(3, [{ type: agentSentReportType, messageId: "unconfirmed" }], chat, "unknown"),
    input(4), tool(5, [scheduled], timer)];
  const timeline = savedTimeline(history, "agent", false);
  expect(timeline.items.find(item => item.kind === "turn-metrics")).toMatchObject({
    inputId: "1", scheduled: [], sent: [{ resource: { ref: { sessionId: "session", id: "chat", kind: "chat" }, title: "Project" },
      messageId: "accepted", partial: true }],
  });
  expect(timeline.tail).toMatchObject({
    inputId: "4", sent: [], scheduled: [{ resource: { title: "Follow-up" }, nextAt: scheduled.nextAt, message: "Review" }],
  });
});
