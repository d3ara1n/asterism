import { createHash } from "node:crypto";
import { agentChangeReportType, textChangeDiff, type AgentChangeReport, type ReportedTextChange, type TextChange } from "@asterism-app/builtin-api/contracts";

function endpoint(location: string, text: string | null): AgentChangeReport["before"] {
  return text === null ? null : { location, digest: createHash("sha256").update(text, "utf8").digest("hex") };
}

/** The diff is shared by the tool card and the Agent history. */
export function reportTextChange<T extends TextChange>(change: T, location: string, before: string | null, after: string) {
  const { diff, ...data } = change;
  const agentReports: AgentChangeReport[] = before === after ? [] : [{
    type: agentChangeReportType,
    before: endpoint(location, before), after: endpoint(location, after), patch: { format: "unified", text: diff },
  }];
  return { ...data, ...(agentReports.length ? { agentReports } : {}) };
}

/** Existing model receipts still derive bounded edit anchors from the single stored patch. */
export function reportedModelChange<T extends ReportedTextChange>(data: T, agentReports: readonly AgentChangeReport[]) {
  return { ...data, diff: textChangeDiff({ ...data, agentReports }) };
}
