import { defineRecord } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { z } from "zod";

/** A grouped timeline observes changes between its own requests, not the owner's past link events. */
export const TimelineLinks = defineRecord(builtin.name("agent.timeline-links"), {
  preview: "omit", schema: z.strictObject({ text: z.string() }),
});
