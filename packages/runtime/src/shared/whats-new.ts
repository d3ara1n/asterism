import { z } from "zod";

const text = z.string().regex(/\S/);
const copy = z.strictObject({ en: text, "zh-Hans": text });
const item = z.strictObject({
  title: copy.optional(),
  description: copy,
  platforms: z.array(z.enum(["macOS", "Windows", "Linux"])).nonempty().optional(),
  highlight: z.literal(true).optional(),
});
const sections = z.array(z.strictObject({
  kind: z.enum(["features", "improvements", "fixes", "removals", "upgrade"]),
  items: z.array(item).nonempty(),
})).nonempty();

/** One document per release. Preview highlights refer to the actual entries, not a second summary. */
export const whatsNewSchema = z.discriminatedUnion("channel", [
  z.strictObject({ channel: z.literal("prerelease"), sections }),
  z.strictObject({ channel: z.literal("stable"), headline: copy, summary: copy, sections }),
]);
export type WhatsNew = z.infer<typeof whatsNewSchema>;
export type ReleaseItem = z.infer<typeof item>;
export const whatsNewAssetSchema = z.strictObject({
  version: text,
  previousTag: text.nullable(),
  content: whatsNewSchema,
});
export type WhatsNewAsset = z.infer<typeof whatsNewAssetSchema>;

export const updateEditionSchema = z.strictObject({ asset: whatsNewAssetSchema, coverUrl: z.string().nullable() });
export type UpdateEdition = z.infer<typeof updateEditionSchema>;
