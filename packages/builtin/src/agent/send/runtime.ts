import { nanoid } from "nanoid";
import { implementTool, PluginApiError } from "@asterism-app/sdk/runtime";
import { present } from "@asterism-app/sdk/contracts";
import { AgentToolReport, agentSentReportType, SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { AgentSend } from "./contract.ts";

export function createSendTool() {
  return implementTool(AgentSend, {
    async call(_data, _target, args, { object, caller, signal, interactive }) {
      const recipient = object.snapshot();
      if (!recipient) throw new PluginApiError("not_found", "The recipient Agent is unavailable.");
      await object.session.invoke(SubmitAgentInput, object.ref, {
        submissionId: nanoid(16), mode: "steer", parts: args.parts,
        sender: { kind: "agent", resource: { ...caller.ref }, name: caller.title },
        interactive,
      }, { signal });
      return { kind: "succeeded", data: { name: recipient.title }, reports: [present(AgentToolReport, { type: agentSentReportType })] };
    },
  });
}
