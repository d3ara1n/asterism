import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Marketplace, mergedListing, parseNpmPackageDetail } from "./marketplace.ts";

const tempDirs: string[] = [];
function tempCacheFile() {
  const dir = mkdtempSync(join(tmpdir(), "asterism-marketplace-test-"));
  tempDirs.push(dir);
  return join(dir, "marketplace-cache.json");
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

const sampleIndex = {
  metricsUpdatedAt: "2026-12-28T17:23:00.000Z",
  plugins: [
    {
      name: "@asterism-plugins/apply-patch",
      id: "asterism.apply-patch",
      title: { en: "Apply Patch", "zh-Hans": "应用补丁" },
      description: { en: "Apply patches" },
      author: "Dearain",
      keywords: ["patch", "diff"],
      registeredAt: "2026-12-28T15:31:49.746Z",
      version: "0.1.0",
      stars: 24,
      weeklyDownloads: 100,
    },
  ],
};

const stableListing = {
  ...sampleIndex.plugins[0]!, version: "0.2.0", license: "ISC", publishedAt: sampleIndex.metricsUpdatedAt,
  peers: { "@asterism-app/sdk": "^15.0.0" },
};

const samplePackument = {
  "dist-tags": { latest: "0.1.2", next: "0.2.0-beta.1" },
  time: {
    "0.1.0": "2026-12-27T10:00:00.000Z",
    "0.1.2": "2026-12-28T12:00:00.000Z",
    "0.2.0-beta.1": "2026-12-28T14:00:00.000Z",
  },
  readme: "# Apply Patch\n\nPatch files safely.",
  versions: {
    "0.1.0": { license: "MIT" },
    "0.1.2": {
      license: "MIT",
      homepage: "https://github.com/d3ara1n/asterism-plugins#readme",
      repository: { type: "git", url: "git+https://github.com/d3ara1n/asterism-plugins.git" },
      bugs: { url: "https://github.com/d3ara1n/asterism-plugins/issues" },
      peerDependencies: { "@asterism-app/sdk": "^14.0.0", react: "^19.3.0" },
      dist: { unpackedSize: 60346, fileCount: 7 },
    },
    "0.2.0-beta.1": { deprecated: "Use 0.1.2 instead" },
  },
};

describe("Marketplace", () => {
  it("parses npm packument links, releases, dist-tags, and metadata cleanly", () => {
    const detail = parseNpmPackageDetail("@asterism-plugins/apply-patch", samplePackument, 320, 1000);
    expect(detail.latest).toBe("0.1.2");
    expect(detail.publishedAt).toBe("2026-12-28T12:00:00.000Z");
    expect(detail.weeklyDownloads).toBe(320);
    expect(detail.license).toBe("MIT");
    expect(detail.links.repository).toBe("https://github.com/d3ara1n/asterism-plugins");
    expect(detail.links.bugs).toBe("https://github.com/d3ara1n/asterism-plugins/issues");
    expect(detail.unpackedSize).toBe(60346);
    expect(detail.fileCount).toBe(7);
    expect(detail.peers["@asterism-app/sdk"]).toBe("^14.0.0");
    expect(detail.releases.map(r => r.version)).toEqual(["0.2.0-beta.1", "0.1.2", "0.1.0"]);
    expect(detail.releases[0]?.tags).toEqual(["next"]);
    expect(detail.releases[0]?.deprecated).toBe("Use 0.1.2 instead");
    expect(detail.releases[1]?.tags).toEqual(["latest"]);
  });

  it("does not fill gaps in a new release from the stable catalog or package-level license", () => {
    const { name } = stableListing;
    const detail = parseNpmPackageDetail(name, {
      "dist-tags": { latest: "0.3.0" },
      license: "ISC",
      versions: { "0.3.0": { peerDependencies: { react: "^19.3.0" } } },
    }, null, 2);
    const listing = mergedListing({ channel: "latest", checkedAt: 1, details: { [name]: detail } }, stableListing);
    expect(listing).toEqual({ ...sampleIndex.plugins[0], version: "0.3.0" });
  });

  it("clears the catalog version when a later registry snapshot has no selected tag", () => {
    const { name } = stableListing;
    const detail = parseNpmPackageDetail(name, { "dist-tags": {} }, null, 2);
    const listing = mergedListing({ channel: "latest", checkedAt: 1, details: { [name]: detail } }, stableListing);
    expect(listing).toEqual({ ...sampleIndex.plugins[0], version: undefined });
  });

  it("never infers a preview target from the stable catalog, even after a catalog refresh", () => {
    const { name } = stableListing;
    const snapshot = { channel: "next", checkedAt: 2 } as const;
    expect(mergedListing({ ...snapshot, details: {} }, stableListing)).toEqual({ ...sampleIndex.plugins[0], version: undefined });
    const detail = parseNpmPackageDetail(name, { "dist-tags": { latest: "0.1.0" } }, null, 1);
    expect(mergedListing({ ...snapshot, details: { [name]: detail } }, stableListing)).toEqual(sampleIndex.plugins[0]);
  });

  it("persists catalog and detail caches on disk and merges live detail metrics back into listings", async () => {
    const file = tempCacheFile();
    let now = 10_000;
    const calls: string[] = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/index.json")) {
        const headers = init?.headers as Record<string, string> | undefined;
        if (headers?.["If-None-Match"] === "\"etag-1\"") return new Response(null, { status: 304 });
        return new Response(JSON.stringify(sampleIndex), { status: 200, headers: { etag: "\"etag-1\"" } });
      }
      if (url.includes("registry.npmjs.org/")) return new Response(JSON.stringify(samplePackument), { status: 200 });
      if (url.includes("api.npmjs.org/downloads/")) return new Response(JSON.stringify({ downloads: 256 }), { status: 200 });
      return new Response(null, { status: 404 });
    };

    const market = new Marketplace(file, { fetch: fetchMock, now: () => now, url: "https://example.test/index.json" });
    const refreshed = await market.execute({ type: "refresh" });
    expect(refreshed.ok && refreshed.kind === "catalog" && refreshed.plugins?.[0]?.version).toBe("0.1.0");

    const detail = await market.execute({ type: "detail", name: "@asterism-plugins/apply-patch" });
    expect(detail.ok && detail.kind === "detail" && detail.detail.latest).toBe("0.1.2");
    expect(detail.ok && detail.kind === "detail" && detail.fresh).toBe(true);

    // Reload from disk in a fresh instance: cached catalog reflects merged live metrics while preserving stars.
    const reloaded = new Marketplace(file, { fetch: fetchMock, now: () => now + 5000, url: "https://example.test/index.json" });
    const cachedCatalog = await reloaded.execute({ type: "cached" });
    expect(cachedCatalog.ok && cachedCatalog.kind === "catalog").toBe(true);
    if (cachedCatalog.ok && cachedCatalog.kind === "catalog") {
      expect(cachedCatalog.plugins?.[0]?.version).toBe("0.1.2");
      expect(cachedCatalog.plugins?.[0]?.weeklyDownloads).toBe(256);
      expect(cachedCatalog.plugins?.[0]?.stars).toBe(24);
      expect(cachedCatalog.plugins?.[0]?.license).toBe("MIT");
    }

    // Cached detail serves directly without hitting npm again while fresh.
    const beforeCalls = calls.length;
    const cachedDetail = await reloaded.execute({ type: "detail", name: "@asterism-plugins/apply-patch" });
    expect(calls.length).toBe(beforeCalls);
    expect(cachedDetail.ok && cachedDetail.kind === "detail" && cachedDetail.fresh).toBe(true);
  });

  it("preserves a newer catalog through offline detail reads but accepts a later npm latest rollback", async () => {
    const listing = stableListing;
    const { name } = listing;
    const snapshot = Date.parse(sampleIndex.metricsUpdatedAt);
    let now = snapshot - 1;
    let online = true;
    let latest = "0.1.2";
    const market = new Marketplace(tempCacheFile(), {
      now: () => now,
      fetch: async input => {
        if (!online) throw new Error("offline");
        const url = String(input);
        if (url.includes("registry.npmjs.org/")) return Response.json({ ...samplePackument, "dist-tags": { latest } });
        if (url.includes("api.npmjs.org/")) return Response.json({ downloads: 80 });
        return Response.json({ ...sampleIndex, plugins: [listing] });
      },
    });

    const query = { type: "detail", name };
    await market.execute(query);
    now = snapshot + 1;
    expect(await market.execute({ type: "refresh" })).toMatchObject({ plugins: [listing] });
    expect(await market.execute(query)).toMatchObject({ fresh: false, listing });
    online = false;
    expect(await market.execute({ ...query, refresh: true })).toMatchObject({
      stale: true, listing, detail: { readme: samplePackument.readme },
    });

    online = true;
    latest = "0.1.0";
    now++;
    expect(await market.execute({ ...query, refresh: true })).toMatchObject({ fresh: true, listing: { version: "0.1.0" } });
    now++;
    expect(await market.execute({ type: "refresh" })).toMatchObject({ plugins: [{ version: "0.1.0" }] });
    expect(await market.execute(query)).toMatchObject({ fresh: true });
  });

  it("retains an unscoped npm detail completed during catalog refresh, including after reopening", async () => {
    const file = tempCacheFile();
    const query = { type: "detail", name: "constructor" };
    const market = new Marketplace(file, {
      fetch: async input => {
        const url = String(input);
        if (url.endsWith("/constructor")) {
          return Response.json(url.includes("registry.npmjs.org/") ? samplePackument : { downloads: 20 });
        }
        await market.execute(query);
        return Response.json(sampleIndex);
      },
    });
    await market.execute({ type: "refresh" });
    const reopened = new Marketplace(file, { fetch: async () => { throw new Error("offline"); } });
    expect(await reopened.execute(query)).toMatchObject({
      fresh: true, listing: null, detail: { name: query.name, weeklyDownloads: 20, latest: "0.1.2" },
    });
  });

  it("falls back to stale cached detail when forced refresh fails offline", async () => {
    const file = tempCacheFile();
    let online = true;
    const fetchMock: typeof fetch = async input => {
      if (!online) throw new Error("offline");
      const url = String(input);
      if (url.includes("registry.npmjs.org/")) return new Response(JSON.stringify(samplePackument), { status: 200 });
      if (url.includes("api.npmjs.org/downloads/")) return new Response(JSON.stringify({ downloads: 80 }), { status: 200 });
      return new Response(null, { status: 404 });
    };

    const market = new Marketplace(file, { fetch: fetchMock, now: () => 50_000, url: "https://example.test/index.json" });
    const first = await market.execute({ type: "detail", name: "@asterism-plugins/apply-patch", refresh: true });
    expect(first.ok && first.kind === "detail" && !first.stale).toBe(true);

    online = false;
    const offline = await market.execute({ type: "detail", name: "@asterism-plugins/apply-patch", refresh: true });
    expect(offline.ok && offline.kind === "detail" && offline.stale).toBe(true);
    expect(offline.ok && offline.kind === "detail" && offline.detail.latest).toBe("0.1.2");
  });
});
