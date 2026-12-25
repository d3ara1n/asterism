import { expect, it } from "vitest";
import { buildUpdateIndex } from "./update-index.ts";

it("keeps each channel's highest SemVer regardless of publication order or lexical tag order", () => {
  expect(buildUpdateIndex([
    { tag_name: "v1.9.0", prerelease: false, draft: false },
    { tag_name: "v1.11.0-prerelease.10", prerelease: true, draft: false },
    { tag_name: "v1.10.0", prerelease: false, draft: false },
    { tag_name: "v1.11.0-prerelease.9", prerelease: true, draft: false },
  ])).toEqual({ stable: "v1.10.0", prerelease: "v1.11.0-prerelease.10" });
});

it("uses GitHub's channel flag and excludes drafts and non-version tags", () => {
  expect(buildUpdateIndex([
    { tag_name: "v9.0.0", prerelease: false, draft: true },
    { tag_name: "docs", prerelease: false, draft: false },
    { tag_name: "v1.0.0", prerelease: true, draft: false },
  ])).toEqual({ stable: null, prerelease: "v1.0.0" });
});
