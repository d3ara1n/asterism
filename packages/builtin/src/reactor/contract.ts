import { z } from "zod";
import { defineRecord } from "@asterism-app/sdk/contracts";
import { builtin, ConfigureReactor } from "@asterism-app/builtin-api/contracts";
import { agentActivitySchema, inlineFeedbackSchema, maintenanceActivitySchema } from "../agent/feedback.ts";

export const ReactorSettings = builtin.data("reactor.settings", ConfigureReactor.schema);

/** Inputs and executions are ordinary Agent records. An end belongs at the actual end of a run. */
export const RunEnded = defineRecord(builtin.name("reactor.run-ended"), {
  preview: "detail",
  schema: z.strictObject({
    reason: z.enum(["completed", "failed", "cancelled", "interrupted"]),
    error: z.string().nullable(),
  }),
});
export type RunEnd = z.infer<typeof RunEnded.schema>;

const liveRunSchema = z.strictObject({
  id: z.string(),
  startedAt: z.number().nullable(),
  feedback: z.array(inlineFeedbackSchema),
  maintenance: z.array(maintenanceActivitySchema),
  activity: agentActivitySchema.nullable(),
});
export const ReactorView = builtin.data("reactor.card", z.strictObject({
  settings: ReactorSettings.schema,
  live: z.array(liveRunSchema),
}));
export type ReactorCardData = z.infer<typeof ReactorView.schema>;
