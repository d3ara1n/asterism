import { useEffect, useSyncExternalStore } from "react";
import { useIsPresent } from "motion/react";
import { FileTree, type FileTreeDirectoryHandle, type FileTreeLabelsOption, type FileTreeRenameEvent } from "@pierre/trees";
import { useCardPresentationActive, useRendererCalls, useRendererResource, type RendererResourceContext } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { failureDisplay } from "@asterism-app/sdk/ui";
import type { DirectoryWatchEvent, GitSummary } from "./contract.ts";
import { sameChanges } from "./changes-model.ts";
import { ChangesTree, type ChangeFilterMode } from "./changes-tree.ts";
import { filesystemMessages as messages } from "../messages/filesystem.ts";
import { childPath, diffPaths, filterPaths, isKnownMissing, loadedPaths, parentOf, remapTreePath, renameTreeChildren, type TreeEntry } from "./tree-model.ts";

type Calls = ReturnType<typeof useRendererCalls>;
type TreeWatch = { refresh(): void; close(): void };

export type ChangeViewMode = "list" | "tree";

/** Resource implementations supply one-level reads and, optionally, git state, inline renaming, and bounded path search. Paths use '.' for the root. */
export interface TreeSource {
  children(path: string, signal: AbortSignal): Promise<{ entries: TreeEntry[] }>;
  watch?(receive: (event: DirectoryWatchEvent) => void): TreeWatch;
  rename?(path: string, name: string, signal: AbortSignal): Promise<{ path: string }>;
  search?(query: string, signal: AbortSignal): Promise<{ paths: string[]; limited: boolean }>;
}

export interface TreeState {
  mode: "files" | "changes";
  changeView: ChangeViewMode;
  changeFilter: ChangeFilterMode;
  stagedCount: number;
  unstagedCount: number;
  git: GitSummary | null | undefined;
  gitRefreshing: boolean;
  gitFailure: UiText | null;
  watchFailure: UiText | null;
  changeNoMatches: boolean;
  refreshing: boolean;
  /** Root read failure; the tree has no content. */
  error: UiText | null;
  /** Subdirectory read failure; loaded content stays visible. */
  failure: UiText | null;
  empty: boolean;
  noMatches: boolean;
  query: string;
  /** Full-directory search results when `query` is non-empty in Files mode and `source.search` is available. */
  searchResults: readonly string[] | null;
  searchLoading: boolean;
  searchLimited: boolean;
  searchError: UiText | null;
  hasExpanded: boolean;
  changes: { added: number; removed: number } | null;
}

/** Whether `path` is reachable through loaded directory listings in `children`. */
function listedIn(children: ReadonlyMap<string, readonly TreeEntry[]>, path: string): boolean {
  if (path === "") return true;
  const parent = parentOf(path);
  return (children.get(parent)?.some(entry => childPath(parent, entry) === path) ?? false) && listedIn(children, parent);
}
const depth = (path: string) => path.split("/").length;

/** Filter already-loaded file paths locally for immediate feedback while the bounded backend search debounces. */
function localLoadedFileMatches(children: ReadonlyMap<string, readonly TreeEntry[]>, query: string): string[] {
  const tokens = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (!tokens.length) return [];
  const matches: string[] = [];
  for (const path of loadedPaths(children)) {
    if (path.endsWith("/")) continue;
    const lower = path.toLowerCase();
    if (tokens.every(token => lower.includes(token))) matches.push(path);
    if (matches.length >= 200) break;
  }
  return matches;
}

/**
 * Card tree state: directories load lazily when first expanded, refresh re-reads loaded directories, and
 * full-directory search runs bounded, cancellable backend queries without mutating the lazy tree cache.
 */
