import { z } from "zod";
import { defineCall } from "@asterism-app/sdk/contracts";
import { agentSelectionSchema, agentUnattendedSchema, builtin } from "@asterism-app/builtin-api/contracts";
import { agentExecutionStateSchema } from "./state.ts";
import { agentDraftSchema } from "./drafts-contract.ts";
import { inlineFeedbackSchema, maintenanceActivitySchema, agentActivitySchema } from "./feedback.ts";

export const AgentSelection = builtin.data("agent.selection", z.object({
  selection: agentSelectionSchema,
}));
/** Fixed at creation and never edited by an action, so a later ConfigureAgent cannot restore attended execution. */
export const AgentUnattended = builtin.data("agent.unattended", agentUnattendedSchema);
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
export const ReadAgentProfiles = defineCall(builtin.name("agent.profiles"), {
  scope: "plugin",
  input: z.strictObject({ sessionId: z.string().min(1), name: z.string().min(1) }),
  output: z.array(agentProfileSchema),
});
export const AttachAgentDirectories = defineCall(builtin.name("agent.attach-directories"), {
  scope: "object",
  input: z.strictObject({ paths: z.array(z.string().trim().min(1)).min(1).max(20) }),
  output: z.strictObject({
    created: z.number().int().nonnegative(),
    linked: z.number().int().nonnegative(),
    alreadyLinked: z.number().int().nonnegative(),
  }),
});
export const AgentView = builtin.data("agent.card", z.strictObject({
  agentId: z.string(),
  selection: agentSelectionSchema.nullable(),
  executionState: agentExecutionStateSchema,
  executionStartedAt: z.number().nullable(),
  drafts: z.array(agentDraftSchema),
  feedback: z.array(inlineFeedbackSchema),
  maintenance: z.array(maintenanceActivitySchema),
  activity: agentActivitySchema.nullable().default(null),
}));
