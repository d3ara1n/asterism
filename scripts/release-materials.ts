import { readFileSync } from "node:fs";
import { join } from "node:path";
import { imageSize } from "image-size";
import { z } from "zod";
import { whatsNewSchema, type WhatsNewAsset } from "../packages/runtime/src/shared/whats-new.ts";
import { previousRelease, type ReleaseInput } from "./release-commits.ts";
import type { ReleasePlan } from "./release-version.ts";

/** Editorial comparisons stay within a channel even when a promotion shares a preview's SHA. */
export function editorialRange(input: ReleaseInput) {
  const releases = input.releases.filter(release => release.prerelease === (input.mode === "prerelease"));
  const previous = previousRelease({ ...input, releases });
  return { sourceSha: input.sourceSha, previousTag: previous?.tag ?? null, previousSha: previous?.sha ?? null };
}

const draftSchema = z.strictObject({
  sourceSha: z.string(), previousTag: z.string().nullable(), previousSha: z.string().nullable(),
  content: whatsNewSchema,
});

export function assembleWhatsNew(input: ReleaseInput, version: string, draft: unknown): WhatsNewAsset {
  const { sourceSha, previousTag, previousSha, content } = draftSchema.parse(draft);
  const range = editorialRange(input);
  if (sourceSha !== range.sourceSha || previousTag !== range.previousTag || previousSha !== range.previousSha)
    throw new Error(`The approved What's New range does not match ${JSON.stringify(range)}.`);
  if ((content.channel === "prerelease") !== (input.mode === "prerelease"))
    throw new Error("What's New must match the distribution channel.");
  if (new Set(content.sections.map(section => section.kind)).size !== content.sections.length)
    throw new Error("Group related entries into a single section per kind.");
  const highlights = content.sections.flatMap(section => section.items.filter(item => item.highlight));
  if (content.channel === "prerelease" ? highlights.length < 1 || highlights.length > 3 : highlights.length > 0)
    throw new Error("Select one to three highlights for a prerelease and none for a stable release.");
  return { version, previousTag, content };
}

export function readMaterials(input: ReleaseInput, plan: ReleasePlan) {
  const directory = join("releases", plan.version);
  const draft = JSON.parse(readFileSync(join(directory, "whats-new.json"), "utf8"));
  const asset = assembleWhatsNew(input, plan.version, draft);
  if (plan.prerelease) return { asset };
  const cover = readFileSync(join(directory, "cover.webp"));
  const { type, width, height } = imageSize(cover);
  if (type !== "webp" || width * 4 !== height * 9) throw new Error("Expected a 9:4 WebP release cover.");
  return { asset, cover };
}
