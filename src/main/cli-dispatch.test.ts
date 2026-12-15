import { describe, expect, it } from "vitest";
import { extractHeadlessArgs } from "./cli-dispatch.ts";

describe("extractHeadlessArgs", () => {
  it("extracts entries, run, and --headless invocations for packaged and development argv layouts", () => {
    expect(extractHeadlessArgs(["/Applications/Asterism.app/Contents/MacOS/Asterism", "entries", "--data-dir", "/tmp/data"], true)).toEqual([
      "entries", "--data-dir", "/tmp/data",
    ]);
    expect(extractHeadlessArgs(["electron", "dist/main/index.js", "run", "asterism.builtin"], false)).toEqual([
      "run", "asterism.builtin",
    ]);
    expect(extractHeadlessArgs(["Asterism.exe", "--headless", "--help"], true)).toEqual(["--help"]);
  });

  it("returns null for ordinary desktop launches and Electron lifecycle flags", () => {
    expect(extractHeadlessArgs(["Asterism.exe"], true)).toBeNull();
    expect(extractHeadlessArgs(["Asterism.exe", "--updated"], true)).toBeNull();
    expect(extractHeadlessArgs(["electron", "dist/main/index.js"], false)).toBeNull();
  });
});
