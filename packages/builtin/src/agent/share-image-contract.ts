import { z } from "zod";
import { defineCall } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

/** A remote image as a data URL, so the shared document embeds it without the renderer fetching the network. */
export const FetchShareImage = defineCall(builtin.name("share.image.fetch"), {
  scope: "plugin", input: z.strictObject({ url: z.url({ protocol: /^https?$/u }) }),
  output: z.strictObject({ dataUrl: z.string() }),
});