export class TreeStore {
  readonly model: FileTree;
  readonly changeTree: ChangesTree | undefined;
  readonly canRename: boolean;
  readonly canSearch: boolean;
  private readonly gitRefreshListeners = new Set<() => void>();
  private users = 0;
  private presentations = 0;
  private disposed = false;
  private renaming: string | undefined;
  private renameErrorHandler: ((error: UiText) => void) | undefined;
  private watch: TreeWatch | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private searchController: AbortController | null = null;
  /** A first read or watch gap requires all listings; otherwise retain only affected tree keys. */
  private invalidated: Set<string> | null = null;
  private searchDue = false;
  private gitTreeDue = false;
  /** Explicit reads survive a change of presentation. null queues a full listing read. */
  private queuedListings: Set<string> | null = new Set();
  private state: TreeState = {
    mode: "files", changeView: "list", changeFilter: "all", stagedCount: 0, unstagedCount: 0,
    query: "", git: undefined, gitRefreshing: false, gitFailure: null, changes: null,
    refreshing: false, error: null, failure: null, watchFailure: null,
    empty: false, noMatches: false, changeNoMatches: false,
    searchResults: null, searchLoading: false, searchLimited: false, searchError: null,
    hasExpanded: false,
  };
  private children = new Map<string, readonly TreeEntry[]>();
  /** Directories the user left expanded, including ones currently hidden by the filter or a collapsed ancestor. */
  private expanded = new Set<string>();
  /** Directories whose ancestors are all expanded in the model, as of the last observation. */
  private rendered = new Set<string>();
  /** In-flight listings belong to the paths actually read, not to the movable tree cache. */
  private readonly pending = new Map<string, AbortController>();
  /** A failed listing suppresses lazy reads only until the user collapses the directory. */
  private failed = new Set<string>();
  private visible: string[] = [];
  private applying = false;
  private controller: AbortController | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: () => void;
  private source: TreeSource | undefined;

  constructor(source: TreeSource) {
    this.source = source;
    this.canRename = typeof source.rename === "function";
    this.canSearch = typeof source.search === "function";
    this.model = new FileTree({
      paths: [], initialExpansion: "closed", itemHeight: 28, stickyFolders: true,
      icons: { set: "complete", colored: false },
      dragAndDrop: { canDrop: () => false },
      renaming: this.canRename ? {
        canRename: () => !this.renaming && this.state.mode === "files",
        onRename: event => { void this.commitRename(event); },
        onError: message => { this.renameErrorHandler?.(message); },
      } : false,
    });
    this.changeTree = source.watch ? new ChangesTree() : undefined;
    this.unsubscribe = this.model.subscribe(() => this.observe());
  }

  setLabels(labels: FileTreeLabelsOption) {
    this.model.setLabels(labels);
    this.changeTree?.setLabels(labels);
  }
  setRenameErrorHandler(handler: ((error: UiText) => void) | undefined) {
    this.renameErrorHandler = handler;
  }

  private remapCachedPaths(from: string, to: string) {
    const move = (path: string) => remapTreePath(path, from, to);
    const remap = (paths: Set<string>) => new Set([...paths].map(move));
    const parent = parentOf(from);
    // A parent read could undo the optimistic move. Requeue interrupted refreshes;
    // first reads resume from the model's expansion intent once the rename settles.
    this.queuedListings?.add(parent);
    for (const [path, controller] of this.pending) {
      if (path !== parent && move(path) === path) continue;
      controller.abort();
      this.pending.delete(path);
      if (this.children.has(path) || this.failed.has(path)) this.queuedListings?.add(path);
    }
    this.children = renameTreeChildren(this.children, from, to);
    this.expanded = remap(this.expanded);
    this.rendered = remap(this.rendered);
    this.failed = remap(this.failed);
    this.visible = this.visible.map(move);
    if (this.invalidated) this.invalidated = remap(this.invalidated);
    if (this.queuedListings) this.queuedListings = remap(this.queuedListings);
  }

