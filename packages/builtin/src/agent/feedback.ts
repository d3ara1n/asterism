import { z } from "zod";
import { errorDetailsSchema } from "@asterism-app/sdk/contracts";

/**
 * Feedback inside a turn has two forms. An incident is a failure: the request or the software around it went wrong and the
 * diagnostics stay reachable. An occurrence happened without failing: content was left out, or background work ran and
 * stopped. Feedback does not determine whether the input has a final reply.
 */
export const incidentSchema = z.strictObject({
  form: z.literal("incident"),
  origin: z.enum(["model", "software"]), code: z.string(), message: z.string(),
  details: errorDetailsSchema.optional(),
  responseId: z.string().optional(),
});
export const occurrenceSchema = z.strictObject({
  form: z.literal("occurrence"),
  code: z.string(), message: z.string(),
  omittedFiles: z.array(z.string()).optional(),
});
export const agentFeedbackSchema = z.discriminatedUnion("form", [incidentSchema, occurrenceSchema]);
export type AgentFeedback = z.infer<typeof agentFeedbackSchema>;
export const inlineFeedbackSchema = z.discriminatedUnion("form", [
  incidentSchema.extend({ id: z.string(), afterNodeId: z.string().nullable() }),
  occurrenceSchema.extend({ id: z.string(), afterNodeId: z.string().nullable() }),
]);
export type InlineFeedback = z.infer<typeof inlineFeedbackSchema>;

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
export const maintenanceActivitySchema = z.strictObject({
  operation: maintenanceOperationSchema,
  id: z.string(), afterNodeId: z.string().nullable(),
  status: z.enum(["running", "failed", "cancelled"]),
  details: errorDetailsSchema.optional(),
});
export type MaintenanceActivity = z.infer<typeof maintenanceActivitySchema>;
/** Live retry state; resumeAt is set while waiting and null once the retried request is running. */
export const agentActivitySchema = z.strictObject({
  attempt: z.number().int().positive(), max: z.number().int().positive(), resumeAt: z.number().nullable(),
});
export type AgentActivity = z.infer<typeof agentActivitySchema>;

/** Model adapters explicitly mark the source; other local exceptions are software processing failures. */
export function feedbackOrigin(error: unknown): z.infer<typeof incidentSchema>["origin"] {
  return error && typeof error === "object" && "origin" in error && error.origin === "model" ? "model" : "software";
}
