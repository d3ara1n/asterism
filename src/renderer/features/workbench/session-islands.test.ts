import { describe, expect, it } from "vitest";
import type { IslandView, SessionIsland } from "@asterism-app/runtime/shared/workbench";
import { IslandStrip, type IslandSpec, type StripIsland } from "../../shared/weave/Weave";
import { bindSessionIslands, persistedArrangement, type PersistedIslands } from "./session-islands";

const root = "main-view";
const sessionId = "00000000-0000-4000-8000-000000000001";

const specOf = (key: string, restore?: IslandView): IslandSpec => ({
  key,
  label: key,
  width: { min: 400, grow: 1 },
  restore,
  render: () => null,
});

const stripIsland = (id: string, key: string, owner: string | null, restore?: IslandView, size: number | null = null): StripIsland => {
  const { key: specKey, ...content } = specOf(key, restore);
  return { id, key: specKey, owner, size, spec: content };
};

const flushMicrotasks = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

const viewKey = (view: IslandView) => view.kind === "object"
  ? `object:${view.objectId}`
  : `resource:${view.resourceId}:${view.location}`;

describe("persistedArrangement", () => {
  it("drops temporary islands and temporary owners while keeping root and surviving owners across arbitrary order", () => {
    const fileView: IslandView = { kind: "resource", resourceId: "dir", location: "a.ts" };
    const dirView: IslandView = { kind: "object", objectId: "dir" };
    const childFromTemp: IslandView = { kind: "resource", resourceId: "dir", location: "b.ts" };
    // File was dragged left of its opener (dir), and another file was opened from a temporary diff island.
    const result = persistedArrangement({
      islands: [
        stripIsland("file-a", "file:a", "dir-island", fileView, 720),
        stripIsland("diff", "diff:a", "dir-island"),
        stripIsland("dir-island", "object:dir", root, dirView),
        stripIsland("file-b", "file:b", "diff", childFromTemp),
      ],
      focus: "file-a",
      rootVisible: false,
    }, root);

    expect(result).toEqual({
      islands: [
        { id: "file-a", owner: "dir-island", size: 720, view: fileView },
        { id: "dir-island", owner: root, size: null, view: dirView },
        { id: "file-b", owner: null, size: null, view: childFromTemp },
      ],
      focusedIslandId: "file-a",
      canvasVisible: false,
    });
  });

  it("clears focus on temporary islands or the root and forces canvasVisible when only temporary islands exist", () => {
    const dirView: IslandView = { kind: "object", objectId: "dir" };
    expect(persistedArrangement({
      islands: [
        stripIsland("dir-island", "object:dir", root, dirView),
        stripIsland("diff", "diff:a", "dir-island"),
      ],
      focus: "diff",
      rootVisible: false,
    }, root)).toMatchObject({ focusedIslandId: null, canvasVisible: false });

    expect(persistedArrangement({
      islands: [stripIsland("diff", "diff:a", root)],
      focus: "diff",
      rootVisible: false,
    }, root)).toEqual({ islands: [], focusedIslandId: null, canvasVisible: true });

    expect(persistedArrangement({
      islands: [stripIsland("dir-island", "object:dir", root, dirView)],
      focus: root,
      rootVisible: true,
    }, root)).toMatchObject({ focusedIslandId: null, canvasVisible: true });
  });
});

