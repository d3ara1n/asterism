import { describe, expect, it } from "vitest";
import rootPkg from "../../../../package.json" with { type: "json" };
import runtimePkg from "../../package.json" with { type: "json" };
import { applicationLicense, applicationVersion } from "./application.ts";

describe("application manifest metadata", () => {
  it("reads version and license from the repository root package.json rather than packages/runtime", () => {
    expect(applicationVersion).toBe(rootPkg.version);
    expect(applicationLicense).toBe(rootPkg.license);

    const rootDeps = rootPkg.dependencies as Record<string, string>;
    const runtimeDeps = runtimePkg.dependencies as Record<string, string>;
    // Keep shared third-party dependency pins aligned between root (desktop) and packages/runtime (headless).
    for (const [name, runtimeVersion] of Object.entries(runtimeDeps)) {
      if (name in rootDeps) {
        expect(runtimeVersion, `Dependency version mismatch for ${name}`).toBe(rootDeps[name]);
      }
    }
  });
});
