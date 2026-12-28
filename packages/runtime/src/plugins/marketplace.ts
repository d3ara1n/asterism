import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { marketplaceIndex, marketplaceQuery, type MarketplaceResult, type PackageStats } from "../shared/marketplace.ts";
import { pluginMarketplaceUrl } from "../shared/application.ts";

const cacheSchema = marketplaceIndex.extend({ etag: z.string().nullable(), checkedAt: z.number() });
type Cache = z.infer<typeof cacheSchema>;
const hour = 3_600_000;

async function npmJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, redirect: "error" });
  if (!response.ok) throw new Error(`npm: HTTP ${response.status}`);
  return response.json();
}

// Download counts can be absent for newly published packages. Neither metric gates discovery.
async function packageStats(name: string, signal: AbortSignal): Promise<PackageStats> {
  const [tags, downloads] = await Promise.allSettled([
    npmJson(`https://registry.npmjs.org/-/package/${name}/dist-tags`, signal)
      .then(data => z.object({ latest: z.string() }).parse(data).latest),
    npmJson(`https://api.npmjs.org/downloads/point/last-week/${name}`, signal)
      .then(data => z.object({ downloads: z.number().int().nonnegative() }).parse(data).downloads),
  ]);
  return { latest: tags.status === "fulfilled" ? tags.value : null, weekly: downloads.status === "fulfilled" ? downloads.value : null };
}

/** A disposable catalog cache, independent of the installed selection and startup. */
export class Marketplace {
  private readonly file: string;
  private readonly lifetime = new AbortController();
  private cache?: Promise<Cache | null>;
  private refreshing?: Promise<Cache>;

  constructor(file: string) { this.file = file; }
  close() { this.lifetime.abort(); }

  private async load(): Promise<Cache | null> {
    try { return cacheSchema.parse(JSON.parse(await readFile(this.file, "utf8"))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Marketplace cache unavailable.", error);
      return null;
    }
  }

  private async refresh(previous: Cache | null): Promise<Cache> {
    const response = await fetch(pluginMarketplaceUrl, {
      signal: this.lifetime.signal, redirect: "error",
      headers: previous?.etag ? { "If-None-Match": previous.etag } : {},
    });
    let next: Cache;
    if (response.status === 304 && previous) next = { ...previous, checkedAt: Date.now() };
    else {
      if (!response.ok) throw new Error(`Marketplace: HTTP ${response.status}`);
      next = { ...marketplaceIndex.parse(await response.json()), etag: response.headers.get("etag"), checkedAt: Date.now() };
    }
    this.cache = Promise.resolve(next);
    try { await writeFile(this.file, JSON.stringify(next)); }
    catch (error) { console.warn("Could not cache the marketplace index.", error); }
    return next;
  }

  async execute(input: unknown): Promise<MarketplaceResult> {
    const query = marketplaceQuery.parse(input);
    if (query.type === "readme" || query.type === "stats") {
      const name = encodeURIComponent(query.name);
      if (query.type === "stats") return { ok: true, kind: "stats", stats: await packageStats(name, this.lifetime.signal) };
      const data = await npmJson(`https://registry.npmjs.org/${name}`, this.lifetime.signal);
      const { readme } = z.object({ readme: z.string().nullish() }).parse(data);
      return { ok: true, kind: "readme", readme: readme?.trim() || null };
    }
    let cache = await (this.cache ??= this.load());
    if (query.type === "refresh") {
      cache = await (this.refreshing ??= this.refresh(cache).finally(() => { this.refreshing = undefined; }));
    }
    return { ok: true, kind: "catalog", plugins: cache?.plugins ?? null, fresh: !!cache && Date.now() - cache.checkedAt < hour };
  }
}
