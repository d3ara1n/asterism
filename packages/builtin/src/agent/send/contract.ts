import { z } from "zod";
import { defineImplementation } from "@asterism-app/sdk/contracts";
import { Agent, builtin, Reactor, Send, sendResultSchema } from "@asterism-app/builtin-api/contracts";
export { sendResultSchema, type SendResult } from "@asterism-app/builtin-api/contracts";

export const AgentSend = defineImplementation({
  ...builtin.data("agent.send", sendResultSchema), resource: Agent, tool: Send,
  targetSchema: z.null().describe("Null selects this Agent. The resource ID identifies the recipient. File references in parts are forwarded into Agent input as addresses without reading their bytes."),
  effect: "write", execution: "sequential",
});
export const ReactorSend = defineImplementation({
  ...builtin.data("reactor.send", sendResultSchema.describe("Recipient Reactor name for the accepted message. Processing proceeds independently.")),
  resource: Reactor, tool: Send,
  targetSchema: z.null().describe("Null selects this Reactor. The resource ID identifies the recipient. File references in parts are forwarded into run input as addresses without reading their bytes."),
  effect: "write", execution: "sequential",
});
