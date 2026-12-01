import { agentChangeReportType, agentReportSchema, agentSentReportType,
  type AgentChangeReport, type AgentReport } from "@asterism-app/builtin-api/contracts";
import type { ModelBlock, RecordInfo } from "@asterism-app/sdk/contracts";
import { sentPreview, type SentPreview } from "./sent-preview.ts";
import { turnChanges, type TurnChanges } from "./turn-changes.ts";

export type ReportResource = NonNullable<AgentReport["resource"]>;
export interface TurnSent { resource: ReportResource; recipient?: string; messageId?: string; partial: boolean; preview?: SentPreview }
export interface TurnScheduled { resource: ReportResource; nextAt: number; message: string }
export interface TurnReports {
  changes: TurnChanges | null;
  sent: readonly TurnSent[];
  scheduled: readonly TurnScheduled[];
}

/** Project confirmed facts from the saved turn branch, not from live resources or model text. */
export function turnReports(blocks: readonly { record: RecordInfo; block: ModelBlock }[]): TurnReports {
  const changes: { resource: ReportResource; report: AgentChangeReport }[] = [];
  const sent: TurnSent[] = [], scheduled: TurnScheduled[] = [];
  const calls = blocks.flatMap(({ record, block }) => block.kind === "toolcall" && block.outcome
    ? [{ record, block, outcome: block.outcome }] : []).sort((a, b) => a.record.sequence - b.record.sequence);
  for (const { record, block, outcome } of calls) {
    if (outcome.kind !== "succeeded" && outcome.kind !== "partial") continue;
    const { data, resource: target } = outcome;
    if (!data || typeof data !== "object" || !("agentReports" in data) || !Array.isArray(data.agentReports)) continue;
    for (const value of data.agentReports) {
      const parsed = agentReportSchema.safeParse(value);
      if (!parsed.success) continue;
      const report = parsed.data;
      const resource = report.resource ?? (target && {
        ref: { sessionId: record.sessionId, id: target.id, kind: target.kind }, title: target.title,
      });
      if (!resource) continue;
      if (report.type === agentChangeReportType) changes.push({ resource, report });
      else if (report.type === agentSentReportType) {
        const { recipient, messageId } = report;
        sent.push({ resource, recipient, messageId, partial: outcome.kind === "partial", preview: sentPreview(block, outcome) });
      } else {
        const { nextAt, message } = report;
        scheduled.push({ resource, nextAt, message });
      }
    }
  }
  return { changes: turnChanges(changes), sent, scheduled };
}
