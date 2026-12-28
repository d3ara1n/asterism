import { z } from "zod";
import { modelInputPartSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const contextRecallArgs = z.strictObject({
  record: z.number().int().positive().describe("Record sequence from a removed-attachment envelope in this request."),
  part: z.number().int().positive().describe("One-based file part position from the same envelope."),
}).describe("Select one omitted file by its record and part positions.");
export const ContextRecallResult = builtin.data("agent.attachment-recall",
  contextRecallArgs.extend({ attachment: modelInputPartSchema.options[1] })
    .describe("The recorded file part of one omitted attachment."));
export type ContextRecallData = z.infer<typeof ContextRecallResult.schema>;
