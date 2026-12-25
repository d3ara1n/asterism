import { describe, expect, it } from "vitest";
import { selectUpdateRelease } from "./update-release.ts";

describe("Update candidate selection", () => {
  it("offers a higher preview only to users who include prereleases", () => {
    const index = { stable: "v1.1.0", prerelease: "v1.2.0-prerelease.2" };
    expect(selectUpdateRelease(index, "1.0.0", false)).toEqual({ tag: index.stable, prerelease: false });
    expect(selectUpdateRelease(index, "1.0.0", true)).toEqual({ tag: index.prerelease, prerelease: true });
  });
  it("offers a promotion as a stable edition even to preview users", () => {
    const index = { stable: "v1.1.0", prerelease: "v1.1.0-prerelease.8" };
    expect(selectUpdateRelease(index, "1.1.0-prerelease.8", true)).toEqual({ tag: index.stable, prerelease: false });
  });
  it("does not reinstall the current preview or downgrade when previews are disabled", () => {
    const index = { stable: "v1.0.0", prerelease: "v1.1.0-prerelease.8" };
    expect(selectUpdateRelease(index, "1.1.0-prerelease.8", true)).toBeNull();
    expect(selectUpdateRelease(index, "1.1.0-prerelease.8", false)).toBeNull();
  });
  it("respects the channel preference before the first stable release", () => {
    const index = { stable: null, prerelease: "v0.1.0-prerelease.2" };
    expect(selectUpdateRelease(index, "0.1.0-prerelease.1", false)).toBeNull();
    expect(selectUpdateRelease(index, "0.1.0-prerelease.1", true)?.tag).toBe(index.prerelease);
  });
});
