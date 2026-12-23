import type { SessionRecord, Usage } from "@asterism-app/sdk/contracts";
import { AgentInputMessage } from "@asterism-app/builtin-api/contracts";
import { diagnosticRecords, type DiagnosticRequest } from "../diagnostics/history.ts";
import { performanceOverview } from "../diagnostics/performance.ts";
import { cacheUsage } from "../diagnostics/usage.ts";
import { projectTurnState } from "../state-projection.ts";
import { belongsToConversation } from "./history-window.ts";
import { turnReports, type TurnReports } from "./turn-reports.ts";

export const usageFields = ["input", "output", "cacheRead", "cacheWrite", "reasoning"] as const satisfies readonly (keyof Usage)[];

/** Calculates turn summaries from saved requests without writing history. */
function summarizeRequests(requests: readonly DiagnosticRequest[]) {
  const usage = Object.fromEntries(usageFields.map(field => {
    const reported = requests.flatMap(request => {
      const value = request.completion?.usage?.[field];
      return value == null ? [] : [value];
    });
    return [field, { value: reported.length ? reported.reduce((sum, value) => sum + value, 0) : null, count: reported.length }];
  })) as Record<typeof usageFields[number], { value: number | null; count: number }>;
  // Count each settled call, including failures, but not unfinished tool input.
  const toolCalls = requests.reduce((total, request) =>
    total + request.blocks.filter(({ block }) => block.kind === "toolcall" && block.outcome !== null).length, 0);
  return { count: requests.length, toolCalls, cache: cacheUsage(requests), usage, performance: performanceOverview(requests) };
}
export type TurnMetricsData = ReturnType<typeof summarizeRequests>;
export interface TurnMeasurement extends TurnReports {
  inputId: string;
  nextInputId: string | null;
  incomplete: boolean;
  metrics: TurnMetricsData;
  replyMarkdown: string | null;
  replyCreatedAt: string | null;
  /** Recorded identity of the model that produced the final reply. */
  replyModel: Pick<DiagnosticRequest, "model" | "modelScope"> | null;
}

/** Consecutive input in a batch and steer messages belong to the same turn. */
export function turnMetrics(records: readonly SessionRecord[], source: string, group: string | null = null): TurnMeasurement[] {
  const path = records.filter(record => belongsToConversation(record, source, group));
  const starts = path.flatMap((record, index) => {
    const message = AgentInputMessage.decode(record);
    return message?.status === "known" && message.data.startsTurn ? [{ record, index }] : [];
  });
  const requests = diagnosticRecords(path, new Set(path.map(record => record.id)), source).requests.filter(request => request.kind === "response");
  return starts.flatMap((start, index) => {
    const next = starts[index + 1];
    const current = requests.filter(request => request.sequence > start.record.sequence && (!next || request.sequence < next.record.sequence));
    if (!current.length) return [];
    const turn = path.slice(start.index, next?.index);
    const incomplete = projectTurnState(turn, source) !== "completed";
    // Copy only the final reply, not earlier progress or partial output.
    const final = current[0]!;
    const reply = !incomplete ? final.blocks.flatMap(({ block }) =>
      block.kind === "text" ? [block.text] : []).join("\n\n") : null;
    return [{
      inputId: start.record.id, nextInputId: next?.record.id ?? null,
      incomplete,
      metrics: summarizeRequests(current),
      ...turnReports(current.flatMap(request => request.blocks)),
      replyMarkdown: reply,
      // Blocks are ordered by ordinal; the terminal record timestamps the final response, not an intermediate request or later input.
      replyCreatedAt: incomplete ? null : final.blocks.at(-1)!.record.createdAt,
      replyModel: incomplete ? null : { model: final.model, modelScope: final.modelScope },
    }];
  });
}
