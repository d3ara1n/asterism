import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applicationRoot, unpackedArchivePath } from "./package-modules.ts";

// Only inputs passed to the OS require physical unpacked paths.
describe("asar unpacked path rewriting", () => {
  it("rewrites archive segments to .asar.unpacked and leaves other paths unchanged", () => {
    expect(unpackedArchivePath("/Applications/A.app/Contents/Resources/app.asar/node_modules/esbuild/lib/main.js"))
      .toBe("/Applications/A.app/Contents/Resources/app.asar.unpacked/node_modules/esbuild/lib/main.js");
  });
  it("rewrites Windows backslash paths with their original separators", () => {
    expect(unpackedArchivePath("C:\\Apps\\Asterism\\resources\\app.asar\\node_modules\\esbuild\\lib\\main.js"))
      .toBe("C:\\Apps\\Asterism\\resources\\app.asar.unpacked\\node_modules\\esbuild\\lib\\main.js");
  });
  it("leaves paths without archive segments and directories with .asar suffixes unchanged", () => {
    expect(unpackedArchivePath("/repo/node_modules/esbuild/lib/main.js")).toBeNull();
    expect(unpackedArchivePath("/data/backups.asar.d/note.txt")).toBeNull();
  });
});

describe("applicationRoot resolution", () => {
  it("anchors to the nearest parent containing packages/builtin/package.json across bundle depths", () => {
    const outer = mkdtempSync(join(tmpdir(), "asterism-approot-"));
    try {
      // Simulate an outer workspace containing unrelated docs/packages, and a nested portable bundle inside node_modules.
      mkdirSync(join(outer, "packages"), { recursive: true });
      const portableRoot = join(outer, "node_modules", "@asterism-app", "headless");
      mkdirSync(join(portableRoot, "dist"), { recursive: true });
      mkdirSync(join(portableRoot, "packages", "builtin"), { recursive: true });
      writeFileSync(join(portableRoot, "packages", "builtin", "package.json"), '{"name":"@asterism-app/builtin"}\n');
      expect(applicationRoot(join(portableRoot, "dist"))).toBe(portableRoot);

      // Simulate a 3-level nested headless bundle (e.g. app.asar/packages/headless/dist).
      const desktopRoot = join(outer, "desktop");
      mkdirSync(join(desktopRoot, "packages", "headless", "dist"), { recursive: true });
      mkdirSync(join(desktopRoot, "packages", "builtin"), { recursive: true });
      writeFileSync(join(desktopRoot, "packages", "builtin", "package.json"), '{"name":"@asterism-app/builtin"}\n');
      expect(applicationRoot(join(desktopRoot, "packages", "headless", "dist"))).toBe(desktopRoot);
    } finally {
      rmSync(outer, { recursive: true, force: true });
    }
  });
});
