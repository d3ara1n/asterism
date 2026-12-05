import { referenceMarkdown, resourceUrl } from "@asterism-app/sdk/contracts";

export interface TreeEntry { name: string; directory: boolean }

/**
 * Tree paths follow the file-tree model's canonical form: root-relative, '/'-separated, directories end in '/'.
 * The root directory is the empty string.
 */
export function childPath(directory: string, entry: TreeEntry): string {
  return `${directory}${entry.name}${entry.directory ? "/" : ""}`;
}

/** The directory key containing `path`; root children return the empty string. */
export function parentOf(path: string): string {
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const slash = trimmed.lastIndexOf("/");
  return slash < 0 ? "" : trimmed.slice(0, slash + 1);
}

/** A loaded ancestor listing proves absence; an unloaded parent alone leaves the path unknown. */
export function isKnownMissing(children: ReadonlyMap<string, readonly TreeEntry[]>, path: string): boolean {
  while (path !== "") {
    const parent = parentOf(path);
    const entries = children.get(parent);
    if (entries && !entries.some(entry => childPath(parent, entry) === path)) return true;
    path = parent;
  }
  return false;
}

/** Every path reachable through loaded directories, parents before their descendants. */
export function loadedPaths(children: ReadonlyMap<string, readonly TreeEntry[]>): string[] {
  const paths: string[] = [];
  const visit = (directory: string) => {
    for (const entry of children.get(directory) ?? []) {
      const path = childPath(directory, entry);
      paths.push(path);
      if (entry.directory) visit(path);
    }
  };
  visit("");
  return paths;
}

/**
 * Case-insensitive substring filter over full paths. A matching path keeps its ancestors visible;
 * a matching directory therefore keeps every loaded descendant visible. An empty query keeps all paths.
 */
export function filterPaths(paths: readonly string[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...paths];
  const visible = new Set<string>();
  for (const path of paths) {
    const bare = path.endsWith("/") ? path.slice(0, -1) : path;
    if (!bare.toLowerCase().includes(needle)) continue;
    visible.add(path);
    for (let slash = bare.indexOf("/"); slash >= 0; slash = bare.indexOf("/", slash + 1)) visible.add(bare.slice(0, slash + 1));
  }
  return paths.filter(path => visible.has(path));
}

export type TreeOperation = { type: "add"; path: string } | { type: "remove"; path: string; recursive: boolean };

/**
 * Operations that turn `previous` into `next`. Both lists keep parents before descendants.
 * A removed directory removes its subtree, so its removed descendants are not listed again.
 */
export function diffPaths(previous: readonly string[], next: readonly string[]): TreeOperation[] {
  const kept = new Set(next);
  const known = new Set(previous);
  const operations: TreeOperation[] = [];
  let removedRoot: string | null = null;
  for (const path of previous) {
    if (kept.has(path)) continue;
    if (removedRoot !== null && path.startsWith(removedRoot)) continue;
    const directory = path.endsWith("/");
    operations.push({ type: "remove", path, recursive: directory });
    removedRoot = directory ? path : null;
  }
  for (const path of next) if (!known.has(path)) operations.push({ type: "add", path });
  return operations;
}

/** Remap a canonical tree path when `from` (file or trailing-slash directory) is renamed to `to`. */
export function remapTreePath(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (from.endsWith("/") && path.startsWith(from)) return `${to}${path.slice(from.length)}`;
  return path;
}

/** Rekey loaded directory listings after an optimistic or reverted rename of a file or directory. */
export function renameTreeChildren(children: ReadonlyMap<string, readonly TreeEntry[]>, from: string, to: string): Map<string, readonly TreeEntry[]> {
  const parent = parentOf(from);
  const nextBare = to.endsWith("/") ? to.slice(0, -1) : to;
  const slash = nextBare.lastIndexOf("/");
  const nextName = slash < 0 ? nextBare : nextBare.slice(slash + 1);
  const next = new Map<string, readonly TreeEntry[]>();
  for (const [key, entries] of children) {
    const mappedKey = remapTreePath(key, from, to);
    if (key === parent) {
      next.set(mappedKey, entries.map(entry => childPath(parent, entry) === from ? { ...entry, name: nextName } : entry));
    } else {
      next.set(mappedKey, entries);
    }
  }
  return next;
}

/** Encode selected tree paths as space-separated Markdown reference links for cross-resource drag transfer. */
export function referenceDragPayload(resourceId: string, paths: readonly string[]): string {
  return paths
    .map(path => path.endsWith("/") ? path.slice(0, -1) : path)
    .filter(Boolean)
    .map(location => {
      const slash = location.lastIndexOf("/");
      const label = slash < 0 ? location : location.slice(slash + 1);
      return referenceMarkdown(label, resourceUrl(resourceId, location));
    })
    .join(" ");
}