describe("bindSessionIslands", () => {
  const resolveEntry = async (entry: SessionIsland) => specOf(viewKey(entry.view), entry.view);

  it("remaps saved owners and focus onto fresh instance IDs without an initial write, then persists only layout changes", async () => {
    const strip = new IslandStrip();
    const saves: PersistedIslands[] = [];
    const fileView: IslandView = { kind: "resource", resourceId: "dir", location: "a.ts" };
    const dirView: IslandView = { kind: "object", objectId: "dir" };
    const initial: PersistedIslands = {
      islands: [
        // Child placed left of its opener before saving.
        { id: "saved-file", owner: "saved-dir", size: 600, view: fileView },
        { id: "saved-dir", owner: root, size: null, view: dirView },
      ],
      focusedIslandId: "saved-file",
      canvasVisible: false,
    };

    const cleanup = bindSessionIslands({ strip, root, sessionId, initial, resolve: resolveEntry, save: next => saves.push(next) });
    await flushMicrotasks();

    const restored = strip.getSnapshot();
    expect(saves).toEqual([]);
    expect(restored.scope?.id).toBe(sessionId);
    expect(restored.rootVisible).toBe(false);
    expect(restored.islands).toHaveLength(2);
    const [fileIsland, dirIsland] = restored.islands;
    expect(fileIsland!.id).not.toBe("saved-file");
    expect(fileIsland!.owner).toBe(dirIsland!.id);
    expect(fileIsland!.size).toBe(600);
    expect(dirIsland!.owner).toBe(root);
    expect(restored.focus).toBe(fileIsland!.id);

    // Metadata updates and temporary islands do not trigger persistence.
    strip.set({
      islands: [
        { ...fileIsland!, dirty: true, spec: { ...fileIsland!.spec, label: "renamed" } },
        dirIsland!,
        stripIsland("temp-diff", "diff:a", dirIsland!.id),
      ],
    });
    expect(saves).toEqual([]);

    // Reordering, resizing, and revealing the canvas each persist once.
    strip.move(dirIsland!.id, 0);
    expect(saves).toHaveLength(1);
    expect(saves[0]!.islands.map(item => item.id)).toEqual([dirIsland!.id, fileIsland!.id]);
    expect(saves[0]!.focusedIslandId).toBe(dirIsland!.id);

    strip.resize(dirIsland!.id, 900);
    expect(saves).toHaveLength(2);
    expect(saves[1]!.islands[0]!.size).toBe(900);

    strip.set({ rootVisible: true, focus: root });
    expect(saves).toHaveLength(3);
    expect(saves[2]!.canvasVisible).toBe(true);
    expect(saves[2]!.focusedIslandId).toBeNull();

    cleanup();
  });

  it("ignores strip changes from an overlapping mount for the same session while resuming after a cancelled leave", async () => {
    const strip = new IslandStrip();
    const firstSaves: PersistedIslands[] = [];
    const secondSaves: PersistedIslands[] = [];
    const agentView: IslandView = { kind: "object", objectId: "agent" };
    const initial: PersistedIslands = {
      islands: [{ id: "saved-agent", owner: root, size: null, view: agentView }],
      focusedIslandId: "saved-agent",
      canvasVisible: false,
    };

    const cleanupFirst = bindSessionIslands({ strip, root, sessionId, initial, resolve: resolveEntry, save: next => firstSaves.push(next) });
    await flushMicrotasks();

    // Navigation clears scope before closing; cancelling navigation restores the exact scope and resumes persistence.
    const previousScope = strip.getSnapshot().scope;
    strip.set({ scope: null });
    strip.set({ rootVisible: true });
    expect(firstSaves).toEqual([]);

    strip.set({ scope: previousScope });
    expect(firstSaves).toHaveLength(1);
    expect(firstSaves[0]!.canvasVisible).toBe(true);

    // Leaving and quickly re-entering the same session before the exiting mount cleans up hands strip ownership to the new mount.
    strip.set({ scope: null, islands: [], focus: root, rootVisible: true });
    const cleanupSecond = bindSessionIslands({ strip, root, sessionId, initial, resolve: resolveEntry, save: next => secondSaves.push(next) });
    await flushMicrotasks();

    const activeAgent = strip.getSnapshot().islands[0]!;
    strip.resize(activeAgent.id, 840);
    expect(firstSaves).toHaveLength(1);
    expect(secondSaves).toHaveLength(1);
    expect(secondSaves[0]!.islands[0]!.size).toBe(840);

    cleanupFirst();
    cleanupSecond();
  });

  it("preserves islands opened during async restoration and abandons restoration when cleaned up early", async () => {
    const strip = new IslandStrip();
    const saves: PersistedIslands[] = [];
    const agentView: IslandView = { kind: "object", objectId: "agent" };
    const fileView: IslandView = { kind: "resource", resourceId: "dir", location: "a.ts" };
    let finishResolve!: (spec: IslandSpec | null) => void;
    const pending = new Promise<IslandSpec | null>(resolve => { finishResolve = resolve; });

    const cleanup = bindSessionIslands({
      strip, root, sessionId,
      initial: { islands: [{ id: "saved-file", owner: root, size: null, view: fileView }], focusedIslandId: "saved-file", canvasVisible: false },
      resolve: () => pending,
      save: next => saves.push(next),
    });

    // User opens an object island before async restoration finishes.
    const liveAgent = stripIsland("live-agent", "object:agent", root, agentView);
    strip.set({ islands: [liveAgent], focus: liveAgent.id, rootVisible: true });

    finishResolve(specOf(viewKey(fileView), fileView));
    await flushMicrotasks();

    const state = strip.getSnapshot();
    expect(state.islands.map(item => item.key)).toEqual([viewKey(fileView), "object:agent"]);
    expect(state.focus).toBe("live-agent");
    expect(state.rootVisible).toBe(true);
    expect(saves).toHaveLength(1);
    expect(saves[0]!.islands.map(item => item.view)).toEqual([fileView, agentView]);
    expect(saves[0]!.focusedIslandId).toBe("live-agent");
    expect(saves[0]!.canvasVisible).toBe(true);
    cleanup();

    // Cleanup before an async restore settles must not overwrite the strip.
    const nextStrip = new IslandStrip();
    let resolveLate!: (spec: IslandSpec | null) => void;
    const late = new Promise<IslandSpec | null>(resolve => { resolveLate = resolve; });
    const cancel = bindSessionIslands({
      strip: nextStrip, root, sessionId,
      initial: { islands: [{ id: "saved-file", owner: root, size: null, view: fileView }], focusedIslandId: "saved-file", canvasVisible: false },
      resolve: () => late,
      save: () => { throw new Error("Cancelled restoration must not save."); },
    });
    cancel();
    resolveLate(specOf(viewKey(fileView), fileView));
    await flushMicrotasks();
    expect(nextStrip.getSnapshot().islands).toEqual([]);
    expect(nextStrip.getSnapshot().scope).toBeNull();
  });
});
