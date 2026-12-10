import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, FolderOpen, GitBranch, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n, useRendererCalls, useRendererObject, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";
import { Button } from "@asterism-app/ui/ui/button";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { cn } from "@asterism-app/ui/utils";
import type { GitSummary } from "./contract";
import {
  CheckoutDirectoryBranch, CreateDirectoryWorktree, MountDirectoryWorktree, PruneDirectoryWorktrees,
  ReadDirectoryGitDetails, RemoveDirectoryWorktree, type DirectoryGitDetailsOutput,
} from "./editor-contract";
import { filesystemMessages } from "../messages/filesystem";
import { pathBasename } from "./open-file";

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

/** Interactive Git branch and worktree popover anchored to the Directory footer badge. */
export function GitBranchPopover({
  git,
  onMutated,
}: {
  git: Pick<GitSummary, "branch" | "head" | "linkedWorktree">;
  onMutated(): void;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const object = useRendererObject();
  const navigation = useRendererResourceNavigation();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"branches" | "worktrees">(git.linkedWorktree ? "worktrees" : "branches");
  const [details, setDetails] = useState<DirectoryGitDetailsOutput | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [branchQuery, setBranchQuery] = useState("");
  const [newWorktreeBranch, setNewWorktreeBranch] = useState("");
  const [removeTarget, setRemoveTarget] = useState<{ path: string; branch: string | null } | null>(null);
  const [deleteBranch, setDeleteBranch] = useState(false);

  const loadDetails = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const result = await calls.invoke(ReadDirectoryGitDetails, {}, { object: object.ref, signal });
      if (!signal?.aborted) setDetails(result);
    } catch (failure) {
      if (!signal?.aborted) toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitWorktreeDetailsFailed)));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [calls, i18n, object.ref]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loadDetails(controller.signal);
    return () => controller.abort();
  }, [open, loadDetails]);

  const filteredBranches = useMemo(() => {
    const branches = details?.branches ?? [];
    const needle = branchQuery.trim().toLowerCase();
    if (!needle) return branches;
    return branches.filter(branch => branch.name.toLowerCase().includes(needle));
  }, [details?.branches, branchQuery]);

  const trimmedBranchQuery = branchQuery.trim();
  const canCreateBranch = trimmedBranchQuery.length > 0
    && !(details?.branches.some(branch => branch.name === trimmedBranchQuery) ?? false);
  const hasPrunable = details?.worktrees.some(item => item.prunable) ?? false;

  const checkoutBranch = async (branch: string, create: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await calls.invoke(CheckoutDirectoryBranch, { branch, create }, { object: object.ref });
      toast.success(i18n.formatMessage(create ? filesystemMessages.gitCreatedBranch : filesystemMessages.gitSwitchedBranch, result));
      setBranchQuery("");
      onMutated();
      await loadDetails();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const createWorktree = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const branch = newWorktreeBranch.trim() || undefined;
      const result = await calls.invoke(CreateDirectoryWorktree, { ...(branch ? { branch } : {}), mount: true }, { object: object.ref });
      setNewWorktreeBranch("");
      toast.success(i18n.formatMessage(filesystemMessages.gitWorktreeCreated, { title: result.title }));
      onMutated();
      await loadDetails();
      if (result.mountedResourceId) {
        setOpen(false);
        void navigation.locate({ sessionId: object.ref.sessionId, id: result.mountedResourceId });
      }
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const mountWorktree = async (path: string, branch: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const title = branch ? `${pathBasename(details?.repoRoot ?? path)} (${pathBasename(branch)})` : pathBasename(path);
      const result = await calls.invoke(MountDirectoryWorktree, { path, title }, { object: object.ref });
      await loadDetails();
      setOpen(false);
      void navigation.locate({ sessionId: object.ref.sessionId, id: result.resourceId });
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoveWorktree = async () => {
    if (!removeTarget || busy) return;
    const target = removeTarget;
    const shouldDeleteBranch = deleteBranch && target.branch !== null;
    setRemoveTarget(null);
    setDeleteBranch(false);
    setBusy(true);
    try {
      const result = await calls.invoke(RemoveDirectoryWorktree, {
        path: target.path,
        deleteBranch: shouldDeleteBranch,
      }, { object: object.ref });
      if (result.branchError && target.branch) {
        toast.warning(i18n.formatMessage(filesystemMessages.gitWorktreeBranchDeleteFailed, { branch: target.branch }));
      } else {
        toast.success(i18n.text(filesystemMessages.gitWorktreeRemoved));
      }
      onMutated();
      await loadDetails();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const pruneWorktrees = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await calls.invoke(PruneDirectoryWorktrees, {}, { object: object.ref });
      toast.success(i18n.text(filesystemMessages.gitWorktreePruned));
      await loadDetails();
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, filesystemMessages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const { label, tooltip } = gitBranchDisplay(i18n, git);

  return <>
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipHint content={tooltip}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={i18n.text(filesystemMessages.gitBranchMenuLabel)}
            className="inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded-sm px-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <GitBranch aria-hidden className="size-3 shrink-0" />
            <span className="min-w-0 truncate">{label}</span>
            {git.linkedWorktree && <span className="shrink-0 rounded-sm bg-secondary px-1 py-px text-[10px] leading-tight font-medium text-secondary-foreground">
              {i18n.text(filesystemMessages.gitWorktreeBadge)}
            </span>}
            <ChevronDown aria-hidden className="size-3 shrink-0 opacity-60" />
          </button>
        </PopoverTrigger>
      </TooltipHint>
      <PopoverContent align="start" side="top" className="w-80 p-0">
        <div className="flex items-center justify-between gap-2 border-b px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <ToggleGroup type="single" variant="segmented" value={tab}
              onValueChange={value => { if (value === "branches" || value === "worktrees") setTab(value); }}>
              <ToggleGroupItem value="branches" className="h-6 px-2 text-xs">
                {i18n.text(filesystemMessages.gitBranchesTab)}
                {details && <span className="tabular-nums text-muted-foreground">{details.branches.length}</span>}
              </ToggleGroupItem>
              <ToggleGroupItem value="worktrees" className="h-6 px-2 text-xs">
                {i18n.text(filesystemMessages.gitWorktreesTab)}
                {details && <span className="tabular-nums text-muted-foreground">{details.worktrees.length}</span>}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {details && (details.ahead > 0 || details.behind > 0) && <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              {details.ahead > 0 && <span className="inline-flex items-center"><ArrowUp className="size-2.5" />{details.ahead}</span>}
              {details.behind > 0 && <span className="inline-flex items-center"><ArrowDown className="size-2.5" />{details.behind}</span>}
            </span>}
            <IconButton size="icon-xs" label={i18n.text(filesystemMessages.directoryRefresh)} disabled={loading || busy}
              onClick={() => void loadDetails()}>
              <RefreshCw className={cn(loading && "animate-spin")} />
            </IconButton>
          </div>
        </div>

        {loading && !details ? (
          <div className="flex items-center justify-center py-6"><Spinner /></div>
        ) : tab === "branches" ? (
          <div className="flex flex-col">
            <div className="border-b">
              <SearchInput variant="inline" value={branchQuery} onChange={setBranchQuery}
                label={i18n.text(filesystemMessages.gitFilterBranches)} />
            </div>
            <div className="max-h-56 overflow-y-auto p-1">
              {canCreateBranch && <button
                type="button"
                disabled={busy}
                onClick={() => void checkoutBranch(trimmedBranchQuery, true)}
                className="flex w-full items-center gap-2 rounded-[calc(var(--radius)-2px)] px-2 py-1.5 text-left text-xs text-primary-text hover:bg-accent disabled:opacity-50">
                <Plus className="size-3.5 shrink-0" />
                <span className="truncate">{i18n.formatMessage(filesystemMessages.gitCreateBranch, { branch: trimmedBranchQuery })}</span>
              </button>}
              {filteredBranches.length === 0 && !canCreateBranch ? (
                <p className="type-caption px-2 py-3 text-center text-muted-foreground">{i18n.text(filesystemMessages.gitNoBranches)}</p>
              ) : filteredBranches.map(branch => <button
                key={branch.name}
                type="button"
                disabled={busy || branch.current}
                onClick={() => void checkoutBranch(branch.name, false)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-[calc(var(--radius)-2px)] px-2 py-1.5 text-left text-xs transition-colors",
                  branch.current ? "bg-selected text-selected-foreground" : "hover:bg-accent",
                )}>
                <Check className={cn("size-3.5 shrink-0", branch.current ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0 flex-1 truncate font-medium">{branch.name}</span>
                {(branch.ahead > 0 || branch.behind > 0) && <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {branch.ahead > 0 ? `↑${branch.ahead}` : ""}{branch.behind > 0 ? `↓${branch.behind}` : ""}
                </span>}
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{branch.head}</span>
              </button>)}
            </div>
          </div>
        ) : (
          <div className="flex flex-col">
            <div className="max-h-56 overflow-y-auto p-1">
              {(details?.worktrees ?? []).map(wt => {
                const name = wt.branch ?? (wt.head ? `@${wt.head}` : pathBasename(wt.path));
                return <div key={wt.path} className="group flex items-start gap-2 rounded-[calc(var(--radius)-2px)] px-2 py-1.5 hover:bg-accent/70">
                  <GitBranch className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{name}</span>
                      {wt.isCurrent && <span className="shrink-0 rounded-sm bg-selected px-1 py-px text-[10px] text-selected-foreground">
                        {i18n.text(filesystemMessages.gitWorktreeCurrent)}
                      </span>}
                      {wt.isMain && !wt.isCurrent && <span className="shrink-0 rounded-sm bg-secondary px-1 py-px text-[10px] text-secondary-foreground">
                        {i18n.text(filesystemMessages.gitWorktreeMain)}
                      </span>}
                      {wt.mountedResourceId && !wt.isCurrent && <span className="shrink-0 rounded-sm bg-secondary px-1 py-px text-[10px] text-secondary-foreground">
                        {i18n.text(filesystemMessages.gitWorktreeMounted)}
                      </span>}
                      {wt.locked && <span className="shrink-0 rounded-sm bg-secondary px-1 py-px text-[10px] text-muted-foreground">
                        {i18n.text(filesystemMessages.gitWorktreeLocked)}
                      </span>}
                      {wt.prunable && <span className="shrink-0 rounded-sm bg-destructive/15 px-1 py-px text-[10px] text-destructive">
                        {i18n.text(filesystemMessages.gitWorktreePrunable)}
                      </span>}
                    </div>
                    <p className="type-caption truncate text-muted-foreground" title={wt.path}>{wt.path}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!wt.isCurrent && !wt.bare && !wt.prunable && (
                      wt.mountedResourceId ? (
                        <Button type="button" size="xs" variant="ghost" disabled={busy}
                          onClick={() => { setOpen(false); void navigation.locate({ sessionId: object.ref.sessionId, id: wt.mountedResourceId! }); }}>
                          {i18n.text(filesystemMessages.gitWorktreeLocate)}
                        </Button>
                      ) : (
                        <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitWorktreeMount)} disabled={busy}
                          onClick={() => void mountWorktree(wt.path, wt.branch)}>
                          <FolderOpen />
                        </IconButton>
                      )
                    )}
                    {!wt.isMain && !wt.isCurrent && (
                      <IconButton size="icon-xs" label={i18n.text(filesystemMessages.gitWorktreeRemove)} disabled={busy}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => { setDeleteBranch(false); setRemoveTarget({ path: wt.path, branch: wt.branch }); }}>
                        <Trash2 />
                      </IconButton>
                    )}
                  </div>
                </div>;
              })}
            </div>
            <form className="flex items-center gap-1.5 border-t p-2"
              onSubmit={event => { event.preventDefault(); void createWorktree(); }}>
              <Input value={newWorktreeBranch} onChange={event => setNewWorktreeBranch(event.target.value)}
                disabled={busy} placeholder={i18n.text(filesystemMessages.gitWorktreeCreatePlaceholder)}
                className="h-7 flex-1 text-xs" />
              <Button type="submit" size="xs" disabled={busy}>
                <Plus data-icon="inline-start" />
                {i18n.text(filesystemMessages.gitWorktreeCreateAction)}
              </Button>
            </form>
            {hasPrunable && <div className="flex justify-end border-t px-2 py-1.5">
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => void pruneWorktrees()}>
                {i18n.text(filesystemMessages.gitWorktreePrune)}
              </Button>
            </div>}
          </div>
        )}
      </PopoverContent>
    </Popover>

    <AlertDialog open={removeTarget !== null} onOpenChange={nextOpen => { if (!nextOpen) setRemoveTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(filesystemMessages.gitWorktreeRemoveTitle)}</AlertDialogTitle>
          <AlertDialogDescription>
            {i18n.formatMessage(filesystemMessages.gitWorktreeRemoveDescription, { path: removeTarget?.path ?? "" })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {removeTarget?.branch && <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={deleteBranch} onCheckedChange={checked => setDeleteBranch(checked === true)} />
          <span>{i18n.formatMessage(filesystemMessages.gitWorktreeDeleteBranch, { branch: removeTarget.branch })}</span>
        </label>}
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={event => {
            if (busy) { event.preventDefault(); return; }
            void confirmRemoveWorktree();
          }}>
            {i18n.text(filesystemMessages.gitWorktreeRemove)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
