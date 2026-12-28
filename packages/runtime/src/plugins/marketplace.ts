import { readFile, writeFile } from "node:fs/promises";
import { gt, valid } from "semver";
import { z } from "zod";
import {
  marketplaceIndex,
  marketplaceQuery,
  packageDetailSchema,
  type Listing,
  type MarketplaceLinks,
  type MarketplaceResult,
  type PackageDetail,
  type PackageRelease,
} from "../shared/marketplace.ts";
import { pluginMarketplaceUrl } from "../shared/application.ts";

const catalogTtlMs = 3_600_000;
const detailTtlMs = 6 * 3_600_000;
const maxReleases = 15;

const cacheSchema = z.object({
  version: z.literal(2),
  plugins: marketplaceIndex.shape.plugins.nullable(),
  metricsUpdatedAt: z.iso.datetime().optional(),
  etag: z.string().nullable(),
  checkedAt: z.number().nullable(),
  details: z.record(z.string(), packageDetailSchema).default({}),
});
type Cache = z.infer<typeof cacheSchema>;

function emptyCache(): Cache {
  return { version: 2, plugins: null, etag: null, checkedAt: null, details: {} };
}

function httpUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return undefined;
  }
  return undefined;
}

function repositoryUrl(repository: unknown): string | undefined {
  const raw = typeof repository === "string"
    ? repository
    : repository && typeof repository === "object" && "url" in repository && typeof (repository as { url?: unknown }).url === "string"
      ? (repository as { url: string }).url
      : undefined;
  if (!raw?.trim()) return undefined;
  const cleaned = raw.trim().replace(/^git\+/, "");
  const shorthand = /^github:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(cleaned);
  if (shorthand) return `https://github.com/${shorthand[1]}`;
  const ssh = /^(?:ssh:\/\/)?git@github\.com:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(cleaned);
  if (ssh) return `https://github.com/${ssh[1]}`;
  return httpUrl(cleaned.replace(/\.git(?:\/#?|$)/i, ""));
}

function extractLinks(source: Record<string, unknown>): MarketplaceLinks {
  const homepage = httpUrl(source.homepage);
  const repository = repositoryUrl(source.repository);
  const bugsRaw = source.bugs;
  const bugs = httpUrl(typeof bugsRaw === "string"
    ? bugsRaw
    : bugsRaw && typeof bugsRaw === "object" && "url" in bugsRaw
      ? (bugsRaw as { url?: unknown }).url
      : undefined);
  return {
    ...(homepage ? { homepage } : {}),
    ...(repository ? { repository } : {}),
    ...(bugs ? { bugs } : {}),
  };
}

function extractPeers(source: Record<string, unknown>): Record<string, string> {
  const raw = source.peerDependencies;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const peers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) peers[key] = value.trim();
  }
  return peers;
}

function extractLicense(source: Record<string, unknown>): string | null {
  if (typeof source.license === "string" && source.license.trim()) return source.license.trim();
  if (source.license && typeof source.license === "object" && "type" in source.license && typeof (source.license as { type?: unknown }).type === "string") {
    return (source.license as { type: string }).type.trim() || null;
  }
  return null;
}

export function parseNpmPackageDetail(
  name: string,
  packument: unknown,
  weeklyDownloads: number | null,
  now = Date.now(),
): PackageDetail {
  const doc = z.object({
    "dist-tags": z.record(z.string(), z.string()).optional(),
    versions: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    time: z.record(z.string(), z.string()).optional(),
    readme: z.string().nullish(),
    license: z.unknown().optional(),
    homepage: z.unknown().optional(),
    repository: z.unknown().optional(),
    bugs: z.unknown().optional(),
  }).parse(packument);

  const distTags = doc["dist-tags"] ?? {};
  const versions = doc.versions ?? {};
  const time = doc.time ?? {};
  const latest = distTags.latest ?? null;
  const latestMeta = latest ? versions[latest] ?? {} : {};

  const tagsByVersion = new Map<string, string[]>();
  for (const [tag, version] of Object.entries(distTags)) {
    const list = tagsByVersion.get(version) ?? [];
    list.push(tag);
    tagsByVersion.set(version, list);
  }

  const releases: PackageRelease[] = Object.entries(versions)
    .map(([version, meta]) => ({
      version,
      publishedAt: typeof time[version] === "string" ? time[version] : null,
      deprecated: typeof meta.deprecated === "string" && meta.deprecated.trim() ? meta.deprecated.trim() : null,
      tags: tagsByVersion.get(version) ?? [],
    }))
    .sort((a, b) => {
      const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return bTime - aTime;
    })
    .slice(0, maxReleases);

  const dist = latestMeta.dist && typeof latestMeta.dist === "object" ? latestMeta.dist as Record<string, unknown> : null;
  const unpackedSize = typeof dist?.unpackedSize === "number" && Number.isInteger(dist.unpackedSize) && dist.unpackedSize >= 0
    ? dist.unpackedSize : null;
  const fileCount = typeof dist?.fileCount === "number" && Number.isInteger(dist.fileCount) && dist.fileCount >= 0
    ? dist.fileCount : null;

  const links = {
    ...extractLinks(doc as unknown as Record<string, unknown>),
    ...extractLinks(latestMeta),
  };

  return {
    name,
    latest,
    publishedAt: latest && typeof time[latest] === "string" ? time[latest] : null,
    weeklyDownloads,
    license: extractLicense(latestMeta) ?? extractLicense(doc as unknown as Record<string, unknown>),
    links,
    peers: extractPeers(latestMeta),
    unpackedSize,
    fileCount,
    distTags,
    releases,
    readme: doc.readme?.trim() || null,
    fetchedAt: now,
  };
}

/** Merge live detail snapshots into catalog listings without discarding catalog-only fields such as stars and translations. */
export function mergeListingsWithDetails(plugins: readonly Listing[], details: Readonly<Record<string, PackageDetail>>): Listing[] {
  return plugins.map(entry => {
    const detail = details[entry.name];
    if (!detail) return entry;
    const links = { ...entry.links, ...detail.links };
    const peers = Object.keys(detail.peers).length
      ? Object.fromEntries(Object.entries(detail.peers).filter(([key]) =>
          key === "@asterism-app/sdk" || key === "@asterism-app/builtin-api" || key.startsWith("@asterism-plugins/")))
      : entry.peers;
    return {
      ...entry,
      ...(detail.latest ? { version: detail.latest } : {}),
      ...(detail.publishedAt ? { publishedAt: detail.publishedAt } : {}),
      ...(detail.weeklyDownloads !== null ? { weeklyDownloads: detail.weeklyDownloads } : {}),
      ...(detail.license ? { license: detail.license } : {}),
      ...(Object.keys(links).length ? { links } : {}),
      ...(peers && Object.keys(peers).length ? { peers } : {}),
    };
  });
}

async function fetchJson(fetchImpl: typeof fetch, url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetchImpl(url, { signal, redirect: "error" });
  if (!response.ok) throw new Error(`npm: HTTP ${response.status}`);
  return response.json();
}

export interface MarketplaceOptions {
  fetch?: typeof fetch;
  now?: () => number;
  url?: string;
}

/** A disposable catalog and package-detail cache, independent of the installed selection and startup. */
export class Marketplace {
  private readonly file: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly url: string;
  private readonly lifetime = new AbortController();
  private cache?: Promise<Cache>;
  private refreshing?: Promise<Cache>;
  private readonly detailRequests = new Map<string, Promise<PackageDetail>>();

  constructor(file: string, options: MarketplaceOptions = {}) {
    this.file = file;
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.url = options.url ?? pluginMarketplaceUrl;
  }

  close() { this.lifetime.abort(); }

  private async load(): Promise<Cache> {
    try {
      const parsed = cacheSchema.safeParse(JSON.parse(await readFile(this.file, "utf8")));
      if (parsed.success) return parsed.data;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Marketplace cache unavailable.", error);
    }
    return emptyCache();
  }

  private async save(cache: Cache): Promise<void> {
    this.cache = Promise.resolve(cache);
    try { await writeFile(this.file, JSON.stringify(cache)); }
    catch (error) { console.warn("Could not cache the marketplace index.", error); }
  }

  private async refreshCatalog(previous: Cache): Promise<Cache> {
    const response = await this.fetchImpl(this.url, {
      signal: this.lifetime.signal,
      redirect: "error",
      headers: previous.etag && previous.plugins ? { "If-None-Match": previous.etag } : {},
    });
    let next: Cache;
    if (response.status === 304 && previous.plugins) {
      next = { ...previous, checkedAt: this.now() };
    } else {
      if (!response.ok) throw new Error(`Marketplace: HTTP ${response.status}`);
      const parsed = marketplaceIndex.parse(await response.json());
      // Drop cached details for packages no longer listed only if we already have an indexed catalog; keep recent details intact.
      next = {
        version: 2,
        plugins: parsed.plugins,
        metricsUpdatedAt: parsed.metricsUpdatedAt,
        etag: response.headers.get("etag"),
        checkedAt: this.now(),
        details: previous.details,
      };
    }
    await this.save(next);
    return next;
  }

  private async fetchDetail(name: string): Promise<PackageDetail> {
    const encoded = encodeURIComponent(name);
    const [packument, downloadsResult] = await Promise.all([
      fetchJson(this.fetchImpl, `https://registry.npmjs.org/${encoded}`, this.lifetime.signal),
      fetchJson(this.fetchImpl, `https://api.npmjs.org/downloads/point/last-week/${encoded}`, this.lifetime.signal)
        .then(data => z.object({ downloads: z.number().int().nonnegative() }).parse(data).downloads)
        .catch(() => null),
    ]);
    return parseNpmPackageDetail(name, packument, downloadsResult, this.now());
  }

  async execute(input: unknown): Promise<MarketplaceResult> {
    const query = marketplaceQuery.parse(input);
    let cache = await (this.cache ??= this.load());

    if (query.type === "detail") {
      const cached = cache.details[query.name];
      const listingVersion = cache.plugins?.find(item => item.name === query.name)?.version;
      const listingAhead = !!(listingVersion && cached?.latest && valid(listingVersion) && valid(cached.latest) && gt(listingVersion, cached.latest));
      const isFresh = !!cached && !listingAhead && this.now() - cached.fetchedAt < detailTtlMs;

      if (!query.refresh && cached && isFresh) {
        return { ok: true, kind: "detail", detail: cached, stale: false, fresh: true };
      }

      if (!query.refresh && cached) {
        // Return cached detail immediately when caller didn't force refresh, let caller decide whether to revalidate.
        return { ok: true, kind: "detail", detail: cached, stale: false, fresh: false };
      }

      try {
        let pending = this.detailRequests.get(query.name);
        if (!pending) {
          pending = this.fetchDetail(query.name).finally(() => { this.detailRequests.delete(query.name); });
          this.detailRequests.set(query.name, pending);
        }
        const detail = await pending;
        const latestCache = await (this.cache ??= this.load());
        const updated: Cache = {
          ...latestCache,
          details: { ...latestCache.details, [query.name]: detail },
        };
        await this.save(updated);
        return { ok: true, kind: "detail", detail, stale: false, fresh: true };
      } catch (error) {
        if (cached) {
          return { ok: true, kind: "detail", detail: cached, stale: true, fresh: false };
        }
        throw error;
      }
    }

    if (query.type === "refresh") {
      cache = await (this.refreshing ??= this.refreshCatalog(cache).finally(() => { this.refreshing = undefined; }));
    }

    const plugins = cache.plugins ? mergeListingsWithDetails(cache.plugins, cache.details) : null;
    const fresh = !!cache.plugins && cache.checkedAt !== null && this.now() - cache.checkedAt < catalogTtlMs;
    return {
      ok: true,
      kind: "catalog",
      plugins,
      fresh,
      checkedAt: cache.checkedAt,
      metricsUpdatedAt: cache.metricsUpdatedAt ?? null,
    };
  }
}
