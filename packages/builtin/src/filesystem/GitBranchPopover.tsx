import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, FolderOpen, GitBranch, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n, useRendererCalls, useRendererResource, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { Badge, ConfirmDialog, Button, Checkbox, IconButton, Input, Popover, PopoverContent, PopoverTrigger, SearchInput, Spinner, ToggleGroup, ToggleGroupItem, TooltipHint, failureDisplay, cn } from "@asterism-app/sdk/ui";
import type { GitSummary } from "./contract";
import {
  CheckoutDirectoryBranch, CreateDirectoryWorktree, MountDirectoryWorktree, PruneDirectoryWorktrees,
  ReadDirectoryGitDetails, RemoveDirectoryWorktree, type DirectoryGitDetailsOutput,
} from "./editor-contract";
import { filesystemMessages } from "../messages/filesystem";
import { pathBasename } from "./open-file";
import shared from "../shared/shared.module.css";
import styles from "./git.module.css";

export function gitBranchDisplay(i18n: ReturnType<typeof useI18n>, git: Pick<GitSummary, "branch" | "head" | "linkedWorktree">): { label: string; tooltip: string } {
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
  const object = useRendererResource();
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
      if (result.mountedResourceId) {
        setOpen(false);
        void navigation.locate({ sessionId: object.ref.sessionId, id: result.mountedResourceId });
      } else {
        await loadDetails();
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
          <Button type="button" variant="ghost" size="xs"
            aria-label={i18n.text(filesystemMessages.gitBranchMenuLabel)}
            className={styles.branchTrigger}>
            <GitBranch aria-hidden size={12} className={shared.shrink} />
            <span className={shared.truncate}>{label}</span>
            {git.linkedWorktree && <Badge variant="secondary" className={shared.compactBadge}>
              {i18n.text(filesystemMessages.gitWorktreeBadge)}
            </Badge>}
            <ChevronDown aria-hidden size={12} className={styles.branchTriggerChevron} />
          </Button>
        </PopoverTrigger>
      </TooltipHint>
      <PopoverContent align="start" side="top" className={styles.branchPopover}>
        <div className={styles.branchPopoverHeader}>
          <div className={shared.rowSm}>
            <ToggleGroup type="single" variant="segmented" value={tab}
              onValueChange={value => { if (value === "branches" || value === "worktrees") setTab(value); }}>
              <ToggleGroupItem value="branches" className={styles.branchTabItem}>
                {i18n.text(filesystemMessages.gitBranchesTab)}
                {details && <span className={styles.branchTabCount}>{details.branches.length}</span>}
              </ToggleGroupItem>
              <ToggleGroupItem value="worktrees" className={styles.branchTabItem}>
                {i18n.text(filesystemMessages.gitWorktreesTab)}
                {details && <span className={styles.branchTabCount}>{details.worktrees.length}</span>}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div className={styles.branchHeaderActions}>
            {details && (details.ahead > 0 || details.behind > 0) && <span className={styles.branchAheadBehind}>
              {details.ahead > 0 && <span className={styles.branchAheadBehindPart}><ArrowUp size={10} />{details.ahead}</span>}
              {details.behind > 0 && <span className={styles.branchAheadBehindPart}><ArrowDown size={10} />{details.behind}</span>}
            </span>}
            <IconButton size="icon-xs" label={i18n.text(filesystemMessages.directoryRefresh)} disabled={loading || busy}
              onClick={() => void loadDetails()}>
              <RefreshCw className={cn(loading && shared.spin)} />
            </IconButton>
          </div>
        </div>

        {loading && !details ? (
          <div className={styles.branchLoading}><Spinner /></div>
        ) : tab === "branches" ? (
          <div className={styles.branchPanel}>
            <div className={styles.branchSearchWrap}>
              <SearchInput variant="inline" value={branchQuery} onChange={setBranchQuery}
                label={i18n.text(filesystemMessages.gitFilterBranches)} />
            </div>
            <div className={styles.branchList}>
              {canCreateBranch && <button
                type="button"
                disabled={busy}
                onClick={() => void checkoutBranch(trimmedBranchQuery, true)}
                className={styles.branchCreateButton}>
                <Plus size={14} className={shared.shrink} />
                <span className={shared.truncate}>{i18n.formatMessage(filesystemMessages.gitCreateBranch, { branch: trimmedBranchQuery })}</span>
              </button>}
              {filteredBranches.length === 0 && !canCreateBranch ? (
                <p className={cn("type-caption", styles.branchEmpty)}>{i18n.text(filesystemMessages.gitNoBranches)}</p>
              ) : filteredBranches.map(branch => <button
                key={branch.name}
                type="button"
                disabled={busy || branch.current}
                onClick={() => void checkoutBranch(branch.name, false)}
                className={cn(styles.branchItem, branch.current && styles.branchItemCurrent)}>
                <Check size={14} className={cn(shared.shrink, branch.current ? styles.branchItemCheckVisible : styles.branchItemCheckHidden)} />
                <span className={styles.branchItemName}>{branch.name}</span>
                {(branch.ahead > 0 || branch.behind > 0) && <span className={styles.branchItemDelta}>
                  {branch.ahead > 0 ? `↑${branch.ahead}` : ""}{branch.behind > 0 ? `↓${branch.behind}` : ""}
                </span>}
                <span className={styles.branchItemHead}>{branch.head}</span>
              </button>)}
            </div>
          </div>
        ) : (
          <div className={styles.branchPanel}>
            <div className={styles.branchList}>
              {(details?.worktrees ?? []).map(wt => {
                const name = wt.branch ?? (wt.head ? `@${wt.head}` : pathBasename(wt.path));
                return <div key={wt.path} className={styles.worktreeRow}>
                  <GitBranch size={14} className={styles.worktreeIcon} />
                  <div className={shared.grow}>
                    <div className={cn(shared.rowSm, styles.worktreeHeading)}>
                      <span className={styles.worktreeName}>{name}</span>
                      {wt.isCurrent && <Badge variant="secondary" className={cn(shared.compactBadge, styles.worktreeTagCurrent)}>
                        {i18n.text(filesystemMessages.gitWorktreeCurrent)}
                      </Badge>}
                      {wt.isMain && !wt.isCurrent && <Badge variant="secondary" className={shared.compactBadge}>
                        {i18n.text(filesystemMessages.gitWorktreeMain)}
                      </Badge>}
                      {wt.mountedResourceId && !wt.isCurrent && <Badge variant="secondary" className={shared.compactBadge}>
                        {i18n.text(filesystemMessages.gitWorktreeMounted)}
                      </Badge>}
                      {wt.locked && <Badge variant="secondary" className={cn(shared.compactBadge, shared.muted)}>
                        {i18n.text(filesystemMessages.gitWorktreeLocked)}
                      </Badge>}
                      {wt.prunable && <Badge variant="secondary" className={cn(shared.compactBadge, styles.worktreeTagPrunable)}>
                        {i18n.text(filesystemMessages.gitWorktreePrunable)}
                      </Badge>}
                    </div>
                    <p className={cn("type-caption", styles.worktreePath)} title={wt.path}>{wt.path}</p>
                  </div>
                  <div className={styles.worktreeActions}>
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
                        className={styles.discardIconButton}
                        onClick={() => { setDeleteBranch(false); setRemoveTarget({ path: wt.path, branch: wt.branch }); }}>
                        <Trash2 />
                      </IconButton>
                    )}
                  </div>
                </div>;
              })}
            </div>
            <form className={styles.worktreeForm}
              onSubmit={event => { event.preventDefault(); void createWorktree(); }}>
              <Input value={newWorktreeBranch} onChange={event => setNewWorktreeBranch(event.target.value)}
                disabled={busy} placeholder={i18n.text(filesystemMessages.gitWorktreeCreatePlaceholder)}
                className={styles.worktreeInput} />
              <Button type="submit" size="xs" disabled={busy}>
                <Plus data-icon="inline-start" />
                {i18n.text(filesystemMessages.gitWorktreeCreateAction)}
              </Button>
            </form>
            {hasPrunable && <div className={styles.worktreePruneBar}>
              <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => void pruneWorktrees()}>
                {i18n.text(filesystemMessages.gitWorktreePrune)}
              </Button>
            </div>}
          </div>
        )}
      </PopoverContent>
    </Popover>

    <ConfirmDialog destructive open={removeTarget !== null} title={filesystemMessages.gitWorktreeRemoveTitle}
      description={i18n.formatMessage(filesystemMessages.gitWorktreeRemoveDescription, { path: removeTarget?.path ?? "" })}
      action={filesystemMessages.gitWorktreeRemove} disabled={busy} onClose={() => setRemoveTarget(null)}
      onConfirm={async () => { void confirmRemoveWorktree(); return true; }}>
      {removeTarget?.branch && <label className={styles.worktreeDeleteBranchOption}>
        <Checkbox checked={deleteBranch} onCheckedChange={checked => setDeleteBranch(checked === true)} />
        <span>{i18n.formatMessage(filesystemMessages.gitWorktreeDeleteBranch, { branch: removeTarget.branch })}</span>
      </label>}
    </ConfirmDialog>
  </>;
}
