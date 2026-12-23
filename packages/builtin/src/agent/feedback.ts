import { z } from "zod";
import { errorDetailsSchema, type ModelRunEvent } from "@asterism-app/sdk/contracts";

/** The level describes the individual notice, independently of the turn's outcome. */
const agentFeedbackSchema = z.strictObject({
  level: z.enum(["error", "warning", "info"]),
  origin: z.enum(["model", "software"]), code: z.string(), message: z.string(),
  details: errorDetailsSchema.optional(),
  responseId: z.string().optional(),
  omittedFiles: z.array(z.string()).optional(),
});
export type AgentFeedback = z.infer<typeof agentFeedbackSchema>;
/** Run summaries can supply an error without establishing a model or software origin. */
const inlineFeedbackSchema = agentFeedbackSchema.partial({ origin: true }).extend({ id: z.string(), afterNodeId: z.string().nullable() });
export type InlineFeedback = z.infer<typeof inlineFeedbackSchema>;

/** The transport failure starts HTTP fallback. Retry eligibility alone says nothing about a fallback. */
export function diagnosticFeedback(diagnostic: Omit<Extract<ModelRunEvent, { type: "diagnostic" }>, "type">): AgentFeedback {
  const { origin, code, message, details, responseId, omittedFiles } = diagnostic;
  const level = origin === "model" && code === "websocket_transport" ? "warning" : diagnostic.level;
  return { level, origin, code, message,
    ...(details && { details }), ...(responseId && { responseId }),
    ...(omittedFiles && { omittedFiles: [...omittedFiles] }) };
}

/** The last committed call within a running turn, without its potentially large arguments or result. */
export const recentToolSchema = z.strictObject({
  responseId: z.string(), ordinal: z.number(), name: z.string(), implementation: z.string().nullable(),
});
export type RecentTool = z.infer<typeof recentToolSchema>;

export const taskResultSchema = z.strictObject({
  operation: z.enum(["conversation", "compaction"]),
  reason: z.enum(["completed", "failed", "limited", "cancelled"]),
});
export type TaskResult = z.infer<typeof taskResultSchema>;

export const maintenanceOperationSchema = z.enum(["pruning", "compaction"]);
export type MaintenanceOperation = z.infer<typeof maintenanceOperationSchema>;
/** A persistent maintenance record takes over on success. */
const maintenanceActivitySchema = z.strictObject({
  operation: maintenanceOperationSchema,
  id: z.string(), afterNodeId: z.string().nullable(),
  status: z.enum(["running", "fallback", "failed", "cancelled"]),
  details: errorDetailsSchema.optional(),
});
export type MaintenanceActivity = z.infer<typeof maintenanceActivitySchema>;
export type MaintenanceOutcome = Exclude<MaintenanceActivity["status"], "running"> | "completed";

export const conversationFeedbackSchema = z.union([inlineFeedbackSchema, maintenanceActivitySchema]);
export type ConversationFeedback = z.infer<typeof conversationFeedbackSchema>;

export function runningMaintenance(feedback: readonly ConversationFeedback[]) {
  return feedback.findLast((entry): entry is MaintenanceActivity => "operation" in entry && entry.status === "running")?.operation;
}

export function maintenanceFailureCode(operation: MaintenanceOperation) {
  return operation === "pruning" ? "context_pruning_failed" : "context_compaction_failed";
}

/** Live retry state; resumeAt is set while waiting and null once the retried request is running. */
export const agentActivitySchema = z.strictObject({
  attempt: z.number().int().positive(), max: z.number().int().positive(), resumeAt: z.number().nullable(),
});
export type AgentActivity = z.infer<typeof agentActivitySchema>;

/** Model adapters explicitly mark the source; other local exceptions are software processing failures. */
export function feedbackOrigin(error: unknown): AgentFeedback["origin"] {
  return error && typeof error === "object" && "origin" in error && error.origin === "model" ? "model" : "software";
}
