import { useIsPresent } from "motion/react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Diff, IslandPanel, useI18n, useRendererCalls, useRendererEvents, useRendererIsland } from "@asterism-app/sdk/renderer";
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
import { Minus, Plus, RefreshCw, Undo2, WrapText } from "lucide-react";
import { failureDisplay } from "@asterism-app/ui/error-display";
import {
  ApplyDirectoryHunk, DiscardDirectoryChanges, ReadDirectoryDiff, ReadDirectoryFile, ReadDirectoryGitBase,
  StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract";
import { splitPatchHunks, type DirectoryDiffScope } from "./diff-hunks";
import { filesystemMessages as messages } from "../messages/filesystem";
import type { TreeStore } from "./tree-store";

type DiffData = z.infer<typeof ReadDirectoryDiff.output>;
const sameDiff = (a: DiffData, b: DiffData) => a.kind === b.kind && (a.kind !== "patch" || (b.kind === "patch" && a.patch === b.patch));
const scopeItem = "h-6 px-2 text-xs";

/** A selected diff reloads after browser refresh, even when the status list itself did not change. */
export default function DirectoryDiff({ resource, path, store, initialScope = "unstaged" }: {
  resource: ResourceRef;
  path: string;
  store: TreeStore;
  initialScope?: DirectoryDiffScope;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const events = useRendererEvents();
  const island = useRendererIsland();
  const present = useIsPresent();
  const treeState = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => present ? store.acquire() : undefined, [present, store]);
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

  useEffect(() => {
    if (!present) return;
    let controller: AbortController;
    // Git refreshes reread in the background; an unchanged result keeps the current object and its parsed diff.
    const read = (background: boolean) => {
      controller?.abort(); controller = new AbortController();
      const { signal } = controller;
      if (!background) { setLoading(true); setError(null); }
      void calls.invoke(ReadDirectoryDiff, { path, scope }, { object: resource, signal }).then(value => {
        if (signal.aborted) return;
        setData(previous => previous && sameDiff(previous, value) ? previous : value);
        setError(null); setLoading(false);
      }, failure => {
        if (!signal.aborted) { setError(failureDisplay(failure, messages.diffFailed)); setLoading(false); }
      });
    };
    read(false);
    const unsubscribe = store.onGitRefresh(() => read(true));
    return () => { unsubscribe(); controller.abort(); };
  }, [present, calls, resource, path, scope, store, attempt]);

  const loadContext = useCallback(async () => {
    const [base, current] = await Promise.all([
      calls.invoke(ReadDirectoryGitBase, { path }, { object: resource }),
      calls.invoke(ReadDirectoryFile, { path }, { object: resource }),
    ]);
    return current.kind === "text" ? { before: base.text, after: current.text } : null;
  }, [calls, path, resource]);

  const fileChange = treeState.git?.files.find(file => file.path === path);
  const hasUnstaged = fileChange ? fileChange.unstaged != null : (scope === "unstaged" && data?.kind !== "empty");
  const hasStaged = fileChange ? fileChange.staged != null : (scope === "staged" && data?.kind !== "empty");
  const actionDisabled = busy || loading;

  const runAction = async (work: () => Promise<unknown>) => {
    if (busy || loading) return;
    setBusy(true);
    try {
      await work();
      setLoading(true);
      void store.refresh();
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
    <ToggleGroup type="single" variant="segmented" value={scope}
      onValueChange={value => { if (value === "all" || value === "staged" || value === "unstaged") setScope(value); }}>
      <ToggleGroupItem value="unstaged" className={scopeItem}>{i18n.text(messages.diffScopeUnstaged)}</ToggleGroupItem>
      <ToggleGroupItem value="staged" className={scopeItem}>{i18n.text(messages.diffScopeStaged)}</ToggleGroupItem>
      <ToggleGroupItem value="all" className={scopeItem}>{i18n.text(messages.diffScopeAll)}</ToggleGroupItem>
    </ToggleGroup>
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
              <Diff diff={hunk.patch} wrap={lineWrapping} highlightChanges="word" />
            </section>)}
          </div>
          : <Diff diff={data.patch} wrap={lineWrapping} highlightChanges="word" loadContext={scope === "all" ? loadContext : undefined} />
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
