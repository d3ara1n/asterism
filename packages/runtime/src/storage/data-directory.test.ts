import { describe, expect, it } from "vitest";
import { defaultApplicationDataRoot, resolvePackagedRuntime } from "./data-directory.ts";

describe("data-directory resolution", () => {
  it("matches Electron appData paths across macOS, Windows, and Linux for installed and development builds", () => {
    expect(defaultApplicationDataRoot(true, "darwin", {}, "/Users/alice")).toBe("/Users/alice/Library/Application Support/dev.dearain.asterism");
    expect(defaultApplicationDataRoot(false, "darwin", {}, "/Users/alice")).toBe("/Users/alice/Library/Application Support/dev.dearain.asterism.dev");
    expect(defaultApplicationDataRoot(true, "win32", { APPDATA: "C:\\Users\\alice\\AppData\\Roaming" }, "C:\\Users\\alice"))
      .toContain("dev.dearain.asterism");
    expect(defaultApplicationDataRoot(true, "linux", { XDG_CONFIG_HOME: "/xdg" }, "/home/alice")).toBe("/xdg/dev.dearain.asterism");
    expect(defaultApplicationDataRoot(false, "linux", {}, "/home/alice")).toBe("/home/alice/.config/dev.dearain.asterism.dev");
  });

  it("uses build-time packaged flag with explicit ASTERISM_PACKAGED env override", () => {
    expect(resolvePackagedRuntime(false, {})).toBe(false);
    expect(resolvePackagedRuntime(true, {})).toBe(true);
    expect(resolvePackagedRuntime(false, { ASTERISM_PACKAGED: "1" })).toBe(true);
    expect(resolvePackagedRuntime(true, { ASTERISM_PACKAGED: "0" })).toBe(false);
  });
});
