import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  directoryBaseName,
  readHomeAssemblyPreferences,
  rememberDirectories,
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
      tools: { web: false, terminal: false, mcp: false, subagents: false },
    });
    localStorage.setItem(storageKey, "{not-valid-json");
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: [],
      tools: { web: false, terminal: false, mcp: false, subagents: false },
    });
  });

  it("filters invalid entries, coerces tool booleans strictly, and caps recent directories", () => {
    localStorage.setItem(storageKey, JSON.stringify({
      recentDirectories: ["/1", "", "   ", 42, "/2", "/3", "/4", "/5", "/6", "/7", "/8", "/9"],
      tools: { web: true, terminal: "yes", mcp: 1, subagents: true },
    }));
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: ["/1", "/2", "/3", "/4", "/5", "/6", "/7", "/8"],
      tools: { web: true, terminal: false, mcp: false, subagents: true },
    });
  });

  it("round-trips saved preferences through writeHomeAssemblyPreferences", () => {
    writeHomeAssemblyPreferences({
      recentDirectories: ["/work/a", "/work/b"],
      tools: { web: true, terminal: true, mcp: false, subagents: false },
    });
    expect(readHomeAssemblyPreferences()).toEqual({
      recentDirectories: ["/work/a", "/work/b"],
      tools: { web: true, terminal: true, mcp: false, subagents: false },
    });
  });
});
