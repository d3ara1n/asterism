import { createHash } from "node:crypto";
import { agentChangeReportType, AgentToolReport, type AgentChangeReport, type TextChange } from "@asterism-app/builtin-api/contracts";
import { present } from "@asterism-app/sdk/contracts";

function endpoint(location: string, text: string | null): AgentChangeReport["before"] {
  return text === null ? null : { location, digest: createHash("sha256").update(text, "utf8").digest("hex") };
}

/** The result keeps its diff for the tool view; a confirmed change also reports the patch for the Agent's turn history. */
export function textChangeResult<T extends TextChange>(data: T, location: string, before: string | null, after: string) {
  return { kind: "succeeded" as const, data, ...(before !== after && {
    reports: [present(AgentToolReport, {
      type: agentChangeReportType,
      before: endpoint(location, before), after: endpoint(location, after), patch: { format: "unified", text: data.diff },
    })],
  }) };
}
