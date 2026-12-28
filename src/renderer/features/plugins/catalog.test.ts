import { expect, it } from "vitest";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { filterCatalog, localized, localPackage, officialTag } from "./catalog";

const patch: Listing = {
  name: "@asterism-plugins/apply-patch", id: "asterism.apply-patch", title: { en: "Apply Patch", "zh-Hans": "应用补丁" },
  author: "Dearain", description: { en: "Edit files" }, keywords: ["patch", "diff"], registeredAt: "2026-12-28T15:31:49.746Z",
};
const other: Listing = {
  ...patch, name: "@asterism-plugins-extra/asterism-editor", id: "example.editor",
  title: { en: "Editor" }, keywords: ["official", "patching"], registeredAt: "2026-12-29T00:00:00.000Z",
};
const all = { query: "", tags: [], newest: false };

it("distinguishes the publisher scope from similar prefixes and self-assigned keywords", () => {
  expect(filterCatalog([other, patch], { ...all, tags: [officialTag] }, "en")).toEqual([patch]);
  expect(filterCatalog([other, patch], { ...all, tags: ["official"] }, "en")).toEqual([other]);
  expect(filterCatalog([other, patch], { ...all, tags: [officialTag, "patching"] }, "en")).toEqual([]);
});

it("combines terms across translations, author and keywords without turning a tag into substring search", () => {
  expect(filterCatalog([patch, other], { ...all, query: "DEARAIN  补丁 Diff" }, "en")).toEqual([patch]);
  expect(filterCatalog([patch, other], { ...all, tags: ["patch"] }, "en")).toEqual([patch]);
  expect(localized(patch.title, "zh-CN")).toBe("应用补丁");
  expect(localized(patch.description, "zh-CN")).toBe("Edit files");
});

it("sorts by catalog registration rather than package name when browsing recent additions", () => {
  expect(filterCatalog([patch, other], { ...all, newest: true }, "en")).toEqual([other, patch]);
});

it("recognizes a directory copy by runtime ID and a broken npm installation by package name", () => {
  const directory: PluginEntry = {
    id: patch.id, source: "directory", origin: { kind: "path", path: "/plugins/patch" },
    metadata: {}, metadataError: null, selection: { enabled: false }, startup: null, pending: false,
  };
  const broken: PluginEntry = { ...directory, id: null, origin: { kind: "npm", name: patch.name, version: "0.1.0" }, metadataError: "Missing" };
  expect(localPackage(patch, [directory])).toBe(directory);
  expect(localPackage(patch, [broken])).toBe(broken);
  expect(localPackage(other, [directory, broken])).toBeUndefined();
});
