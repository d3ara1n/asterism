import { agentChangeReportType, AgentToolReport, agentSentReportType,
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
    const { reports, resource: target } = outcome;
    if (!reports?.length) continue;
    for (const entry of reports) {
      if (entry.contract.id !== AgentToolReport.id) continue;
      const parsed = AgentToolReport.schema.safeParse(entry.data);
      if (!parsed.success) continue;
      const report = parsed.data;
      const source = entry.resource ?? target;
      const resource = report.resource ?? (source && {
        ref: { sessionId: record.sessionId, id: source.id, kind: source.kind }, title: source.title,
      });
      if (!resource) continue;
      if (report.type === agentChangeReportType) changes.push({ resource, report });
      else if (report.type === agentSentReportType) {
        const { recipient, messageId } = report;
        sent.push({
          resource, recipient, messageId,
          partial: entry.partial ?? (entry.resource === undefined && outcome.kind === "partial"),
          preview: sentPreview(block, outcome),
        });
      } else {
        const { nextAt, message } = report;
        scheduled.push({ resource, nextAt, message });
      }
    }
  }
  return { changes: turnChanges(changes), sent, scheduled };
}
