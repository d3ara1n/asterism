import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { TextEditorNavigation } from "../editor/navigation.ts";
import type { DirectoryDiffScope } from "./diff-hunks.ts";
import type { TreeStore } from "./tree-store.ts";

export interface FileEditorTabRequest {
  readonly kind: "file";
  readonly resource: ResourceRef;
  readonly path: string;
  readonly navigation?: TextEditorNavigation;
}

export interface DiffEditorTabRequest {
  readonly kind: "diff";
  readonly resource: ResourceRef;
  readonly path: string;
  readonly store: TreeStore;
  readonly scope?: DirectoryDiffScope;
}

export type EditorTabRequest = FileEditorTabRequest | DiffEditorTabRequest;

export type EditorTab = EditorTabRequest & {
  readonly id: string;
};

export interface TabbedEditorState {
  readonly tabs: readonly EditorTab[];
  readonly activeId: string | null;
}

export function editorTabId(tab: Pick<EditorTabRequest, "kind" | "resource" | "path">): string {
  return `${tab.kind}:${tab.resource.sessionId}:${tab.resource.id}:${tab.path}`;
}

export function tabbedEditorIslandKey(sessionId: string): string {
  return `editor-tabs:${sessionId}`;
}

export function standaloneEditorIslandKey(tab: Pick<EditorTabRequest, "kind" | "resource" | "path">): string {
  return editorTabId(tab);
}

export function openEditorTab(state: TabbedEditorState, request: EditorTabRequest): TabbedEditorState {
  const id = editorTabId(request);
  const index = state.tabs.findIndex(tab => tab.id === id);
  if (index >= 0) {
    const existing = state.tabs[index]!;
    const updated: EditorTab = request.kind === "file" && existing.kind === "file"
      ? { ...existing, navigation: request.navigation ?? existing.navigation }
      : request.kind === "diff" && existing.kind === "diff"
        ? { ...existing, store: request.store, scope: request.scope ?? existing.scope }
        : { ...request, id };
    const tabs = state.tabs.slice();
    tabs[index] = updated;
    return { tabs, activeId: id };
  }
  return { tabs: [...state.tabs, { ...request, id }], activeId: id };
}

export function closeEditorTab(state: TabbedEditorState, id: string): TabbedEditorState {
  const index = state.tabs.findIndex(tab => tab.id === id);
  if (index < 0) return state;
  const tabs = [...state.tabs.slice(0, index), ...state.tabs.slice(index + 1)];
  if (!tabs.length) return { tabs, activeId: null };
  if (state.activeId !== id) return { tabs, activeId: state.activeId };
  const next = tabs[Math.min(index, tabs.length - 1)]!;
  return { tabs, activeId: next.id };
}

export function removeResourceEditorTabs(state: TabbedEditorState, sessionId: string, disappearedIds: readonly string[]): TabbedEditorState {
  if (!disappearedIds.length) return state;
  const removed = new Set(disappearedIds);
  let next = state;
  for (const tab of state.tabs) {
    if (tab.resource.sessionId === sessionId && removed.has(tab.resource.id)) {
      next = closeEditorTab(next, tab.id);
    }
  }
  return next;
}

/**
 * Produce concise tab labels using basenames by default, adding the shortest distinguishing
 * parent segments when multiple open tabs share the same filename.
 */
export function editorTabLabels(tabs: readonly Pick<EditorTab, "id" | "path">[]): Map<string, string> {
  const segmentsById = new Map<string, string[]>();
  const groups = new Map<string, string[]>();

  for (const tab of tabs) {
    const normalized = tab.path.replaceAll("\\", "/").replace(/\/+$/u, "");
    const segments = normalized ? normalized.split("/").filter(Boolean) : [tab.path || "."];
    const base = segments.at(-1) ?? tab.path;
    segmentsById.set(tab.id, segments);
    const list = groups.get(base);
    if (list) list.push(tab.id);
    else groups.set(base, [tab.id]);
  }

  const labels = new Map<string, string>();
  for (const [base, ids] of groups) {
    if (ids.length === 1) {
      labels.set(ids[0]!, base);
      continue;
    }
    for (const id of ids) {
      const segments = segmentsById.get(id)!;
      let chosen = segments.join("/");
      for (let depth = 2; depth <= segments.length; depth++) {
        const candidate = segments.slice(-depth).join("/");
        const collides = ids.some(otherId => otherId !== id && segmentsById.get(otherId)!.slice(-depth).join("/") === candidate);
        if (!collides) {
          chosen = candidate;
          break;
        }
      }
      labels.set(id, chosen);
    }
  }
  return labels;
}
