import { z } from "zod";
import { defineCall } from "@asterism-app/sdk/contracts";
import { builtin, agentSelectionSchema } from "@asterism-app/builtin-api/contracts";
import { agentExecutionStateSchema } from "./state.ts";
import { agentDraftSchema } from "./drafts-contract.ts";
import { inlineFeedbackSchema, compressionActivitySchema, agentActivitySchema } from "./feedback.ts";

export const AgentSelection = builtin.data("agent.selection", z.object({
  selection: agentSelectionSchema,
}));
export const AgentSubmissions = builtin.data("agent.submissions", z.record(z.string(), z.literal(true)));
export const AgentDrafts = builtin.data("agent.drafts", z.array(agentDraftSchema));
export const agentProfileSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  role: z.strictObject({ id: z.string(), description: z.string() }).nullable(),
  model: z.string().nullable(),
  thinking: z.string().nullable(),
  state: agentExecutionStateSchema,
  linkedCount: z.number().int().nonnegative(),
});
export type AgentProfile = z.infer<typeof agentProfileSchema>;
export const ReadAgentProfile = defineCall(builtin.name("agent.profile"), {
  scope: "plugin",
  input: z.strictObject({ sessionId: z.string().min(1), agentId: z.string().min(1) }),
  output: agentProfileSchema.nullable(),
});
export const AgentView = builtin.data("agent.card", z.strictObject({
  agentId: z.string(),
  selection: agentSelectionSchema.nullable(),
  executionState: agentExecutionStateSchema,
  executionStartedAt: z.number().nullable(),
  drafts: z.array(agentDraftSchema),
  feedback: z.array(inlineFeedbackSchema),
  compressions: z.array(compressionActivitySchema),
  activity: agentActivitySchema.nullable().default(null),
}));
