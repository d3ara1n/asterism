import { z } from "zod";
import { pluginMarketplaceUrl } from "./application.ts";

const packageName = z.string().regex(/^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/);
const translations = z.record(z.string(), z.string().min(1)).refine(values => Object.keys(values).length > 0);
const optionalHttpUrl = z.url({ protocol: /^https?$/ }).optional();

export const marketplaceLinksSchema = z.object({
  homepage: optionalHttpUrl,
  repository: optionalHttpUrl,
  bugs: optionalHttpUrl,
});
export type MarketplaceLinks = z.infer<typeof marketplaceLinksSchema>;

export const marketplaceListingSchema = z.object({
  name: packageName,
  id: z.string().min(1),
  title: translations,
  description: translations,
  author: z.string().optional(),
  keywords: z.array(z.string()),
  registeredAt: z.iso.datetime(),
  version: z.string().min(1).optional(),
  publishedAt: z.iso.datetime().optional(),
  license: z.string().min(1).optional(),
  icon: z.string().min(1).optional(),
  links: marketplaceLinksSchema.optional(),
  peers: z.record(z.string(), z.string()).optional(),
  weeklyDownloads: z.number().int().nonnegative().optional(),
  stars: z.number().int().nonnegative().optional(),
});
export type Listing = z.infer<typeof marketplaceListingSchema>;

export const marketplaceIndex = z.object({
  plugins: z.array(marketplaceListingSchema),
  metricsUpdatedAt: z.iso.datetime().optional(),
});

export const packageReleaseSchema = z.object({
  version: z.string().min(1),
  publishedAt: z.string().nullable(),
  deprecated: z.string().nullable(),
  tags: z.array(z.string()),
});
export type PackageRelease = z.infer<typeof packageReleaseSchema>;

export const packageDetailSchema = z.object({
  name: packageName,
  latest: z.string().nullable(),
  publishedAt: z.string().nullable(),
  weeklyDownloads: z.number().int().nonnegative().nullable(),
  license: z.string().nullable(),
  links: marketplaceLinksSchema,
  peers: z.record(z.string(), z.string()),
  unpackedSize: z.number().int().nonnegative().nullable(),
  fileCount: z.number().int().nonnegative().nullable(),
  distTags: z.record(z.string(), z.string()),
  releases: z.array(packageReleaseSchema),
  readme: z.string().nullable(),
  fetchedAt: z.number(),
});
export type PackageDetail = z.infer<typeof packageDetailSchema>;

export const marketplaceQuery = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cached") }),
  z.object({ type: z.literal("refresh") }),
  z.object({ type: z.literal("detail"), name: packageName, refresh: z.boolean().optional() }),
]);
export type MarketplaceQuery = z.infer<typeof marketplaceQuery>;

export type MarketplaceResult =
  | { ok: true; kind: "catalog"; plugins: Listing[] | null; fresh: boolean; checkedAt: number | null; metricsUpdatedAt: string | null }
  | { ok: true; kind: "detail"; detail: PackageDetail; stale: boolean; fresh: boolean }
  | { ok: false; error: { code: string; message: string } };

/** Resolve a catalog icon reference (relative path on the marketplace host or absolute HTTP(S) URL). */
export function resolveListingIconUrl(icon: string | undefined): string | null {
  if (!icon) return null;
  try {
    const url = new URL(icon, pluginMarketplaceUrl);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return null;
  }
  return null;
}