  private async commitRename({ sourcePath, destinationPath, isFolder }: FileTreeRenameEvent) {
    const source = this.source;
    if (!source?.rename || !this.controller) return;
    const from = isFolder ? `${sourcePath}/` : sourcePath;
    const to = isFolder ? `${destinationPath}/` : destinationPath;
    const slash = destinationPath.lastIndexOf("/");
    const nextName = slash < 0 ? destinationPath : destinationPath.slice(slash + 1);
    // FileTreeController calls onRename right before its own optimistic model.move(from, to); mirror the move in cached state now.
    this.remapCachedPaths(from, to);
    this.renaming = to;
    const { signal } = this.controller;
    try {
      await source.rename(sourcePath, nextName, signal);
      if (signal.aborted) return;
      this.watch?.refresh();
    } catch (error) {
      if (signal.aborted) return;
      this.applying = true;
      try { this.model.move(to, from); } catch { /* The queued parent listing reconciles the tree. */ }
      finally { this.applying = false; }
      this.remapCachedPaths(to, from);
      this.renameErrorHandler?.(failureDisplay(error, messages.renameFailed));
    } finally {
      if (!signal.aborted) {
        this.renaming = undefined;
        void this.flushListings();
        this.observe();
      }
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getState = () => this.state;
  onGitRefresh(listener: () => void) { this.gitRefreshListeners.add(listener); return () => { this.gitRefreshListeners.delete(listener); }; }
  setMode(mode: TreeState["mode"]) {
    if (this.state.mode === mode) return;
    this.setState({ mode });
    if (mode === "files") {
      void this.refreshFiles();
      if (this.canSearch && this.state.query.trim()) this.scheduleSearch(this.state.query, true);
    } else {
      this.cancelSearch();
    }
  }
  setChangeView(changeView: ChangeViewMode) {
    if (this.state.changeView === changeView) return;
    this.setState({ changeView });
  }
  setChangeFilter(changeFilter: ChangeFilterMode) {
    if (this.state.changeFilter === changeFilter) return;
    this.changeTree?.update(this.state.git?.files ?? [], changeFilter);
    this.setState({ changeFilter });
    this.updateChangeFilter();
  }

  /** Collapse every currently expanded directory in Files mode without discarding loaded metadata. */
  collapseAll() {
    if (this.expanded.size === 0) return;
    const toCollapse = [...this.expanded];
    this.expanded.clear();
    this.failed.clear();
    this.applying = true;
    try {
      for (const path of toCollapse) {
        const dir = this.directory(path);
        if (dir?.isExpanded()) dir.collapse();
      }
    } finally {
      this.applying = false;
    }
    this.rendered.clear();
    this.setState({ hasExpanded: false });
    this.observe();
  }

  /** The title and body share a watch, independent of whether listings are currently presented. */
  acquire(source: TreeSource | undefined = this.source) {
    if (this.disposed || !source) return () => {};
    this.source = source;
    this.users++;
    if (!this.controller) {
      this.controller = new AbortController();
      const { signal } = this.controller;
      this.watch = source.watch?.(event => { if (!signal.aborted) this.receive(event); });
    }
    return () => {
      if (--this.users > 0) return;
      // Moving a card into an island can synchronously replace its mounted consumers.
      queueMicrotask(() => { if (this.users === 0 && !this.disposed) this.pause(); });
    };
  }

  /** Only presented bodies consume automatic listing and path-search invalidations. */
  present() {
    if (++this.presentations === 1) {
      this.syncGitTree();
      this.syncFiles();
      if (this.state.mode === "files" && this.expanded.size && !this.state.refreshing) this.observe();
    }
    return () => {
      if (--this.presentations > 0) return;
      clearTimeout(this.timer);
      this.timer = undefined;
      if (this.searchTimer !== undefined) {
        clearTimeout(this.searchTimer);
        this.searchTimer = undefined;
        this.searchDue = true;
      }
    };
  }

  private receive(event: DirectoryWatchEvent) {
    switch (event.type) {
      case "filesChanged":
        if (this.state.mode !== "files") return;
        this.requestListings(event.parents);
        if (this.canSearch && this.state.query.trim()) this.searchDue = true;
        this.syncFiles();
        return;
      case "watchReady":
        if (this.state.watchFailure) {
          this.setState({ watchFailure: null });
          // Cover changes during the gap before the recovered subscriptions were installed.
          this.invalidated = null;
          if (this.canSearch && this.state.query.trim()) this.searchDue = true;
          this.syncFiles();
        }
        return;
      case "watchError": this.setState({ watchFailure: messages.directoryWatchFailed }); return;
      case "gitReading": this.setState({ gitRefreshing: true }); return;
      case "gitError": this.setState({ gitRefreshing: false, gitFailure: messages.directoryStatusFailed }); break;
      case "gitStatus": {
        const summary = event.summary;
        const files = summary?.files ?? [];
        this.gitTreeDue ||= !sameChanges(this.state.git?.files ?? [], files);
        const stagedCount = files.filter(file => file.staged != null).length;
        const unstagedCount = files.filter(file => file.unstaged != null).length;
        const changes = summary && (summary.added > 0 || summary.removed > 0) ? { added: summary.added, removed: summary.removed } : null;
        this.setState({ git: summary, stagedCount, unstagedCount, gitRefreshing: false, gitFailure: null, changes });
        this.syncGitTree();
        break;
      }
    }
    // An open file diff can change even while the snapshot's status and line totals don't.
    for (const listener of this.gitRefreshListeners) listener();
  }

  private syncGitTree() {
    if (!this.gitTreeDue || !this.presentations) return;
    this.gitTreeDue = false;
    const files = this.state.git?.files ?? [];
    this.changeTree?.update(files, this.state.changeFilter);
    this.model.setGitStatus(files);
    this.updateChangeFilter();
  }

  private tracks(path: string) {
    return !path || this.children.has(path) || this.pending.has(path) || this.failed.has(path);
  }

  private requestListings(parents: readonly string[]) {
    if (!this.invalidated) return;
    for (const parent of parents) {
      // Watch parents are relative paths; tree directory keys have a trailing slash except at root.
      const path = parent ? `${parent}/` : "";
      if (this.tracks(path)) this.invalidated.add(path);
    }
    if (this.presentations && this.invalidated.size && this.timer === undefined) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.syncFiles();
      }, 1000);
    }
  }

  private syncFiles() {
    if (!this.presentations || this.state.mode !== "files") return;
    if (this.searchDue) this.scheduleSearch(this.state.query, false);
    // A running read can finish after the card goes dormant. Keep automatic work out of the explicit queue.
    if (this.renaming || this.state.refreshing || this.timer !== undefined || this.invalidated?.size === 0) return;
    const paths = this.invalidated;
    this.invalidated = new Set();
    void this.refreshFiles(paths ?? undefined);
  }

  private cancelSearch() {
    this.searchDue = false;
    clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    this.searchController?.abort();
    this.searchController = null;
  }

  private scheduleSearch(query: string, immediateLocalPreview: boolean) {
    this.cancelSearch();
    const trimmed = query.trim();
    if (!trimmed) {
      this.setState({ searchResults: null, searchLoading: false, searchLimited: false, searchError: null });
      return;
    }
    if (immediateLocalPreview) {
      this.setState({
        searchResults: localLoadedFileMatches(this.children, trimmed),
        searchLoading: true,
        searchLimited: false,
        searchError: null,
      });
    } else {
      this.setState({ searchLoading: true, searchError: null });
    }
    this.searchTimer = setTimeout(() => {
      this.searchTimer = undefined;
      void this.runSearchQuery(trimmed);
    }, 120);
  }

  private async runSearchQuery(trimmed: string) {
    const source = this.source;
    if (!source?.search || !this.controller || this.state.query.trim() !== trimmed || this.state.mode !== "files") return;
    this.searchController?.abort();
    const controller = new AbortController();
    this.searchController = controller;
    const onParentAbort = () => controller.abort();
    this.controller.signal.addEventListener("abort", onParentAbort, { once: true });
    try {
      const result = await source.search(trimmed, controller.signal);
      if (controller.signal.aborted || this.state.query.trim() !== trimmed) return;
      this.setState({
        searchResults: result.paths,
        searchLoading: false,
        searchLimited: result.limited,
        searchError: null,
      });
    } catch (error) {
      if (controller.signal.aborted || this.state.query.trim() !== trimmed) return;
      this.setState({
        searchLoading: false,
        searchError: failureDisplay(error, messages.directorySearchFailed),
      });
    } finally {
      this.controller?.signal.removeEventListener("abort", onParentAbort);
      if (this.searchController === controller) this.searchController = null;
    }
  }

  private pause() {
    if (!this.controller) return;
    this.cancelSearch();
    this.controller.abort();
    this.controller = null;
    this.watch?.close();
    this.watch = undefined;
    this.source = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.invalidated = null;
    this.searchDue = this.canSearch && !!this.state.query.trim();
    this.queuedListings = new Set();
    this.children.clear();
    this.renaming = undefined;
    for (const controller of this.pending.values()) controller.abort();
    this.pending.clear();
    this.failed.clear();
    this.rendered.clear();
    this.applying = true;
    try {
      this.model.resetPaths([]);
      this.model.setGitStatus(this.state.git?.files ?? []);
    } finally { this.applying = false; }
    this.visible = [];
    this.setState({ refreshing: false, gitRefreshing: false, gitFailure: null, error: null, failure: null,
      watchFailure: null, empty: false, noMatches: false, searchLoading: false, searchError: null });
  }

  setFilter(query: string) {
    this.setState({ query });
    if (this.canSearch) {
      if (this.state.mode === "files") this.scheduleSearch(query, true);
      else if (!query.trim()) this.scheduleSearch("", false);
    } else {
      this.sync();
    }
    this.updateChangeFilter();
  }

  /** Explicit refresh invalidates both lanes, even if the native watcher has failed. */
  refresh(): Promise<void> {
    this.watch?.refresh();
    if (this.canSearch && this.state.mode === "files" && this.state.query.trim()) {
      this.scheduleSearch(this.state.query, false);
    }
    return this.refreshFiles();
  }

  private beginRead(path: string) {
    // An explicit refresh can supersede a first expansion read.
    this.pending.get(path)?.abort();
    const controller = new AbortController();
    this.pending.set(path, controller);
    return controller.signal;
  }

  private refreshFiles(parents?: ReadonlySet<string>) {
    if (!this.controller) return Promise.resolve();
    if (!parents) {
      this.invalidated = new Set();
      this.queuedListings = null;
    } else {
      for (const path of parents) this.queuedListings?.add(path);
    }
    return this.flushListings();
  }

  private async flushListings() {
    const source = this.source;
    if (!this.controller || !source || this.renaming || this.state.refreshing) return;
    const parents = this.queuedListings;
    this.queuedListings = new Set();
    const paths = parents ? [...parents].filter(path => this.tracks(path))
      : [...new Set(["", ...this.children.keys(), ...this.pending.keys(), ...this.failed])];
    if (!paths.length) return this.syncFiles();
    paths.sort((a, b) => depth(a) - depth(b));
    this.setState({ refreshing: true });
    const { signal } = this.controller;
    const reads = paths.map(path => ({ path, signal: this.beginRead(path) }));
    const results = await Promise.allSettled(reads.map(read => source.children(read.path || ".", read.signal)));
    if (signal.aborted) return;
    const next = new Map(this.children);
    const failed = new Set(this.failed);
    let { error, failure } = this.state;
    if (!parents) failure = null;
    reads.forEach(({ path, signal }, index) => {
      if (signal.aborted) return;
      this.pending.delete(path);
      if (!listedIn(next, path)) return;
      const result = results[index]!;
      if (result.status === "fulfilled") {
        next.set(path, result.value.entries);
        failed.delete(path);
        if (!path) error = null;
      } else {
        next.delete(path);
        if (!path) error = failureDisplay(result.reason, messages.directoryReadFailed);
        else if (this.expanded.has(path)) {
          failed.add(path);
          failure = failureDisplay(result.reason, messages.directoryReadFailed);
        }
      }
    });
    // A parent listing can remove an entire cached subtree even if its children weren't reread.
    for (const path of next.keys()) if (!listedIn(next, path)) next.delete(path);
    for (const path of failed) if (!listedIn(next, path)) failed.delete(path);
    this.children = next;
    this.failed = failed;
    this.setState({ refreshing: false, error, failure: failed.size ? failure : null });
    this.sync();
    void this.flushListings();
  }

  private updateChangeFilter() {
    this.setState({ changeNoMatches: this.changeTree?.filter(this.state.query) ?? false });
  }

  dispose() {
    this.disposed = true;
    this.pause();
    this.unsubscribe();
    this.model.cleanUp();
    this.changeTree?.dispose();
    this.gitRefreshListeners.clear();
    this.listeners.clear();
  }

  private setState(patch: Partial<TreeState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Apply loaded listings and (when backend search is absent) local filter to the model as incremental operations. */
  private sync() {
    const listed = loadedPaths(this.children);
    const next = this.canSearch ? listed : filterPaths(listed, this.state.query);
    const operations = diffPaths(this.visible, next);
    if (operations.length > 0) {
      this.applying = true;
      try { this.model.batch(operations); } finally { this.applying = false; }
    }
    this.visible = next;
    const shown = new Set(next);
    for (const path of this.rendered) if (!shown.has(path)) this.rendered.delete(path);
    for (const path of this.expanded) if (isKnownMissing(this.children, path)) this.expanded.delete(path);
    const rootLoaded = this.children.has("");
    this.setState({
      empty: rootLoaded && listed.length === 0,
      noMatches: !this.canSearch && listed.length > 0 && next.length === 0,
      hasExpanded: this.expanded.size > 0,
    });
    this.observe();
  }

  private directory(path: string): FileTreeDirectoryHandle | null {
    const item = this.model.getItem(path);
    return item?.isDirectory() ? item as FileTreeDirectoryHandle : null;
  }
  private isOpen(path: string): boolean { return this.directory(path)?.isExpanded() ?? false; }

  /**
   * Reconcile model expansion with intent. A directory that stayed rendered reports user toggles;
   * a directory that just became rendered (added, revealed, or uncovered by its parent) takes the stored intent.
   */
  private observe() {
    if (this.applying || !this.controller) return;
    this.applying = true;
    try {
      for (const path of this.visible) {
        if (!path.endsWith("/")) continue;
        const parent = parentOf(path);
        if (parent !== "" && !(this.rendered.has(parent) && this.isOpen(parent))) { this.rendered.delete(path); continue; }
        const open = this.isOpen(path);
        if (this.rendered.has(path)) {
          if (open) this.expanded.add(path);
          else if (this.expanded.delete(path)) this.failed.delete(path);
        } else {
          const item = this.directory(path);
          if (item && open !== this.expanded.has(path)) {
            if (open) item.collapse(); else item.expand();
          }
          this.rendered.add(path);
        }
      }
    } finally { this.applying = false; }
    const hasExpanded = this.expanded.size > 0;
    const failure = this.failed.size ? this.state.failure : null;
    if (hasExpanded !== this.state.hasExpanded || failure !== this.state.failure) {
      this.setState({ hasExpanded, failure });
    }
    if (this.presentations && this.state.mode === "files") {
      for (const path of this.rendered) {
        if (this.renaming?.endsWith("/") && path.startsWith(this.renaming)) continue;
        if (this.expanded.has(path) && !this.children.has(path) && !this.pending.has(path) && !this.failed.has(path)) void this.load(path);
      }
    }
  }

  private async load(path: string) {
    const source = this.source;
    if (!this.controller || !source) return;
    const signal = this.beginRead(path);
    let entries: TreeEntry[];
    try { entries = (await source.children(path, signal)).entries; }
    catch (error) {
      if (signal.aborted || !this.expanded.has(path) || !listedIn(this.children, path)) return;
      this.failed.add(path);
      this.setState({ failure: failureDisplay(error, messages.directoryReadFailed) });
      return;
    } finally { if (!signal.aborted) this.pending.delete(path); }
    if (signal.aborted || this.children.has(path) || !listedIn(this.children, path)) return;
    this.children.set(path, entries);
    this.sync();
  }
}

// Keep the retained disposer outside the hook's object and session closure scope.
const disposeTreeStore = (store: TreeStore) => store.dispose();

/** Retained UI intent survives session switches; effects own active reads and native subscriptions. */
export function useTreeStore(key: string, part: "header" | "body",
  createSource: (calls: Calls, resource: RendererResourceContext) => TreeSource) {
  const resource = useRendererResource();
  const calls = useRendererCalls();
  const store = resource.retained.get(key, () => new TreeStore(createSource(calls, resource)), disposeTreeStore);
  const present = useIsPresent();
  useEffect(() => present ? store.acquire(createSource(calls, resource)) : undefined,
    [present, store, calls, resource.ref.sessionId, resource.ref.id, resource.ref.kind, resource.openChannel]);
  const presenting = useCardPresentationActive();
  const needsTree = present && presenting && part === "body";
  useEffect(() => needsTree ? store.present() : undefined, [needsTree, store]);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return { store, state };
}
