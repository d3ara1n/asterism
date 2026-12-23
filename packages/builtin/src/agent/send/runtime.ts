import { implementTool, PluginApiError } from "@asterism-app/sdk/runtime";
import { present } from "@asterism-app/sdk/contracts";
import { AgentToolReport, agentSentReportType } from "@asterism-app/builtin-api/contracts";
import { AgentSend, ReactorSend } from "./contract.ts";
import { deliverInput } from "./input.ts";

function directSend(contract: typeof AgentSend) {
  return implementTool(contract, {
    async call(_data, _target, args, { object, caller, signal, interactive }) {
      const recipient = object.snapshot();
      if (!recipient) throw new PluginApiError("not_found", "The recipient is unavailable.");
      await deliverInput(object.session, object.ref, {
        parts: args.parts,
        sender: { kind: "agent", resource: { ...caller.ref }, name: caller.title },
      }, { signal, interactive });
      return { kind: "succeeded", data: { name: recipient.title }, reports: [present(AgentToolReport, { type: agentSentReportType })] };
    },
  });
}

export function createSendTool() { return directSend(AgentSend); }
export function createReactorSendTool() { return directSend(ReactorSend); }
