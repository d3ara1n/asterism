import { expect, it, vi } from "vitest";
import type { FileTreeDirectoryHandle } from "@pierre/trees";
import type { DirectoryWatchEvent } from "./contract.ts";
import { TreeStore, type TreeSource } from "./tree-store.ts";

function watchedTree(children: TreeSource["children"]) {
  let send!: (event: DirectoryWatchEvent) => void;
  const store = new TreeStore({
    children,
    watch(receive) { send = receive; return { refresh() {}, close() {} }; },
  });
  const release = store.acquire();
  return { store, send, dispose() { release(); store.dispose(); } };
}

function listed(store: TreeStore, path: string) {
  return new Promise<void>(resolve => {
    const unsubscribe = store.model.subscribe(() => {
      if (!store.model.getItem(path)) return;
      unsubscribe();
      resolve();
    });
  });
}

it("keeps header status and explicit refresh independent of the first presented listing", async () => {
  const children = vi.fn(async () => ({ entries: [{ name: "guide.md", directory: false }] }));
  const { store, send, dispose } = watchedTree(children);
  try {
    send({ type: "gitStatus", summary: { files: [{ path: "guide.md", status: "modified" }], added: 3, removed: 1 } });
    expect(store.getState().changes).toEqual({ added: 3, removed: 1 });
    expect(children).not.toHaveBeenCalled();
    await store.refresh();
    store.setMode("changes");
    store.setChangeView("tree");
    expect(store.changeTree?.entry("guide.md")).toBeUndefined();
    const hide = store.present();
    expect(store.changeTree?.entry("guide.md")?.status).toBe("modified");
    expect(store.model.getItem("guide.md")).not.toBeNull();
    expect(children).toHaveBeenCalledTimes(1);
    hide();
  } finally { dispose(); }
});

it("defers a watch-gap reread if the body leaves while an earlier read is in flight", async () => {
  const children = vi.fn(async () => ({ entries: [] }));
  const { store, send, dispose } = watchedTree(children);
  try {
    const reading = store.refresh();
    const hide = store.present();
    send({ type: "watchError" });
    send({ type: "watchReady" });
    hide();
    await reading;
    expect(children).toHaveBeenCalledTimes(1);
    const leave = store.present();
    expect(children).toHaveBeenCalledTimes(2);
    leave();
  } finally { dispose(); }
});

it("reads again on expansion when the first listing failed after collapse", async () => {
  const children = vi.fn(async (path: string) => ({ entries: path === "."
    ? [{ name: "src", directory: true }] : [{ name: "main.ts", directory: false }] }));
  const { store, dispose } = watchedTree(children);
  try {
    await store.refresh();
    const hide = store.present();
    const src = store.model.getItem("src/") as FileTreeDirectoryHandle;
    const first = Promise.reject(new Error("Directory unavailable"));
    children.mockReturnValueOnce(first);
    src.expand();
    src.collapse();
    await first.catch(() => {});
    expect(store.getState().failure).toBeNull();
    children.mockClear();
    src.expand();
    expect(children.mock.calls.map(([path]) => path)).toEqual(["src/"]);
    hide();
  } finally { dispose(); }
});

it("ignores a failed refresh of a pending expansion after collapse all", async () => {
  const { store, dispose } = watchedTree(async path => {
    if (path === ".") return { entries: [{ name: "src", directory: true }] };
    throw new Error("Directory unavailable");
  });
  try {
    await store.refresh();
    const hide = store.present();
    const src = store.model.getItem("src/") as FileTreeDirectoryHandle;
    src.expand();
    const reading = store.refresh();
    store.collapseAll();
    await reading;
    expect(store.getState().failure).toBeNull();
    hide();
  } finally { dispose(); }
});

it("reconciles only invalidated expanded directories on return, without replaying intermediate listings", async () => {
  let file = "old.ts";
  const children = vi.fn(async (path: string) => ({ entries: path === "."
    ? [{ name: "src", directory: true }, { name: "docs", directory: true }]
    : [{ name: file, directory: false }] }));
  const { store, send, dispose } = watchedTree(children);
  try {
    await store.refresh();
    const hide = store.present();
    const src = store.model.getItem("src/") as FileTreeDirectoryHandle;
    const initial = listed(store, "src/old.ts");
    src.expand();
    await initial;
    hide();
    children.mockClear();
    file = "new.ts";
    send({ type: "filesChanged", parents: ["src", "docs"] });
    send({ type: "filesChanged", parents: ["src"] });
    expect(children).not.toHaveBeenCalled();
    const changed = listed(store, "src/new.ts");
    const leave = store.present();
    expect(children.mock.calls.map(([path]) => path)).toEqual(["src/"]);
    await changed;
    expect(store.model.getItem("src/old.ts")).toBeNull();
    expect(src.isExpanded()).toBe(true);
    leave();
  } finally { dispose(); }
});
