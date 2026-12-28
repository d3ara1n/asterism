import { z } from "zod";

const packageName = z.string().regex(/^@[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/);
const translations = z.record(z.string(), z.string().min(1)).refine(values => Object.keys(values).length > 0);
export const marketplaceIndex = z.object({
  plugins: z.array(z.object({
    name: packageName, id: z.string().min(1), title: translations, description: translations,
    author: z.string().optional(), keywords: z.array(z.string()), registeredAt: z.iso.datetime(),
  })),
});
export type Listing = z.infer<typeof marketplaceIndex>["plugins"][number];

export const marketplaceQuery = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cached") }),
  z.object({ type: z.literal("refresh") }),
  z.object({ type: z.literal("stats"), name: packageName }),
  z.object({ type: z.literal("readme"), name: packageName }),
]);
export type MarketplaceQuery = z.infer<typeof marketplaceQuery>;
export type PackageStats = { latest: string | null; weekly: number | null };
export type MarketplaceResult =
  | { ok: true; kind: "catalog"; plugins: Listing[] | null; fresh: boolean }
  | { ok: true; kind: "stats"; stats: PackageStats }
  | { ok: true; kind: "readme"; readme: string | null }
  | { ok: false; error: { code: string; message: string } };
