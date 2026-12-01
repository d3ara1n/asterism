import { createHash } from "node:crypto";
import { agentChangeReportType, type AgentChangeReport, type TextChange } from "@asterism-app/builtin-api/contracts";

function endpoint(location: string, text: string | null): AgentChangeReport["before"] {
  return text === null ? null : { location, digest: createHash("sha256").update(text, "utf8").digest("hex") };
}

/** The result keeps its diff for the tool view; a confirmed change also reports the patch for the Agent's turn history. */
export function reportTextChange<T extends TextChange>(change: T, location: string, before: string | null, after: string) {
  if (before === after) return change;
  const agentReports: AgentChangeReport[] = [{
    type: agentChangeReportType,
    before: endpoint(location, before), after: endpoint(location, after), patch: { format: "unified", text: change.diff },
  }];
  return { ...change, agentReports };
}
