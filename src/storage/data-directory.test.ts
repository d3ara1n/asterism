import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultApplicationDataRoot, detectPackagedRuntime } from "./data-directory.ts";

describe("data-directory resolution", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("matches Electron appData paths across macOS, Windows, and Linux for installed and development builds", () => {
    expect(defaultApplicationDataRoot(true, "darwin", {}, "/Users/alice")).toBe("/Users/alice/Library/Application Support/dev.dearain.asterism");
    expect(defaultApplicationDataRoot(false, "darwin", {}, "/Users/alice")).toBe("/Users/alice/Library/Application Support/dev.dearain.asterism.dev");
    expect(defaultApplicationDataRoot(true, "win32", { APPDATA: "C:\\Users\\alice\\AppData\\Roaming" }, "C:\\Users\\alice"))
      .toContain("dev.dearain.asterism");
    expect(defaultApplicationDataRoot(true, "linux", { XDG_CONFIG_HOME: "/xdg" }, "/home/alice")).toBe("/xdg/dev.dearain.asterism");
    expect(defaultApplicationDataRoot(false, "linux", {}, "/home/alice")).toBe("/home/alice/.config/dev.dearain.asterism.dev");
  });

  it("distinguishes source checkout runs from packaged desktop and standalone @asterism-app/headless installs", () => {
    expect(detectPackagedRuntime("/any/dist/main/headless.js", { ASTERISM_PACKAGED: "1" })).toBe(true);
    expect(detectPackagedRuntime("/any/dist/main/headless.js", { ASTERISM_PACKAGED: "0" })).toBe(false);
    expect(detectPackagedRuntime("/Applications/Asterism.app/Contents/Resources/app.asar/dist/main/headless.js", {})).toBe(true);

    const devRepo = mkdtempSync(join(tmpdir(), "asterism-dev-"));
    dirs.push(devRepo);
    writeFileSync(join(devRepo, "package.json"), JSON.stringify({ name: "asterism", private: true }));
    expect(detectPackagedRuntime(join(devRepo, "dist/main/headless.js"), {})).toBe(false);

    const standalone = mkdtempSync(join(tmpdir(), "asterism-pkg-"));
    dirs.push(standalone);
    writeFileSync(join(standalone, "package.json"), JSON.stringify({ name: "@asterism-app/headless", version: "0.1.0" }));
    expect(detectPackagedRuntime(join(standalone, "dist/main/headless.js"), {})).toBe(true);
  });
});
