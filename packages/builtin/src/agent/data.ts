import { z } from "zod";
import { defineAction, defineCall, modelInputPartSchema } from "@asterism-app/sdk/contracts";
import { Agent, builtin, agentSelectionSchema } from "@asterism-app/builtin-api/contracts";
import { agentExecutionStateSchema } from "./state.ts";
import { agentDraftSchema } from "./drafts-contract.ts";
import { recentToolSchema, taskResultSchema, conversationFeedbackSchema, agentActivitySchema } from "./feedback.ts";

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
export const ReadAgentAttachment = defineCall(builtin.name("agent.read-attachment"), {
  scope: "object",
  input: z.strictObject({ record: z.number().int().positive(), part: z.number().int().positive() }),
  output: modelInputPartSchema.options[1].nullable(),
});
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
export const PredictAgentInput = defineAction(Agent, {
  id: builtin.name("agent.predict-input"), schema: z.strictObject({ replyId: z.string() }),
});
export const SummarizeIslandNotice = defineCall(builtin.name("agent.summarize-island-notice"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.null(),
});
const predictionSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("idle"), replyId: z.string() }),
  z.strictObject({ status: z.literal("generating"), replyId: z.string() }),
  z.strictObject({ status: z.literal("ready"), replyId: z.string(), text: z.string() }),
]).nullable();
export type InputPrediction = z.infer<typeof predictionSchema>;

export const AgentView = builtin.data("agent.card", z.strictObject({
  agentId: z.string(),
  selection: agentSelectionSchema.nullable(),
  executionState: agentExecutionStateSchema,
  executionStartedAt: z.number().nullable(),
  prediction: predictionSchema,
  lastTask: taskResultSchema.nullable(),
  recentTool: recentToolSchema.nullable(),
  islandSummaries: z.strictObject({ result: z.string().nullable(), tools: z.record(z.string(), z.string()) }),
  drafts: z.array(agentDraftSchema),
  feedback: z.array(conversationFeedbackSchema),
  manualThrough: z.string().nullable(),
  activity: agentActivitySchema.nullable().default(null),
}));
