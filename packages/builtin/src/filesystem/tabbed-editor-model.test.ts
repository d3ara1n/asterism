import { describe, expect, it } from "vitest";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import {
  closeEditorTab, editorTabId, editorTabLabels, openEditorTab, removeResourceEditorTabs,
  type EditorTabRequest, type TabbedEditorState,
} from "./tabbed-editor-model.ts";

const dirA: ResourceRef = { sessionId: "s1", id: "dir-a", kind: "asterism.builtin/directory" };
const dirB: ResourceRef = { sessionId: "s1", id: "dir-b", kind: "asterism.builtin/directory" };

const fileReq = (resource: ResourceRef, path: string, line?: number): EditorTabRequest => ({
  kind: "file", resource, path, ...(line ? { navigation: { startLine: line, endLine: line } } : {}),
});

describe("tabbed editor state model", () => {
  it("opens new tabs, activates existing ones, and updates navigation targets", () => {
    const empty: TabbedEditorState = { tabs: [], activeId: null };
    const first = openEditorTab(empty, fileReq(dirA, "src/a.ts"));
    const second = openEditorTab(first, fileReq(dirA, "src/b.ts"));
    expect(second.tabs.map(tab => tab.path)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(second.activeId).toBe(editorTabId(fileReq(dirA, "src/b.ts")));

    const reopened = openEditorTab(second, fileReq(dirA, "src/a.ts", 42));
    expect(reopened.tabs).toHaveLength(2);
    expect(reopened.activeId).toBe(editorTabId(fileReq(dirA, "src/a.ts")));
    expect(reopened.tabs[0]?.kind === "file" ? reopened.tabs[0].navigation : undefined).toEqual({ startLine: 42, endLine: 42 });
  });

  it("selects the next neighbor when closing the active tab, or previous when closing the last tab", () => {
    let state: TabbedEditorState = { tabs: [], activeId: null };
    state = openEditorTab(state, fileReq(dirA, "a.ts"));
    state = openEditorTab(state, fileReq(dirA, "b.ts"));
    state = openEditorTab(state, fileReq(dirA, "c.ts"));

    // Activate middle tab and close it -> selects right neighbor (c.ts)
    state = openEditorTab(state, fileReq(dirA, "b.ts"));
    state = closeEditorTab(state, editorTabId(fileReq(dirA, "b.ts")));
    expect(state.tabs.map(tab => tab.path)).toEqual(["a.ts", "c.ts"]);
    expect(state.activeId).toBe(editorTabId(fileReq(dirA, "c.ts")));

    // Close rightmost active tab -> falls back to left neighbor (a.ts)
    state = closeEditorTab(state, editorTabId(fileReq(dirA, "c.ts")));
    expect(state.activeId).toBe(editorTabId(fileReq(dirA, "a.ts")));

    // Close final tab -> activeId becomes null
    state = closeEditorTab(state, editorTabId(fileReq(dirA, "a.ts")));
    expect(state).toEqual({ tabs: [], activeId: null });
  });

  it("removes tabs belonging to disappeared resources in the matching session", () => {
    let state: TabbedEditorState = { tabs: [], activeId: null };
    state = openEditorTab(state, fileReq(dirA, "a.ts"));
    state = openEditorTab(state, fileReq(dirB, "b.ts"));
    const next = removeResourceEditorTabs(state, "s1", ["dir-b"]);
    expect(next.tabs.map(tab => tab.path)).toEqual(["a.ts"]);
    expect(next.activeId).toBe(editorTabId(fileReq(dirA, "a.ts")));
  });
});

describe("editorTabLabels", () => {
  it("uses basenames when unique and adds the shortest distinguishing parent segments on collisions", () => {
    const labels = editorTabLabels([
      { id: "1", path: "src/app/index.ts" },
      { id: "2", path: "src/worker/index.ts" },
      { id: "3", path: "README.md" },
      { id: "4", path: "packages/a/src/utils/index.ts" },
      { id: "5", path: "packages/b/src/utils/index.ts" },
    ]);
    expect(labels.get("3")).toBe("README.md");
    expect(labels.get("1")).toBe("app/index.ts");
    expect(labels.get("2")).toBe("worker/index.ts");
    expect(labels.get("4")).toBe("a/src/utils/index.ts");
    expect(labels.get("5")).toBe("b/src/utils/index.ts");
  });
});
