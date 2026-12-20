import { z } from "zod";
import { parseModelExpression } from "@asterism-app/sdk/contracts";
import { defineTopLevelTool, type LanguageModelServices, type LanguageModelProviderUsage } from "@asterism-app/sdk/runtime";
import type { AgentServices } from "@asterism-app/builtin-api/runtime";
import { timelineUsage } from "../context/insight.ts";
import { diagnosticModel } from "../diagnostics/cost.ts";
import { GetAgentStateResult } from "./contract.ts";
import { accountBalances, accountQuotas, agentContextUsage } from "./metrics.ts";

export function createAgentStateTool(deps: {
  agents: Pick<AgentServices, "current">;
  models: Pick<LanguageModelServices, "list">;
  usage: Pick<LanguageModelProviderUsage, "query">;
}) {
  return defineTopLevelTool({
    id: GetAgentStateResult.id, name: "get_agent_state",
    description: "Read your own Agent's effective model, thinking level, role, context capacity/use, remaining account or key balances, and quota windows.",
    guidelines: [
      "The runtime identifies the calling Agent. Non-Agent callers return invalid_argument.",
      "Model, role, and thinking use the active conversation request. thinking=null uses the provider default, not off.",
      "context.max is the effective model's configured context window. context.used is its latest reported input token count, including cached input; unknown or superseded measurements are null.",
      "balance and quota read the effective provider's configured shared usage service, which can query the provider. Currency and monetary-symbol balances remain separate; balances counted in tokens or other units are excluded. Missing balances or quotas are null.",
      "quota lists plan or key allowances and short-term rate limits, distinguished by category, each with its remaining share and reset time. Rate limits read from response headers describe the latest model response.",
      "A usage query error returns partial with the other Agent information intact.",
    ],
    argsSchema: z.strictObject({}).describe("Empty parameter object; selects only the calling Agent."),
    resultSchema: GetAgentStateResult.schema, effect: "read", execution: "parallel",
    async execute(_args, { caller, signal }) {
      signal.throwIfAborted();
      const request = deps.agents.current(caller);
      if (!request) return { kind: "rejected", error: { code: "invalid_argument", message: "An active Agent request is required." } };
      const effective = request.state;
      const models = deps.models.list().map(model => ({
        providerId: model.provider, modelId: parseModelExpression(model.model)!.model, contextWindow: model.contextWindow, reference: model.model,
        compaction: model.compaction, protocol: model.protocol,
      }));
      const target = models.find(model => model.reference === effective.model);
      const usage = timelineUsage(request.timeline.snapshot());
      const context = agentContextUsage(usage, target?.contextWindow ?? null,
        usage && diagnosticModel({ model: usage.model, modelScope: usage.scope }, models)?.reference === effective.model);
      const account = await deps.usage.query(parseModelExpression(effective.model)!.provider, { signal });
      const data = { ...effective, context, balance: accountBalances(account), quota: accountQuotas(account) };
      return account.state === "error"
        ? { kind: "partial", data, message: `Account usage is unavailable (${account.error}).` }
        : { kind: "succeeded", data };
    },
  });
}
