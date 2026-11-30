import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { subscribe } from "@parcel/watcher";
import { discoverGitWorktree } from "./git-repository.ts";
import { readDirectoryStatus } from "./git-status.ts";
import type { DirectoryWatchEvent } from "./contract.ts";
import { watchDirectory } from "./watch.ts";

vi.mock("@parcel/watcher", () => ({ subscribe: vi.fn() }));
vi.mock("./git-repository.ts", () => ({ discoverGitWorktree: vi.fn() }));
vi.mock("./git-status.ts", () => ({ readDirectoryStatus: vi.fn() }));

it("restores a missing native subscription and leaves the working subscription in place", async () => {
  const root = await realpath(".");
  const metadata = resolve(root, "../repo/.git");
  const subscriptions = new Map<string, Parameters<typeof subscribe>[1]>();
  vi.mocked(subscribe).mockImplementation(async (path, callback) => {
    subscriptions.set(path, callback);
    return { async unsubscribe() { subscriptions.delete(path); } };
  });
  vi.mocked(discoverGitWorktree).mockResolvedValue({ worktree: root, gitDir: metadata, commonDir: metadata, prefix: "" });
  vi.mocked(readDirectoryStatus).mockResolvedValue({ files: [], added: 0, removed: 0 });

  const controller = new AbortController();
  const events: DirectoryWatchEvent[] = [];
  let complete: () => void;
  const nextStatus = () => new Promise<void>(resolve => { complete = resolve; });
  const initial = nextStatus();
  const refresh = watchDirectory(root, controller.signal, event => {
    events.push(event);
    if (event.type === "gitStatus") complete();
  }, vi.fn());
  try {
    await initial;
    expect(events).toContainEqual({ type: "watchReady" });
    const original = subscriptions.get(root)!;
    const healthy = subscriptions.get(metadata);
    original(new Error("Events dropped"), []);
    expect(events.at(-1)).toEqual({ type: "watchError" });
    expect(subscriptions.has(root)).toBe(false);

    events.length = 0;
    const recovered = nextStatus();
    refresh();
    await recovered;
    expect(events).toContainEqual({ type: "watchReady" });
    expect(subscriptions.get(metadata)).toBe(healthy);
    subscriptions.get(root)!(null, [{ type: "create", path: resolve(root, "new.txt") }]);
    expect(events.at(-1)).toEqual({ type: "filesChanged", parents: [""] });
  } finally { controller.abort(); }
});
