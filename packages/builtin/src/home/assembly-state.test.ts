import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  directoryBaseName,
  readHomeAssemblyPreferences,
  rememberDirectories,
  toggleCreation,
  writeHomeAssemblyPreferences,
} from "./assembly-state.ts";

const storageKey = "asterism.builtin.home-assembly";

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear() { store.clear(); },
    key(index: number) { return [...store.keys()][index] ?? null; },
    getItem(key: string) { return store.get(key) ?? null; },
    setItem(key: string, value: string) { store.set(key, String(value)); },
    removeItem(key: string) { store.delete(key); },
  };
}

describe("directoryBaseName", () => {
  it("extracts the trailing segment for POSIX and Windows paths, ignoring trailing separators", () => {
    expect(directoryBaseName("/Users/alice/projects/asterism")).toBe("asterism");
    expect(directoryBaseName("/Users/alice/projects/asterism///")).toBe("asterism");
    expect(directoryBaseName("C:\\Users\\alice\\repo\\")).toBe("repo");
    expect(directoryBaseName("single")).toBe("single");
  });

  it("falls back to the original path when trimming leaves no segment", () => {
    expect(directoryBaseName("/")).toBe("/");
    expect(directoryBaseName("\\\\")).toBe("\\\\");
  });
});

describe("rememberDirectories", () => {
  it("prepends newly added paths, trims whitespace, deduplicates, and caps history at eight entries", () => {
    const existing = ["/a", "/b", "/c", "/d", "/e", "/f", "/g"];
    expect(rememberDirectories(existing, [" /c ", "", "  ", "/h", "/i", "/h"])).toEqual([
      "/c", "/h", "/i", "/a", "/b", "/d", "/e", "/f",
    ]);
  });
});

describe("toggleCreation", () => {
  it("adds absent IDs, removes present IDs, and ignores blank values", () => {
    expect(toggleCreation([], "asterism.builtin/web.create")).toEqual(["asterism.builtin/web.create"]);
    expect(toggleCreation(["asterism.builtin/web.create"], "asterism.builtin/web.create")).toEqual([]);
    expect(toggleCreation(["asterism.builtin/web.create"], "   ")).toEqual(["asterism.builtin/web.create"]);
  });
});

describe("readHomeAssemblyPreferences", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns defaults when storage is absent or contains invalid JSON", () => {
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: [],
      creations: [],
    });
    localStorage.setItem(storageKey, "{not-valid-json");
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: [],
      creations: [],
    });
  });

  it("filters invalid entries, deduplicates creations, and caps recent directories", () => {
    localStorage.setItem(storageKey, JSON.stringify({
      recentDirectories: ["/1", "", "   ", 42, "/2", "/3", "/4", "/5", "/6", "/7", "/8", "/9"],
      creations: [" asterism.builtin/web.create ", "", 42, "asterism.builtin/web.create", "acme.browser/browser.create"],
    }));
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: ["/1", "/2", "/3", "/4", "/5", "/6", "/7", "/8"],
      creations: ["asterism.builtin/web.create", "acme.browser/browser.create"],
    });
  });

  it("round-trips saved preferences through writeHomeAssemblyPreferences", () => {
    writeHomeAssemblyPreferences({
      recentDirectories: ["/work/a", "/work/b"],
      creations: ["asterism.builtin/web.create", "acme.memory/memory.create"],
    });
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: ["/work/a", "/work/b"],
      creations: ["asterism.builtin/web.create", "acme.memory/memory.create"],
    });
  });
});
