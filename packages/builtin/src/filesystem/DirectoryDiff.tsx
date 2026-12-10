import { useIsPresent } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Diff, IslandPanel, useI18n, useRendererCalls, useRendererEvents, useRendererIsland, useRendererResourceNavigation, type RendererChannel } from "@asterism-app/sdk/renderer";
import { ResourcePresenceChanged, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";
import { Button } from "@asterism-app/ui/ui/button";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { ResourceSource } from "@asterism-app/ui/reference-chip";
import { ResourceLocationActions } from "@asterism-app/ui/resource-location-actions";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { ChevronDown, ChevronUp, FileText, Minus, Plus, RefreshCw, Undo2, WrapText } from "lucide-react";
import { failureDisplay } from "@asterism-app/ui/error-display";
import type { DirectoryWatchEvent, GitSummary } from "./contract";
import { subscribeDirectoryWatch } from "./directory-watch-hub";
import {
  ApplyDirectoryHunk, DiscardDirectoryChanges, ReadDirectoryDiff, ReadDirectoryFile, ReadDirectoryGitBase,
  StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract";
import { splitPatchHunks, type DirectoryDiffScope } from "./diff-hunks";
import { filesystemMessages as messages } from "../messages/filesystem";
import { openDirectoryDiff } from "./open-diff";

type DiffData = z.infer<typeof ReadDirectoryDiff.output>;
const sameDiff = (a: DiffData, b: DiffData) => a.kind === b.kind && (a.kind !== "patch" || (b.kind === "patch" && a.patch === b.patch));
const scopeItem = "h-6 px-2 text-xs";

/** A selected diff shares the Directory watch channel, stays in sync with disk/Git updates, and navigates across changed files. */
export default function DirectoryDiff({ resource, path, openWatchChannel, initialScope = "unstaged" }: {
  resource: ResourceRef;
  path: string;
  openWatchChannel: () => RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
  initialScope?: DirectoryDiffScope;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const events = useRendererEvents();
  const island = useRendererIsland();
  const navigation = useRendererResourceNavigation();
  const present = useIsPresent();

  const [git, setGit] = useState<GitSummary | null | undefined>(undefined);
  const [gitVersion, setGitVersion] = useState(0);
  const watchRef = useRef<{ refresh(): void; close(): void } | null>(null);

  useEffect(() => {
    if (!present) return;
    const handle = subscribeDirectoryWatch(resource, openWatchChannel, event => {
      if (event.type === "gitStatus") {
        setGit(event.summary);
        setGitVersion(value => value + 1);
      } else if (event.type === "gitError") {
        setGitVersion(value => value + 1);
      }
    });
    watchRef.current = handle;
    return () => {
      handle.close();
      if (watchRef.current === handle) watchRef.current = null;
    };
  }, [present, resource, openWatchChannel]);

  useEffect(() => {
    const subscription = events.subscribe(ResourcePresenceChanged, {}, event => {
      if (event.data.sessionId === resource.sessionId && event.data.disappeared.includes(resource.id)) void island.close({ force: true });
    });
    return () => subscription.close();
  }, [events, island, resource.sessionId, resource.id]);

  const [scope, setScope] = useState<DirectoryDiffScope>(initialScope);
  useEffect(() => { setScope(initialScope); }, [initialScope]);

  const [data, setData] = useState<DiffData | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [lineWrapping, setLineWrapping] = useState(true);
  const [confirmDiscard, setConfirmDiscard] = useState<{ kind: "file" } | { kind: "hunk"; hunkIndex: number } | null>(null);
  const initialReadDone = useRef(false);

  useEffect(() => {
    initialReadDone.current = false;
  }, [resource.sessionId, resource.id, path, scope, attempt]);

  useEffect(() => {
    if (!present) return;
    const controller = new AbortController();
    const { signal } = controller;
    const background = initialReadDone.current;
    if (!background) { setLoading(true); setError(null); }
    void calls.invoke(ReadDirectoryDiff, { path, scope }, { object: resource, signal }).then(value => {
      if (signal.aborted) return;
      initialReadDone.current = true;
      setData(previous => previous && sameDiff(previous, value) ? previous : value);
      setError(null); setLoading(false);
    }, failure => {
      if (!signal.aborted) { setError(failureDisplay(failure, messages.diffFailed)); setLoading(false); }
    });
    return () => controller.abort();
  }, [present, calls, resource, path, scope, attempt, gitVersion]);

  const fileChange = git?.files.find(file => file.path === path);
  const deleted = fileChange?.status === "deleted";
  const headPath = fileChange?.oldPath ?? path;

  const loadContext = useCallback(async () => {
    if (scope === "staged") {
      const [before, after] = await Promise.all([
        calls.invoke(ReadDirectoryGitBase, { path: headPath, scope: "head" }, { object: resource }),
        calls.invoke(ReadDirectoryGitBase, { path, scope: "index" }, { object: resource }),
      ]);
      return after.text !== null ? { before: before.text, after: after.text } : null;
    }
    const baseScope = scope === "unstaged" ? "index" : "head";
    const basePath = baseScope === "head" ? headPath : path;
    if (deleted) {
      const base = await calls.invoke(ReadDirectoryGitBase, { path: basePath, scope: baseScope }, { object: resource });
      return { before: base.text, after: "" };
    }
    const [base, current] = await Promise.all([
      calls.invoke(ReadDirectoryGitBase, { path: basePath, scope: baseScope }, { object: resource }),
      calls.invoke(ReadDirectoryFile, { path }, { object: resource }),
    ]);
    return current.kind === "text" ? { before: base.text, after: current.text } : null;
  }, [calls, deleted, headPath, path, resource, scope]);
  const hasUnstaged = fileChange ? fileChange.unstaged != null : (scope === "unstaged" && data?.kind !== "empty");
  const hasStaged = fileChange ? fileChange.staged != null : (scope === "staged" && data?.kind !== "empty");
  const actionDisabled = busy || loading;

  const navigableFiles = useMemo(() => (git?.files ?? []).filter(file => !file.path.endsWith("/")), [git?.files]);
  const currentIndex = navigableFiles.findIndex(file => file.path === path);
  const navigateChangedFile = (delta: -1 | 1) => {
    if (navigableFiles.length <= 1) return;
    const base = currentIndex >= 0 ? currentIndex : 0;
    const next = navigableFiles[(base + delta + navigableFiles.length) % navigableFiles.length]!;
    const nextScope: DirectoryDiffScope = scope === "staged" && next.staged ? "staged"
      : scope === "unstaged" && next.unstaged ? "unstaged"
      : next.unstaged ? "unstaged" : next.staged ? "staged" : "all";
    void openDirectoryDiff({ resource, path: next.path, island, openWatchChannel, scope: nextScope, focus: true });
  };

  const runAction = async (work: () => Promise<unknown>) => {
    if (busy || loading) return;
    setBusy(true);
    try {
      await work();
      setLoading(true);
      watchRef.current?.refresh();
      setAttempt(value => value + 1);
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, messages.gitActionFailed)));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDiscard = async () => {
    if (!confirmDiscard || busy || loading) return;
    const pending = confirmDiscard;
    setConfirmDiscard(null);
    if (pending.kind === "file") {
      await runAction(() => calls.invoke(DiscardDirectoryChanges, { paths: [path] }, { object: resource }));
    } else {
      await runAction(() => calls.invoke(ApplyDirectoryHunk, {
        path, scope: "unstaged", action: "discard", hunkIndex: pending.hunkIndex,
      }, { object: resource }));
    }
  };

  const split = useMemo(() => (data?.kind === "patch" && scope !== "all" ? splitPatchHunks(data.patch) : null), [data, scope]);
  const description = scope === "staged" ? messages.diffBaseStaged : scope === "unstaged" ? messages.diffBaseUnstaged : messages.diffBase;

  const toolbar = <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
    <div className="flex items-center gap-2">
      <ToggleGroup type="single" variant="segmented" value={scope}
        onValueChange={value => { if (value === "all" || value === "staged" || value === "unstaged") setScope(value); }}>
        <ToggleGroupItem value="unstaged" className={scopeItem}>{i18n.text(messages.diffScopeUnstaged)}</ToggleGroupItem>
        <ToggleGroupItem value="staged" className={scopeItem}>{i18n.text(messages.diffScopeStaged)}</ToggleGroupItem>
        <ToggleGroupItem value="all" className={scopeItem}>{i18n.text(messages.diffScopeAll)}</ToggleGroupItem>
      </ToggleGroup>
      {navigableFiles.length > 1 && <div className="flex items-center gap-0.5 text-xs text-muted-foreground">
        <IconButton size="icon-xs" label={i18n.text(messages.diffPreviousFile)} onClick={() => navigateChangedFile(-1)}>
          <ChevronUp />
        </IconButton>
        {currentIndex >= 0 && <span className="px-0.5 tabular-nums">{currentIndex + 1}/{navigableFiles.length}</span>}
        <IconButton size="icon-xs" label={i18n.text(messages.diffNextFile)} onClick={() => navigateChangedFile(1)}>
          <ChevronDown />
        </IconButton>
      </div>}
    </div>
    <div className="flex items-center gap-1">
      {hasUnstaged && <Button type="button" size="xs" variant="outline" disabled={actionDisabled}
        onClick={() => { void runAction(() => calls.invoke(StageDirectoryChanges, { paths: [path] }, { object: resource })); }}>
        <Plus data-icon="inline-start" />{i18n.text(messages.gitStage)}
      </Button>}
      {hasStaged && <Button type="button" size="xs" variant="outline" disabled={actionDisabled}
        onClick={() => { void runAction(() => calls.invoke(UnstageDirectoryChanges, { paths: [path] }, { object: resource })); }}>
        <Minus data-icon="inline-start" />{i18n.text(messages.gitUnstage)}
      </Button>}
      {hasUnstaged && <Button type="button" size="xs" variant="ghost" className="text-destructive hover:text-destructive" disabled={actionDisabled}
        onClick={() => setConfirmDiscard({ kind: "file" })}>
        <Undo2 data-icon="inline-start" />{i18n.text(messages.gitDiscard)}
      </Button>}
    </div>
  </div>;

  return <>
    <IslandPanel title={path} source={<ResourceSource resource={resource} />} description={i18n.text(description)} toolbar={toolbar} action={<>
      {!deleted && <IconButton label={i18n.text(messages.openFile)}
        onClick={event => { void navigation.open(resource, path, { origin: event.currentTarget }); }}>
        <FileText />
      </IconButton>}
      <IconButton label={i18n.text(commonMessages.wordWrap)} aria-pressed={lineWrapping} disabled={data?.kind !== "patch"}
        variant={lineWrapping ? "selected" : "ghost"} onClick={() => setLineWrapping(value => !value)}><WrapText /></IconButton>
      <IconButton label={i18n.text(messages.directoryRefresh)} disabled={loading || busy} onClick={() => setAttempt(value => value + 1)}>
        {loading ? <Spinner /> : <RefreshCw />}
      </IconButton>
      <ResourceLocationActions resource={resource} location={path} />
    </>}>
      {error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>}
      {data?.kind === "patch"
        ? split && split.hunks.length > 0
          ? <div className="flex flex-col gap-3">
            {split.hunks.map(hunk => <section key={`${scope}:${hunk.index}:${hunk.headerLine}`} className="overflow-hidden rounded-md border">
              <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-2.5 py-1">
                <span className="truncate font-mono text-xs text-muted-foreground">{hunk.headerLine}</span>
                <div className="flex shrink-0 items-center gap-1">
                  {scope === "unstaged" && <>
                    <Button type="button" size="xs" variant="ghost" disabled={actionDisabled}
                      onClick={() => { void runAction(() => calls.invoke(ApplyDirectoryHunk, { path, scope: "unstaged", action: "stage", hunkIndex: hunk.index }, { object: resource })); }}>
                      <Plus data-icon="inline-start" />{i18n.text(messages.gitStageHunk)}
                    </Button>
                    <Button type="button" size="xs" variant="ghost" className="text-destructive hover:text-destructive" disabled={actionDisabled}
                      onClick={() => setConfirmDiscard({ kind: "hunk", hunkIndex: hunk.index })}>
                      <Undo2 data-icon="inline-start" />{i18n.text(messages.gitDiscardHunk)}
                    </Button>
                  </>}
                  {scope === "staged" && <Button type="button" size="xs" variant="ghost" disabled={actionDisabled}
                    onClick={() => { void runAction(() => calls.invoke(ApplyDirectoryHunk, { path, scope: "staged", action: "unstage", hunkIndex: hunk.index }, { object: resource })); }}>
                    <Minus data-icon="inline-start" />{i18n.text(messages.gitUnstageHunk)}
                  </Button>}
                </div>
              </div>
              <Diff diff={hunk.patch} wrap={lineWrapping} highlightChanges="word" loadContext={loadContext} />
            </section>)}
          </div>
          : <Diff diff={data.patch} wrap={lineWrapping} highlightChanges="word" loadContext={loadContext} />
        : data ? <p className="type-caption text-muted-foreground">{i18n.text(data.kind === "binary" ? messages.diffBinary : messages.diffEmpty)}</p>
        : loading ? <Spinner /> : null}
    </IslandPanel>
    <AlertDialog open={confirmDiscard !== null} onOpenChange={open => { if (!open) setConfirmDiscard(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(messages.gitDiscardTitle)}</AlertDialogTitle>
          <AlertDialogDescription>
            {i18n.formatMessage(confirmDiscard?.kind === "hunk" ? messages.gitDiscardHunkDescription : messages.gitDiscardDescription, { target: path })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={actionDisabled} onClick={event => {
            if (actionDisabled) { event.preventDefault(); return; }
            void handleConfirmDiscard();
          }}>
            {i18n.text(confirmDiscard?.kind === "hunk" ? messages.gitDiscardHunk : messages.gitDiscard)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
