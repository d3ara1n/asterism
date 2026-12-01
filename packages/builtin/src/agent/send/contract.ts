import { z } from "zod";
import { defineImplementation } from "@asterism-app/sdk/contracts";
import { Agent, agentSentReportSchema, builtin, Send, sendResultSchema, withAgentReports } from "@asterism-app/builtin-api/contracts";
export { sendResultSchema, type SendResult } from "@asterism-app/builtin-api/contracts";

export const AgentSend = defineImplementation({
  ...builtin.data("agent.send", withAgentReports(sendResultSchema, agentSentReportSchema)), resource: Agent, tool: Send,
  targetSchema: z.null().describe("Null selects this Agent. The resource ID identifies the recipient. File references in parts are forwarded into Agent input as addresses without reading their bytes."),
  effect: "write", execution: "sequential",
});
