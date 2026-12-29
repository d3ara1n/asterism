import { describe, expect, it } from "vitest";
import type { NpmOperation, PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { backgroundInstall, installAction, matchesFilter, pluginView, startupIssues } from "./model";

const entry = (patch: Partial<PluginEntry>): PluginEntry => ({
  source: "/plugins/a", id: "acme.a", origin: { kind: "path", path: "/plugins/a" }, metadata: {}, metadataError: null,
  selection: { enabled: true }, startup: { source: "/plugins/a", status: "loaded", version: "1.0.0", diagnostic: null }, pending: false, ...patch,
});
const view = (patch: Partial<PluginEntry>) => pluginView(entry(patch), new Map());

describe("plugin change", () => {
  // Startup reports "disabled" only for packages that were disabled; failed packages were enabled and must not read as "enable".
  it("compares the next selection with this run's enablement", () => {
    expect(view({ pending: true, selection: { enabled: false } }).change).toBe("disable");
    expect(view({ pending: true, startup: { source: "/plugins/a", status: "disabled", version: null, diagnostic: null } }).change).toBe("enable");
    expect(view({ pending: true, selection: { enabled: true }, startup: { source: "/plugins/a", status: "failed", version: null, diagnostic: { stage: "setup", message: "x" } } }).change).toBe("update");
  });
  it("distinguishes additions, removals, and a disabled addition that changes nothing visible", () => {
    expect(view({ pending: true, startup: null }).change).toBe("add");
    expect(view({ pending: true, startup: null, selection: { enabled: false } }).change).toBeNull();
    expect(view({ pending: true, selection: null }).change).toBe("remove");
    expect(view({}).change).toBeNull();
  });
});

describe("plugin filters", () => {
  // Bundled packages that were never selected belong only to the unfiltered list.
  it("keeps unselected bundled packages out of state filters but keeps removed running packages installed", () => {
    const available = view({ selection: null, startup: null, pending: false });
    expect(["all", "enabled", "disabled", "issues"].map(filter => matchesFilter(available, filter as never))).toEqual([true, false, false, false]);
    const removed = view({ selection: null, pending: true });
    expect(removed.installed).toBe(true);
    expect(matchesFilter(removed, "enabled")).toBe(false);
  });
  it("counts unreadable package information and frontend failures as issues", () => {
    expect(matchesFilter(view({ metadataError: "bad json" }), "issues")).toBe(true);
    expect(pluginView(entry({}), new Map([["acme.a", { status: "failed", diagnostics: [] }]])).condition).toBe("interfaceFailed");
    expect(matchesFilter(view({}), "issues")).toBe(false);
  });
});

describe("startup issues", () => {
  // Storage failures already have their own startup notice; reporting them again would duplicate one failure.
  it("reports loading failures except storage failures", () => {
    const failed = (stage: "storage" | "setup", id: string) => entry({ source: `/plugins/${id}`, id,
      startup: { source: `/plugins/${id}`, status: "failed", version: null, diagnostic: { stage, message: "x" } } });
    expect(startupIssues([failed("storage", "a"), failed("setup", "b"), entry({ source: "/plugins/c", id: "c" })], new Map())
      .map(view => view.entry.id)).toEqual(["b"]);
  });
  it.each(["failed", "partial"] as const)("reports a %s frontend even when the backend loaded", status => {
    expect(startupIssues([entry({})], new Map([["acme.a", { status, diagnostics: [] }]]))
      .map(view => view.entry.id)).toEqual(["acme.a"]);
  });
  it("does not report a missing icon on an otherwise loaded plugin", () => {
    expect(startupIssues([entry({ metadataError: "Icon file not found" })], new Map())).toEqual([]);
  });
});

describe("npm review and background feedback", () => {
  const selected = entry({ source: "plugin@2.0.0", origin: { kind: "npm", name: "plugin", version: "2.0.0" } });
  const review: NpmOperation = {
    id: "plan", name: "plugin", targetSource: selected.source, phase: "preview",
    preview: { name: "plugin", version: "2.0.0", description: null, integrity: null }, output: "", blockedBuilds: [], error: null,
  };

  it("keeps same-version repairs local even when startup is still on a different version", () => {
    expect(installAction(review, [selected])).toBe("reinstall");
    expect(backgroundInstall(review, false)).toBeNull();
    expect(installAction(review, [{ ...selected, selection: null }])).toBeNull();
  });

  it("keeps script approval reachable after closing the installer without duplicating it while open", () => {
    const approval = { ...review, phase: "awaiting-approval" as const };
    expect(backgroundInstall(approval, true)).toBeNull();
    expect(backgroundInstall(approval, false)).toBe("awaiting-approval");
    expect(backgroundInstall({ ...review, phase: "succeeded" }, false)).toBeNull();
  });
});
