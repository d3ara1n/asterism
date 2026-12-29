import { gt, valid } from "semver";
import { officialPluginScope } from "@asterism-app/runtime/shared/application";
import { matchLocale } from "@asterism-app/runtime/shared/i18n";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";

export function official(name: string): boolean {
  return name.startsWith(`${officialPluginScope}/`);
}

export function localized(values: Record<string, string>, locale: string): string {
  const match = matchLocale(locale, Object.keys(values));
  return match ? values[match]! : values.en ?? Object.values(values)[0]!;
}

export function localPackage(listing: Listing, plugins: readonly PluginEntry[]): PluginEntry | undefined {
  return plugins.find(entry => entry.origin.kind === "npm" && entry.origin.name === listing.name)
    ?? plugins.find(entry => entry.id === listing.id);
}

/** An ID match opens management; only a selected copy of the same npm package can change versions. */
export function packageActions(entry: PluginEntry | undefined, name: string | null, latest?: string | null) {
  if (!entry) return { canInstallVersion: true, updateVersion: null };
  if (!entry.selection || entry.origin.kind !== "npm" || entry.origin.name !== name) {
    return { canInstallVersion: false, updateVersion: null };
  }
  const current = entry.origin.version;
  const updateVersion = latest && valid(current) && valid(latest) && gt(latest, current) ? latest : null;
  return { canInstallVersion: true, updateVersion };
}

// A publisher keyword, even "official", cannot stand in for the verified scope.
export const officialTag = Symbol("official");
export type CatalogTag = typeof officialTag | string;
export type CatalogSort = "popular" | "stars" | "updated" | "newest" | "title";

export interface CatalogFilter {
  query: string;
  tags: CatalogTag[];
  sort: CatalogSort;
}

export function extractPopularKeywords(plugins: readonly Listing[], limit = 10): string[] {
  const counts = new Map<string, number>();
  for (const plugin of plugins) {
    for (const word of plugin.keywords) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, limit)
    .map(([word]) => word);
}

function timestamp(iso: string | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function filterCatalog(
  plugins: readonly Listing[],
  filter: CatalogFilter,
  locale: string,
): Listing[] {
  const terms = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = plugins.filter(plugin => {
    if (!filter.tags.every(tag => tag === officialTag ? official(plugin.name) : plugin.keywords.includes(tag))) return false;
    if (!terms.length) return true;
    const fields = [
      plugin.name, plugin.id, plugin.author,
      ...Object.values(plugin.title),
      ...Object.values(plugin.description),
      ...plugin.keywords,
    ].join("\n").toLowerCase();
    return terms.every(term => fields.includes(term));
  });

  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const compareTitle = (a: Listing, b: Listing) => collator.compare(localized(a.title, locale), localized(b.title, locale));

  switch (filter.sort) {
    case "popular":
      return results.sort((a, b) =>
        (b.weeklyDownloads ?? -1) - (a.weeklyDownloads ?? -1)
        || (b.stars ?? -1) - (a.stars ?? -1)
        || Number(official(b.name)) - Number(official(a.name))
        || compareTitle(a, b));
    case "stars":
      return results.sort((a, b) =>
        (b.stars ?? -1) - (a.stars ?? -1)
        || (b.weeklyDownloads ?? -1) - (a.weeklyDownloads ?? -1)
        || compareTitle(a, b));
    case "updated":
      return results.sort((a, b) =>
        timestamp(b.publishedAt ?? b.registeredAt) - timestamp(a.publishedAt ?? a.registeredAt)
        || compareTitle(a, b));
    case "newest":
      return results.sort((a, b) => timestamp(b.registeredAt) - timestamp(a.registeredAt) || compareTitle(a, b));
    case "title":
    default:
      return results.sort(compareTitle);
  }
}
