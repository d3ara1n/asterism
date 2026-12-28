import { expect, it } from "vitest";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { availableUpdate, extractPopularKeywords, filterCatalog, localized, localPackage, officialTag, type CatalogFilter } from "./catalog";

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

it("ranks popular catalog keywords by frequency then lexicographically", () => {
  expect(extractPopularKeywords([patch, other], 3)).toEqual(["diff", "official", "patch"]);
});

it("recognizes local copies and flags available npm updates only for selected npm plugins", () => {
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

  expect(localPackage(patch, [directory])).toBe(directory);
  expect(localPackage(patch, [broken])).toBe(broken);
  expect(localPackage(other, [directory, broken])).toBeUndefined();

  expect(availableUpdate(directory, "0.2.0")).toBeNull();
  expect(availableUpdate(npmInstalled, "0.2.0")).toBe("0.2.0");
  expect(availableUpdate(npmInstalled, "0.1.0")).toBeNull();
  expect(availableUpdate({ ...npmInstalled, selection: null }, "0.2.0")).toBeNull();
});
