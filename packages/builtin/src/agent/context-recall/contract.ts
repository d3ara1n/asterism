import { z } from "zod";
import { modelInputPartSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

const attachmentRef = z.string().regex(/^A[1-9]\d*\.[1-9]\d*$/)
  .describe("Exact ref from a removed-attachment envelope in this request.");

export const contextRecallArgs = z.strictObject({ ref: attachmentRef }).describe("Select one omitted attachment by its reference.");
export const ContextRecallResult = builtin.data("agent.attachment-recall",
  z.strictObject({ ref: attachmentRef, attachment: modelInputPartSchema.options[1] })
    .describe("The recorded file part of one omitted attachment."));
export type ContextRecallData = z.infer<typeof ContextRecallResult.schema>;
