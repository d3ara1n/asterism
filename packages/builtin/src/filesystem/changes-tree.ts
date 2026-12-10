import { FileTree, type FileTreeDirectoryHandle, type FileTreeLabelsOption } from "@pierre/trees";
import { buildChanges, type ChangeEntry } from "./changes-model.ts";
import { diffPaths } from "./tree-model.ts";

export type ChangeFilterMode = "all" | "staged" | "unstaged";

/** Directory-only projection of Git entries; summary directories remain terminal model leaves. */
export class ChangesTree {
  readonly model = new FileTree({
    paths: [], initialExpansion: "open", flattenEmptyDirectories: true, itemHeight: 28, stickyFolders: true,
    icons: { set: "complete", colored: false }, fileTreeSearchMode: "hide-non-matches",
    dragAndDrop: { canDrop: () => false },
    renderRowDecoration: ({ item }) => {
      const entry = this.entries.get(item.path);
      if (!entry) return null;
      if (entry.path.endsWith("/")) return { text: "/" };
      if (this.mode === "all" && entry.staged) {
        return { text: entry.unstaged ? "S·U" : "S" };
      }
      return null;
    },
  });
  private entries = new Map<string, ChangeEntry>();
  private paths: string[] = [];
  private mode: ChangeFilterMode = "all";

  entry(path: string) { return this.entries.get(path); }
  setLabels(labels: FileTreeLabelsOption) { this.model.setLabels(labels); }

  update(files: readonly ChangeEntry[], mode: ChangeFilterMode = "all") {
    this.mode = mode;
    const filtered = mode === "staged"
      ? files.filter(entry => entry.staged != null).map(entry => ({ ...entry, status: entry.staged! }))
      : mode === "unstaged"
        ? files.filter(entry => entry.unstaged != null).map(entry => ({ ...entry, status: entry.unstaged! }))
        : files;
    const tree = buildChanges(filtered);
    const operations = diffPaths(this.paths, tree.paths);
    this.entries = tree.entries;
    if (operations.length > 0) this.model.batch(operations);
    this.paths = tree.paths;
    // Keep newly added change folders expanded so deep edits stay immediately visible.
    for (const op of operations) {
      if (op.type !== "add" || !op.path.endsWith("/")) continue;
      const item = this.model.getItem(op.path);
      if (item?.isDirectory() && !(item as FileTreeDirectoryHandle).isExpanded()) {
        (item as FileTreeDirectoryHandle).expand();
      }
    }
    this.model.setGitStatus([...tree.entries].map(([path, entry]) => ({ path, status: entry.status })));
  }

  /** Return whether a nonempty changes list has no matches for the current filter. */
  filter(query: string): boolean {
    const value = query.trim();
    this.model.setSearch(value || null);
    return this.entries.size > 0 && value !== "" && this.model.getSearchMatchingPaths().length === 0;
  }

  dispose() { this.model.cleanUp(); }
}
