import { expect, it } from "vitest";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { extractPopularKeywords, filterCatalog, localized, localPackage, officialTag, packageActions, type CatalogFilter } from "./catalog";

const patch: Listing = {
  name: "@asterism-plugins/apply-patch",
  id: "asterism.apply-patch",
  title: { en: "Apply Patch", "zh-Hans": "应用补丁" },
  author: "Dearain",
  description: { en: "Edit files" },
  keywords: ["patch", "diff"],
  registeredAt: "2026-12-28T15:31:49.746Z",
  version: "0.2.0",
  publishedAt: "2026-12-29T10:00:00.000Z",
  weeklyDownloads: 420,
  stars: 30,
};
const other: Listing = {
  ...patch,
  name: "@asterism-plugins-extra/asterism-editor",
  id: "example.editor",
  title: { en: "Editor" },
  keywords: ["official", "patching", "diff"],
  registeredAt: "2026-12-29T00:00:00.000Z",
  version: "1.0.0",
  publishedAt: "2026-12-28T08:00:00.000Z",
  weeklyDownloads: 150,
  stars: 95,
};
const base: CatalogFilter = { query: "", tags: [], sort: "title" };

it("distinguishes the publisher scope from similar prefixes and self-assigned keywords", () => {
  expect(filterCatalog([other, patch], { ...base, tags: [officialTag] }, "en")).toEqual([patch]);
  expect(filterCatalog([other, patch], { ...base, tags: ["official"] }, "en")).toEqual([other]);
  expect(filterCatalog([other, patch], { ...base, tags: [officialTag, "patching"] }, "en")).toEqual([]);
});

it("combines terms across translations, author and keywords without turning a tag into substring search", () => {
  expect(filterCatalog([patch, other], { ...base, query: "DEARAIN  补丁 Diff" }, "en")).toEqual([patch]);
  expect(filterCatalog([patch, other], { ...base, tags: ["patch"] }, "en")).toEqual([patch]);
  expect(localized(patch.title, "zh-CN")).toBe("应用补丁");
  expect(localized(patch.description, "zh-CN")).toBe("Edit files");
});

it("sorts by downloads, stars, publish time, and registration date", () => {
  expect(filterCatalog([other, patch], { ...base, sort: "popular" }, "en")).toEqual([patch, other]);
  expect(filterCatalog([patch, other], { ...base, sort: "stars" }, "en")).toEqual([other, patch]);
  expect(filterCatalog([other, patch], { ...base, sort: "updated" }, "en")).toEqual([patch, other]);
  expect(filterCatalog([patch, other], { ...base, sort: "newest" }, "en")).toEqual([other, patch]);
});

it("sorts unknown publication dates last by title, regardless of registration date", () => {
  const unknown = { ...patch, publishedAt: undefined };
  const recentListing = { ...other, publishedAt: undefined };
  const published = { ...other, name: "@example/tool", title: { en: "Tool" } };
  expect(filterCatalog([recentListing, unknown, published], { ...base, sort: "updated" }, "en"))
    .toEqual([published, unknown, recentListing]);
});

it("ranks popular catalog keywords by frequency then lexicographically", () => {
  expect(extractPopularKeywords([patch, other], 3)).toEqual(["diff", "official", "patch"]);
});

it("keeps ID-only matches and removed packages manageable without offering updates or reinstallation", () => {
  const directory: PluginEntry = {
    id: patch.id, source: "directory", origin: { kind: "path", path: "/plugins/patch" },
    metadata: {}, metadataError: null, selection: { enabled: false }, startup: null, pending: false,
  };
  const npmInstalled: PluginEntry = {
    id: patch.id, source: "npm:1", origin: { kind: "npm", name: patch.name, version: "0.1.0" },
    metadata: {}, metadataError: null, selection: { enabled: true }, startup: null, pending: false,
  };
  const broken: PluginEntry = {
    ...directory, id: null, origin: { kind: "npm", name: patch.name, version: "0.1.0" }, metadataError: "Missing",
  };
  const renamed: PluginEntry = { ...npmInstalled, origin: { kind: "npm", name: other.name, version: "0.1.0" } };

  for (const entry of [directory, renamed, { ...npmInstalled, selection: null, pending: true }]) {
    const local = localPackage(patch, [entry]);
    expect(local).toBe(entry);
    expect(packageActions(local, patch.name, patch.version)).toEqual({ canInstall: false, updateVersion: null });
  }
  expect(localPackage(patch, [renamed, broken])).toBe(broken);
  expect(packageActions(npmInstalled, patch.name, patch.version)).toEqual({ canInstall: true, updateVersion: "0.2.0" });
  expect(packageActions(npmInstalled, patch.name, "0.0.9").updateVersion).toBe("0.0.9");
  expect(packageActions(npmInstalled, patch.name, "0.1.0")).toEqual({ canInstall: true, updateVersion: null });
  expect(packageActions(localPackage(other, [directory, broken]), other.name, other.version))
    .toEqual({ canInstall: true, updateVersion: null });
});
