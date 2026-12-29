import { readFile, writeFile } from "node:fs/promises";
import { channelVersion, pluginChannel } from "./npm-channel.ts";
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
  version: z.literal(3), channel: z.literal(pluginChannel),
  plugins: marketplaceIndex.shape.plugins.nullable(),
  metricsUpdatedAt: z.iso.datetime().optional(),
  etag: z.string().nullable(),
  checkedAt: z.number().nullable(),
  details: z.record(z.string(), packageDetailSchema),
});
type Cache = z.infer<typeof cacheSchema>;

function emptyCache(): Cache {
  return { version: 3, channel: pluginChannel, plugins: null, etag: null, checkedAt: null, details: {} };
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
    homepage: z.unknown().optional(),
    repository: z.unknown().optional(),
    bugs: z.unknown().optional(),
  }).parse(packument);

  const distTags = doc["dist-tags"] ?? {};
  const versions = doc.versions ?? {};
  const time = doc.time ?? {};
  const latest = channelVersion(distTags);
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
    license: extractLicense(latestMeta),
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

type CatalogSnapshot = Pick<Cache, "channel" | "checkedAt" | "metricsUpdatedAt" | "details">;

function newerSnapshot(cache: CatalogSnapshot, detail: PackageDetail) {
  return cache.checkedAt !== null && detail.fetchedAt < cache.checkedAt
    && (!cache.metricsUpdatedAt || detail.fetchedAt < Date.parse(cache.metricsUpdatedAt));
}

/** The public catalog reports stable metadata only. A tag can move in either direction. */
function catalogOwnsRelease(cache: CatalogSnapshot, entry: Listing, detail: PackageDetail | undefined): boolean {
  if (cache.channel === "next") return false;
  return !detail || (!!entry.version && newerSnapshot(cache, detail) && entry.version !== detail.latest);
}

export function mergedListing(cache: CatalogSnapshot, entry: Listing): Listing {
  const detail = cache.details[entry.name];
  if (catalogOwnsRelease(cache, entry, detail)) return entry;

  // Release fields belong to one snapshot, including fields absent from the selected release.
  const { version, publishedAt, peers, license, ...listing } = entry;
  if (!detail) return listing;
  const links = { ...entry.links, ...detail.links };
  const pluginPeers = Object.fromEntries(Object.entries(detail.peers).filter(([key]) =>
    key === "@asterism-app/sdk" || key === "@asterism-app/builtin-api" || key.startsWith("@asterism-plugins/")));
  return {
    ...listing,
    ...(detail.latest ? { version: detail.latest } : {}),
    ...(detail.publishedAt ? { publishedAt: detail.publishedAt } : {}),
    ...(detail.weeklyDownloads !== null && (entry.weeklyDownloads === undefined || !newerSnapshot(cache, detail))
      ? { weeklyDownloads: detail.weeklyDownloads } : {}),
    ...(detail.license ? { license: detail.license } : {}),
    ...(Object.keys(links).length ? { links } : {}),
    ...(Object.keys(pluginPeers).length ? { peers: pluginPeers } : {}),
  };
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
  private refreshing?: Promise<void>;
  private saving = Promise.resolve();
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

  private save(cache: Cache): Promise<void> {
    this.saving = this.saving.then(() => writeFile(this.file, JSON.stringify(cache)))
      .catch(error => { console.warn("Could not cache the marketplace index.", error); });
    return this.saving;
  }

  private async refreshCatalog(cache: Cache): Promise<void> {
    const response = await this.fetchImpl(this.url, {
      signal: this.lifetime.signal,
      redirect: "error",
      headers: cache.etag && cache.plugins ? { "If-None-Match": cache.etag } : {},
    });
    if (response.status !== 304 || !cache.plugins) {
      if (!response.ok) throw new Error(`Marketplace: HTTP ${response.status}`);
      const parsed = marketplaceIndex.parse(await response.json());
      cache.plugins = parsed.plugins;
      cache.metricsUpdatedAt = parsed.metricsUpdatedAt;
      cache.etag = response.headers.get("etag");
    }
    cache.checkedAt = this.now();
    await this.save(cache);
  }

  private async fetchDetail(cache: Cache, name: string): Promise<PackageDetail> {
    const encoded = encodeURIComponent(name);
    const [packument, downloadsResult] = await Promise.all([
      fetchJson(this.fetchImpl, `https://registry.npmjs.org/${encoded}`, this.lifetime.signal),
      fetchJson(this.fetchImpl, `https://api.npmjs.org/downloads/point/last-week/${encoded}`, this.lifetime.signal)
        .then(data => z.object({ downloads: z.number().int().nonnegative() }).parse(data).downloads)
        .catch(() => null),
    ]);
    const detail = parseNpmPackageDetail(name, packument, downloadsResult, this.now());
    cache.details[name] = detail;
    await this.save(cache);
    return detail;
  }

  async execute(input: unknown): Promise<MarketplaceResult> {
    const query = marketplaceQuery.parse(input);
    const cache = await (this.cache ??= this.load());

    if (query.type === "detail") {
      const { name } = query;
      let detail = Object.hasOwn(cache.details, name) ? cache.details[name] : undefined;
      let stale = false;
      if (query.refresh || !detail) {
        let pending = this.detailRequests.get(name);
        if (!pending) {
          pending = this.fetchDetail(cache, name).finally(() => { this.detailRequests.delete(name); });
          this.detailRequests.set(name, pending);
        }
        try { detail = await pending; }
        catch (error) {
          if (!detail) throw error;
          stale = true;
        }
      }
      const entry = cache.plugins?.find(item => item.name === name);
      const fresh = !stale && this.now() - detail.fetchedAt < detailTtlMs && !(entry && catalogOwnsRelease(cache, entry, detail));
      return { ok: true, kind: "detail", detail, listing: entry ? mergedListing(cache, entry) : null, stale, fresh };
    }

    if (query.type === "refresh") {
      await (this.refreshing ??= this.refreshCatalog(cache).finally(() => { this.refreshing = undefined; }));
    }

    const plugins = cache.plugins?.map(entry => mergedListing(cache, entry)) ?? null;
    const fresh = !!cache.plugins && cache.checkedAt !== null && this.now() - cache.checkedAt < catalogTtlMs;
    return { ok: true, kind: "catalog", plugins, fresh };
  }
}
