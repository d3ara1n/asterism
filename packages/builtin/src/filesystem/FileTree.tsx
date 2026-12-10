import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { setReferenceDrag, useI18n, useRendererCalls, useRendererResourceNavigation, useRendererObject, useRendererIsland } from "@asterism-app/sdk/renderer";
import { FileTree } from "@pierre/trees/react";
import { Check, CircleCheck, FilePlus2, FolderMinus, FolderPlus, GitBranch, GitCompare, List, ListTree, Minus, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";
import { Button } from "@asterism-app/ui/ui/button";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Field, FieldLabel } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { cn } from "@asterism-app/ui/utils";
import { filesystemMessages } from "../messages/filesystem";
import { DirectoryWatch, type GitSummary } from "./contract";
import {
  CommitDirectoryChanges, CreateDirectoryEntry, DeleteDirectoryEntry, DiscardDirectoryChanges,
  ReadLastCommitMessage, StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract";
import { ChangesList } from "./ChangesList";
import { FileSearchResults } from "./FileSearchResults";
import { FileTreeMenu } from "./FileTreeMenu";
import { GitBranchPopover } from "./GitBranchPopover";
import { openDirectoryDiff } from "./open-diff";
import { parentOf, referenceDragPayload } from "./tree-model";
import type { TreeState, TreeStore } from "./tree-store";
import type { DirectoryDiffScope } from "./diff-hunks";

function gitBranchDisplay(i18n: ReturnType<typeof useI18n>, git: Pick<GitSummary, "branch" | "head" | "linkedWorktree">): { label: string; tooltip: string } {
  const label = git.branch ?? (git.head ? `@${git.head}` : "HEAD");
  const base = git.branch ?? (git.head
    ? i18n.formatMessage(filesystemMessages.gitDetachedHeadWithCommit, { head: git.head })
    : i18n.text(filesystemMessages.gitDetachedHead));
  return {
    label,
    tooltip: git.linkedWorktree
      ? i18n.formatMessage(filesystemMessages.gitWorktreeTooltip, { branch: base })
      : base,
  };
}

/** Compact passive Git branch + optional linked-worktree indicator (kept exported for non-interactive contexts). */
export function GitBranchBadge({ git }: { git: Pick<GitSummary, "branch" | "head" | "linkedWorktree"> }) {
  const i18n = useI18n();
  const { label, tooltip } = gitBranchDisplay(i18n, git);
  return <TooltipHint content={tooltip}>
    <span aria-label={tooltip} className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
      <GitBranch aria-hidden className="size-3 shrink-0" />
      <span className="min-w-0 truncate">{label}</span>
      {git.linkedWorktree && <span className="shrink-0 rounded-sm bg-secondary px-1 py-px text-[10px] leading-tight font-medium text-secondary-foreground">
        {i18n.text(filesystemMessages.gitWorktreeBadge)}
      </span>}
    </span>
  </TooltipHint>;
}

/** Header summary: working-tree line changes against HEAD, when any. */
export function FileTreeChanges({ state }: { state: TreeState }) {
  const i18n = useI18n();
  return state.changes && <span className="inline-flex items-center gap-1 tabular-nums">
    <span className="sr-only">{i18n.formatMessage(filesystemMessages.directoryChanges, state.changes)}</span>
    <span aria-hidden className="text-success">+{state.changes.added}</span>
    <span aria-hidden className="text-destructive">−{state.changes.removed}</span>
  </span>;
}

/** Header actions: collapse expanded folders and refresh loaded directories. */
export function FileTreeActions({ store, state }: { store: TreeStore; state: TreeState }) {
  const i18n = useI18n();
  const busy = state.loading || state.refreshing || state.gitRefreshing;
  return <>
    {state.mode === "files" && state.hasExpanded && <IconButton label={i18n.text(filesystemMessages.collapseAll)}
      onClick={() => store.collapseAll()}>
      <FolderMinus />
    </IconButton>}
    <IconButton label={i18n.text(filesystemMessages.directoryRefresh)} disabled={busy} onClick={() => void store.refresh()}>
      <RefreshCw className={cn(busy && "animate-spin")} />
    </IconButton>
  </>;
}

/**
 * File-tree appearance maps to public tokens: row backgrounds are inset rounded blocks (matching sidebar lists), with icons and text aligned respectively
 * to the title bar's icon column (12px) and name column (36px). Horizontal spacing is 6px scroll-area padding + 2px row margin + 4px row padding.
 */
const treeStyle = {
  height: "100%",
  "--trees-scrollbar-thumb-override": "color-mix(in srgb, var(--muted-foreground) 35%, transparent)",
  "--trees-bg-override": "var(--card)",
  "--trees-fg-override": "var(--card-foreground)",
  "--trees-fg-muted-override": "var(--muted-foreground)",
  "--trees-bg-muted-override": "var(--accent)",
  "--trees-selected-bg-override": "var(--selected)",
  "--trees-selected-fg-override": "var(--selected-foreground)",
  "--trees-selected-focused-border-color-override": "transparent",
  "--trees-focus-ring-color-override": "var(--ring)",
  "--trees-indent-guide-bg-override": "var(--border)",
  "--trees-border-radius-override": "calc(var(--radius) - 2px)",
  "--trees-font-family-override": "var(--font-sans)",
  "--trees-font-size-override": "0.875rem",
  "--trees-padding-inline-override": "8px",
  "--trees-item-padding-x-override": "4px",
  "--trees-item-row-gap-override": "8px",
} as CSSProperties;

/** Compact segment inside the filter bar; the selected segment is raised against the muted track. */
const viewItem = "h-6 min-w-0 gap-1 px-2 text-xs";

/** Card body: edge-aligned filter bar + file tree; explanatory text fills empty-directory, no-match, and root-failure states. */
export function FileTreeBody({ store, state, rowMenu = false, directoryPath }: {
  store: TreeStore;
  state: TreeState;
  rowMenu?: boolean;
  directoryPath?: string;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const navigation = useRendererResourceNavigation();
  const object = useRendererObject();
  const island = useRendererIsland();

  const [commitMessage, setCommitMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [gitActionBusy, setGitActionBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const gitBusy = gitActionBusy || committing;

  const [discardTarget, setDiscardTarget] = useState<{ paths: string[]; label: string } | null>(null);
  const [createTarget, setCreateTarget] = useState<{ parentPath: string; kind: "file" | "directory" } | null>(null);
  const [createName, setCreateName] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const changes = state.mode === "changes" ? store.changeTree : undefined;
  const changing = changes !== undefined;
  const searchingFiles = !changing && store.canSearch && state.query.trim() !== "";
  const model = changes?.model ?? store.model;

  useEffect(() => {
    store.setLabels({
      searchPlaceholder: i18n.text(filesystemMessages.directorySearch),
      contextMenuTrigger: i18n.text(filesystemMessages.treeMenuTrigger),
      renameItem: name => i18n.formatMessage(filesystemMessages.treeRenameItem, { name }),
      gitStatusTitles: {
        added: i18n.text(filesystemMessages.treeGitAdded),
        deleted: i18n.text(filesystemMessages.treeGitDeleted),
        ignored: i18n.text(filesystemMessages.treeGitIgnored),
        modified: i18n.text(filesystemMessages.treeGitModified),
        renamed: i18n.text(filesystemMessages.treeGitRenamed),
        untracked: i18n.text(filesystemMessages.treeGitUntracked),
      },
      containsGitStatusTitle: i18n.text(filesystemMessages.treeGitContains),
    });
  }, [store, i18n]);
  useEffect(() => {
    store.setRenameErrorHandler(error => { toast.error(i18n.text(error)); });
    return () => store.setRenameErrorHandler(undefined);
  }, [store, i18n]);

  const runGitAction = async (work: () => Promise<unknown>, fallbackError = filesystemMessages.gitActionFailed) => {
    if (gitBusy) return;
    setGitActionBusy(true);
    try {
      await work();
      void store.refresh();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, fallbackError)));
    } finally {
      setGitActionBusy(false);
    }
  };
  const stagePaths = (paths?: string[]) => {
    void runGitAction(() => calls.invoke(StageDirectoryChanges, paths ? { paths } : {}, { object: object.ref }));
  };
  const unstagePaths = (paths?: string[]) => {
    void runGitAction(() => calls.invoke(UnstageDirectoryChanges, paths ? { paths } : {}, { object: object.ref }));
  };
  const confirmDiscard = async () => {
    if (!discardTarget || gitBusy) return;
    const { paths } = discardTarget;
    setDiscardTarget(null);
    await runGitAction(() => calls.invoke(DiscardDirectoryChanges, { paths }, { object: object.ref }));
  };

  const toggleAmend = async (checked: boolean) => {
    setAmend(checked);
    if (checked && !commitMessage.trim()) {
      try {
        const result = await calls.invoke(ReadLastCommitMessage, {}, { object: object.ref });
        if (result.message) setCommitMessage(current => current.trim() ? current : result.message!);
      } catch {
        // Leave the input editable if reading HEAD fails (for example on an unborn branch).
      }
    }
  };

  const stageAndCommit = !amend && state.stagedCount === 0 && state.unstagedCount > 0;
  const canSubmitCommit = !gitBusy && commitMessage.trim().length > 0 && (state.stagedCount > 0 || stageAndCommit || amend);

  const submitCommit = async () => {
    const trimmed = commitMessage.trim();
    if (!trimmed || !canSubmitCommit) return;
    setCommitting(true);
    try {
      const result = await calls.invoke(CommitDirectoryChanges, {
        message: trimmed,
        ...(amend ? { amend: true } : {}),
        ...(stageAndCommit ? { stageAll: true } : {}),
      }, { object: object.ref });
      setCommitMessage("");
      setAmend(false);
      toast.success(i18n.formatMessage(filesystemMessages.gitCommitted, result));
      void store.refresh();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitCommitFailed)));
    } finally {
      setCommitting(false);
    }
  };

  const openCreateDialog = (parentPath: string, kind: "file" | "directory") => {
    setCreateName("");
    setCreateTarget({ parentPath: parentPath.replace(/\/+$/u, ""), kind });
  };

  const submitCreate = async () => {
    if (!createTarget || creating || !createName.trim()) return;
    setCreating(true);
    try {
      const created = await calls.invoke(CreateDirectoryEntry, {
        parentPath: createTarget.parentPath || ".",
        name: createName.trim(),
        kind: createTarget.kind,
      }, { object: object.ref });
      setCreateTarget(null);
      setCreateName("");
      void store.refresh();
      if (created.kind === "file") {
        void navigation.open(object.ref, created.path);
      }
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.createEntryFailed)));
    } finally {
      setCreating(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setDeleting(true);
    try {
      await calls.invoke(DeleteDirectoryEntry, { path: target.path }, { object: object.ref });
      void store.refresh();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.deleteEntryFailed)));
    } finally {
      setDeleting(false);
    }
  };

  const preferredDiffScope = (path: string): DirectoryDiffScope => {
    if (state.changeFilter === "staged") return "staged";
    if (state.changeFilter === "unstaged") return "unstaged";
    const entry = state.git?.files.find(file => file.path === path);
    if (entry?.unstaged) return "unstaged";
    if (entry?.staged) return "staged";
    return "all";
  };

  const openDiff = (path: string, origin?: HTMLElement, scope?: DirectoryDiffScope, focus?: boolean) => {
    const targetScope = scope ?? preferredDiffScope(path);
    void openDirectoryDiff({
      resource: object.ref,
      path,
      island,
      openWatchChannel: () => object.openChannel(DirectoryWatch),
      scope: targetScope,
      origin,
      focus,
    });
  };

  const openFile = (path: string, origin?: HTMLElement, focus?: boolean) => {
    if (model.getItem(path)?.isDirectory() === true) return;
    if (changing) {
      const entry = changes?.entry(path);
      if (!entry || entry.path.endsWith("/")) return;
      openDiff(entry.path, origin, undefined, focus);
    } else void navigation.open(object.ref, path, { origin, focus });
  };

  // A Changes view with nothing to list replaces the tree with a centered state.
  const blank: { icon: ReactNode; label: string } | null = !changing ? null
    : state.git === null ? { icon: <GitCompare />, label: i18n.text(filesystemMessages.notRepository) }
    : state.git?.files.length === 0 ? { icon: <CircleCheck />, label: i18n.text(filesystemMessages.noChanges) }
    : state.changeFilter === "staged" && state.stagedCount === 0 ? { icon: <CircleCheck />, label: i18n.text(filesystemMessages.gitNoStagedChanges) }
    : state.changeFilter === "unstaged" && state.unstagedCount === 0 ? { icon: <CircleCheck />, label: i18n.text(filesystemMessages.gitNoUnstagedChanges) }
    : null;

  const searchEmpty = searchingFiles && !state.searchLoading && !state.searchError && (state.searchResults?.length ?? 0) === 0;
  const notice = changing
    ? !blank && state.changeView === "tree" && state.changeNoMatches ? i18n.text(filesystemMessages.directoryNoMatches) : null
    : searchingFiles
      ? state.searchError ? i18n.text(state.searchError)
        : searchEmpty ? i18n.text(filesystemMessages.directoryNoMatches) : null
      : state.error ? i18n.text(state.error)
        : state.empty ? i18n.text(filesystemMessages.toolDirectoryEmpty)
        : state.noMatches ? i18n.text(filesystemMessages.directoryNoMatches) : null;

  return <div className="nodrag nopan flex min-h-0 flex-1 flex-col">
    {/* One edge-aligned bar: the filter fills the row, followed by file creation shortcuts (in Files mode) and the view switch. */}
    <div className="flex shrink-0 items-center border-b">
      <div className="min-w-0 flex-1">
        <SearchInput variant="inline" value={state.query} onChange={value => store.setFilter(value)}
          label={i18n.formatMessage(filesystemMessages.directorySearch)} />
      </div>
      {!changing && rowMenu && <div className="mr-1 flex shrink-0 items-center gap-0.5">
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.newFile)} onClick={() => openCreateDialog(".", "file")}>
          <FilePlus2 />
        </IconButton>
        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.newFolder)} onClick={() => openCreateDialog(".", "directory")}>
          <FolderPlus />
        </IconButton>
      </div>}
      {store.changeTree && <ToggleGroup type="single" variant="segmented" value={state.mode} aria-label={i18n.text(filesystemMessages.viewLabel)}
        className="mr-2 shrink-0"
        onValueChange={value => { if (value === "files" || value === "changes") store.setMode(value); }}>
        <ToggleGroupItem value="files" className={viewItem}>{i18n.text(filesystemMessages.filesView)}</ToggleGroupItem>
        <ToggleGroupItem value="changes" className={viewItem}>{i18n.text(filesystemMessages.changesView)}
          {state.git && state.git.files.length > 0 && <span className="tabular-nums text-muted-foreground">{state.git.files.length}</span>}
        </ToggleGroupItem>
      </ToggleGroup>}
    </div>
    {state.watchFailure && <p role="status" className="type-caption shrink-0 px-2 pt-1 text-destructive">{i18n.text(state.watchFailure)}</p>}
    {state.gitFailure && <p role="status" className="type-caption shrink-0 px-2 pt-1 text-destructive">{i18n.text(state.gitFailure)}</p>}
    {!changing && !state.error && state.failure && <p className="type-caption shrink-0 px-2 pt-1 text-destructive">{i18n.text(state.failure)}</p>}
    {changing && state.git && (state.git.files.length > 0 || amend) && <div className="flex shrink-0 flex-col gap-1.5 border-b px-2 py-2">
      <div className="flex items-start gap-1.5">
        <Textarea rows={1} value={commitMessage} disabled={committing}
          placeholder={i18n.text(filesystemMessages.gitCommitPlaceholder)}
          className="min-h-9 max-h-28 flex-1 resize-none text-xs"
          onChange={event => setCommitMessage(event.target.value)}
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void submitCommit();
            }
          }} />
      </div>
      {state.git.scoped && <p className="type-caption text-muted-foreground">{i18n.text(filesystemMessages.gitCommitRepoScopeHint)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          <ToggleGroup type="single" variant="segmented" value={state.changeFilter}
            onValueChange={value => { if (value === "all" || value === "staged" || value === "unstaged") store.setChangeFilter(value); }}>
            <ToggleGroupItem value="all" className={viewItem}>{i18n.text(filesystemMessages.gitFilterAll)}</ToggleGroupItem>
            <ToggleGroupItem value="staged" className={viewItem}>{i18n.text(filesystemMessages.gitFilterStaged)}
              {state.stagedCount > 0 && <span className="tabular-nums text-muted-foreground">{state.stagedCount}</span>}
            </ToggleGroupItem>
            <ToggleGroupItem value="unstaged" className={viewItem}>{i18n.text(filesystemMessages.gitFilterUnstaged)}
              {state.unstagedCount > 0 && <span className="tabular-nums text-muted-foreground">{state.unstagedCount}</span>}
            </ToggleGroupItem>
          </ToggleGroup>
          <IconButton
            size="icon-xs"
            label={i18n.text(state.changeView === "list" ? filesystemMessages.changesViewTree : filesystemMessages.changesViewList)}
            onClick={() => store.setChangeView(state.changeView === "list" ? "tree" : "list")}>
            {state.changeView === "list" ? <ListTree /> : <List />}
          </IconButton>
        </div>
        <div className="flex items-center gap-1">
          <TooltipHint content={i18n.text(filesystemMessages.gitAmendTooltip)}>
            <label className="inline-flex cursor-pointer items-center gap-1 px-1 text-xs text-muted-foreground select-none hover:text-foreground">
              <Checkbox checked={amend} disabled={gitBusy} onCheckedChange={checked => { void toggleAmend(checked === true); }} />
              <span>{i18n.text(filesystemMessages.gitAmend)}</span>
            </label>
          </TooltipHint>
          <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitStageAll)}
            disabled={gitBusy || state.unstagedCount === 0} onClick={() => stagePaths()}>
            <Plus />
          </IconButton>
          <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitUnstageAll)}
            disabled={gitBusy || state.stagedCount === 0} onClick={() => unstagePaths()}>
            <Minus />
          </IconButton>
          <Button type="button" size="xs" disabled={!canSubmitCommit}
            onClick={() => { void submitCommit(); }}>
            {committing ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            {i18n.text(stageAndCommit ? filesystemMessages.gitStageAndCommitAction : filesystemMessages.gitCommitAction)}
          </Button>
        </div>
      </div>
    </div>}
    <div className="relative min-h-0 flex-1 pt-1">
      {searchingFiles ? (
        !notice && <FileSearchResults
          resourceId={object.ref.id}
          paths={state.searchResults ?? []}
          loading={state.searchLoading}
          limited={state.searchLimited}
          gitFiles={state.git?.files}
          onOpen={(path, origin, focus) => { void navigation.open(object.ref, path, { origin, focus }); }}
        />
      ) : changing && state.changeView === "list" ? (
        !blank && state.git && <ChangesList
          resourceId={object.ref.id}
          files={state.git.files}
          filter={state.changeFilter}
          query={state.query}
          disabled={gitBusy}
          onOpenDiff={(path, scope, origin, focus) => openDiff(path, origin, scope, focus)}
          onOpenFile={(path, origin, focus) => { void navigation.open(object.ref, path, { origin, focus }); }}
          onStage={stagePaths}
          onUnstage={unstagePaths}
          onDiscard={(paths, label) => setDiscardTarget({ paths, label })}
        />
      ) : (
        <div className={cn("h-full", (notice || blank) && "invisible")}><FileTree key={`${state.mode}:${state.changeFilter}`} model={model} style={treeStyle}
          renderContextMenu={rowMenu ? (item, context) => {
            const entry = changes?.entry(item.path);
            // Git directory summaries are leaves in the Changes tree, but not files on disk.
            const directory = item.kind === "directory" || entry?.path.endsWith("/") === true;
            const targetPath = entry?.path ?? item.path;
            const createParent = directory ? targetPath.replace(/\/+$/u, "") : parentOf(targetPath).replace(/\/+$/u, "");
            const allGitFiles = state.git?.files ?? [];
            const matching = directory
              ? allGitFiles.filter(file => {
                  const prefix = targetPath.endsWith("/") ? targetPath : `${targetPath}/`;
                  return file.path === targetPath || file.path.startsWith(prefix) || (file.path.endsWith("/") && prefix.startsWith(file.path));
                })
              : allGitFiles.filter(file => file.path === targetPath || (file.path.endsWith("/") && targetPath.startsWith(file.path)));
            const canStage = matching.some(file => file.unstaged != null);
            const canUnstage = matching.some(file => file.staged != null);
            const canDiscard = matching.some(file => file.unstaged != null);
            return <FileTreeMenu key={item.path} item={item} context={context} directory={directory} deleted={entry?.status === "deleted"}
              openDiff={!directory && (entry || matching.length > 0) ? origin => openDiff(targetPath, origin) : undefined}
              onRename={!changing && store.canRename ? () => { store.model.startRenaming(item.path); } : undefined}
              onNewFile={!changing ? () => openCreateDialog(createParent || ".", "file") : undefined}
              onNewFolder={!changing ? () => openCreateDialog(createParent || ".", "directory") : undefined}
              onDelete={!changing ? () => setDeleteTarget({ path: targetPath.replace(/\/+$/u, ""), name: item.name }) : undefined}
              gitActions={state.git ? {
                disabled: gitBusy,
                canStage,
                canUnstage,
                canDiscard,
                onStage: () => stagePaths([targetPath]),
                onUnstage: () => unstagePaths([targetPath]),
                onDiscard: () => setDiscardTarget({ paths: [targetPath], label: targetPath }),
              } : undefined} />;
          } : undefined}
          onDragStart={event => {
            if (!event.dataTransfer) return;
            const row = event.nativeEvent.composedPath().find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.itemPath);
            if (!row) return;
            const dragged = row.dataset.itemPath!;
            const selected = model.getSelectedPaths();
            const rawPaths = selected.includes(dragged) ? selected : [dragged];
            const paths = changes
              ? rawPaths.flatMap(path => {
                  const entry = changes.entry(path);
                  return entry && entry.status !== "deleted" ? [entry.path] : [];
                })
              : rawPaths;
            const payload = referenceDragPayload(object.ref.id, paths);
            if (!payload) { event.preventDefault(); return; }
            // Clear tree-internal plain-text data so workbench canvas drops ignore cross-resource reference drags.
            event.dataTransfer.clearData();
            setReferenceDrag(event.dataTransfer, payload);
          }}
          onMouseDown={event => {
            if (event.button !== 1) return;
            const path = event.nativeEvent.composedPath();
            if (path[0] instanceof HTMLInputElement) return;
            const row = path.find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.itemPath);
            if (row && model.getItem(row.dataset.itemPath!)?.isDirectory() === false) event.preventDefault();
          }}
          onAuxClick={event => {
            if (event.button !== 1) return;
            const path = event.nativeEvent.composedPath();
            if (path[0] instanceof HTMLInputElement) return;
            const row = path.find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.itemPath);
            if (row && model.getItem(row.dataset.itemPath!)?.isDirectory() === false) {
              event.preventDefault();
              openFile(row.dataset.itemPath!, row, false);
            }
          }}
          onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return;
            const path = event.nativeEvent.composedPath();
            if (path[0] instanceof HTMLInputElement) return;
            const row = path.find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.itemPath);
            if (row) {
              const background = event.altKey;
              if (background) event.preventDefault();
              openFile(row.dataset.itemPath!, row, !background);
            }
          }}
          onKeyDownCapture={event => {
            const path = event.nativeEvent.composedPath();
            // Let inline rename/search inputs handle Enter natively, and ignore keys bubbled from portaled menus.
            if (event.key !== "Enter" || event.nativeEvent.isComposing || path[0] instanceof HTMLInputElement || !path.includes(event.currentTarget)) return;
            const item = model.getFocusedItem();
            if (!item || item.isDirectory()) return;
            event.preventDefault(); event.stopPropagation();
            const row = path.find((node): node is HTMLElement => node instanceof HTMLElement && !!node.dataset.itemPath);
            openFile(item.getPath(), row ?? event.currentTarget);
          }} /></div>
      )}
      {blank && <EmptyState className="pointer-events-none absolute inset-0 p-6" icon={blank.icon} label={blank.label} />}
      {notice && <p className={cn("type-caption absolute inset-x-0 top-0 px-2 py-2", (state.error || state.searchError) && "text-destructive")}>{notice}</p>}
    </div>
    {(state.git || directoryPath) && <div className="type-caption flex h-6 shrink-0 items-center justify-between gap-2 border-t px-1.5">
      {state.git ? <GitBranchPopover git={state.git} onMutated={() => void store.refresh()} /> : <span />}
      {directoryPath && <TooltipHint content={directoryPath}>
        <span className="min-w-0 truncate text-right text-muted-foreground/80">{directoryPath}</span>
      </TooltipHint>}
    </div>}

    <Dialog open={createTarget !== null} onOpenChange={open => { if (!open && !creating) setCreateTarget(null); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {i18n.text(createTarget?.kind === "directory" ? filesystemMessages.newFolder : filesystemMessages.newFile)}
          </DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void submitCreate(); }}>
          <Field>
            <FieldLabel htmlFor="directory-create-entry">
              {createTarget?.parentPath && createTarget.parentPath !== "."
                ? `${createTarget.parentPath}/`
                : i18n.text(filesystemMessages.createEntryName)}
            </FieldLabel>
            <Input
              id="directory-create-entry"
              autoFocus
              spellCheck={false}
              autoComplete="off"
              disabled={creating}
              value={createName}
              placeholder={i18n.text(createTarget?.kind === "directory"
                ? filesystemMessages.createEntryFolderPlaceholder
                : filesystemMessages.createEntryFilePlaceholder)}
              onChange={event => setCreateName(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={creating} onClick={() => setCreateTarget(null)}>
              {i18n.text(commonMessages.cancel)}
            </Button>
            <Button type="submit" disabled={creating || !createName.trim()}>
              {creating && <Spinner data-icon="inline-start" />}
              {i18n.text(filesystemMessages.createEntryAction)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open && !deleting) setDeleteTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.formatMessage(filesystemMessages.deleteEntryTitle, { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {i18n.formatMessage(filesystemMessages.deleteEntryDescription, { target: deleteTarget?.path ?? "" })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={deleting} onClick={event => {
            if (deleting) { event.preventDefault(); return; }
            void confirmDelete();
          }}>{i18n.text(filesystemMessages.deleteEntry)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={discardTarget !== null} onOpenChange={open => { if (!open) setDiscardTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(filesystemMessages.gitDiscardTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.formatMessage(filesystemMessages.gitDiscardDescription, { target: discardTarget?.label ?? "" })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={gitBusy} onClick={event => {
            if (gitBusy) { event.preventDefault(); return; }
            void confirmDiscard();
          }}>{i18n.text(filesystemMessages.gitDiscard)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
