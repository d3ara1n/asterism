import { officialPluginScope } from "@asterism-app/runtime/shared/application";
import { matchLocale } from "@asterism-app/runtime/shared/i18n";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";

export function official(name: string) {
  return name.startsWith(`${officialPluginScope}/`);
}

export function localized(values: Record<string, string>, locale: string): string {
  const match = matchLocale(locale, Object.keys(values));
  return match ? values[match]! : values.en ?? Object.values(values)[0]!;
}

export function localPackage(listing: Listing, plugins: PluginEntry[]) {
  // A directory copy can already occupy this plugin ID. Never offer it an npm upgrade.
  return plugins.find(entry => entry.origin.kind === "npm" && entry.origin.name === listing.name)
    ?? plugins.find(entry => entry.id === listing.id);
}

// A publisher keyword, even "official", cannot stand in for the verified scope.
export const officialTag = Symbol("official");
export type CatalogTag = typeof officialTag | string;
export type CatalogFilter = { query: string; tags: CatalogTag[]; newest: boolean };

export function filterCatalog(plugins: Listing[], filter: CatalogFilter, locale: string) {
  const terms = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = plugins.filter(plugin => {
    if (!filter.tags.every(tag => tag === officialTag ? official(plugin.name) : plugin.keywords.includes(tag))) return false;
    if (!terms.length) return true;
    const fields = [plugin.name, plugin.id, plugin.author, ...Object.values(plugin.title),
      ...Object.values(plugin.description), ...plugin.keywords].join("\n").toLowerCase();
    return terms.every(term => fields.includes(term));
  });
  if (filter.newest) return results.sort((a, b) => Date.parse(b.registeredAt) - Date.parse(a.registeredAt));
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return results.map(plugin => ({ plugin, title: localized(plugin.title, locale) }))
    .sort((a, b) => collator.compare(a.title, b.title)).map(item => item.plugin);
}
