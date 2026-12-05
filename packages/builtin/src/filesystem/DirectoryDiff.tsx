import { useIsPresent } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Diff, IslandPanel, useI18n, useRendererCalls, useRendererEvents, useRendererIsland } from "@asterism-app/sdk/renderer";
import { ResourcePresenceChanged, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { ResourceSourceChip } from "@asterism-app/ui/reference-chip";
import { ResourceLocationActions } from "@asterism-app/ui/resource-location-actions";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { RefreshCw, WrapText } from "lucide-react";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { ReadDirectoryDiff, ReadDirectoryFile, ReadDirectoryGitBase } from "./editor-contract";
import { filesystemMessages as messages } from "../messages/filesystem";
import type { TreeStore } from "./tree-store";

type DiffData = z.infer<typeof ReadDirectoryDiff.output>;
const sameDiff = (a: DiffData, b: DiffData) => a.kind === b.kind && (a.kind !== "patch" || (b.kind === "patch" && a.patch === b.patch));

/** A selected diff reloads after browser refresh, even when the status list itself did not change. */
export default function DirectoryDiff({ resource, path, store }: { resource: ResourceRef; path: string; store: TreeStore }) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const events = useRendererEvents();
  const island = useRendererIsland();
  const present = useIsPresent();
  useEffect(() => present ? store.acquire() : undefined, [present, store]);
  useEffect(() => {
    const subscription = events.subscribe(ResourcePresenceChanged, {}, event => {
      if (event.data.sessionId === resource.sessionId && event.data.disappeared.includes(resource.id)) void island.close({ force: true });
    });
    return () => subscription.close();
  }, [events, island, resource.sessionId, resource.id]);
  const [data, setData] = useState<DiffData | null>(null);
  const [error, setError] = useState<UiText | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [lineWrapping, setLineWrapping] = useState(true);
  useEffect(() => {
    if (!present) return;
    let controller: AbortController;
    // Git refreshes reread in the background; an unchanged result keeps the current object and its parsed diff.
    const read = (background: boolean) => {
      controller?.abort(); controller = new AbortController();
      const { signal } = controller;
      if (!background) { setLoading(true); setError(null); }
      void calls.invoke(ReadDirectoryDiff, { path }, { object: resource, signal }).then(value => {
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
  }, [present, calls, resource, path, store, attempt]);
  const loadContext = useCallback(async () => {
    const [base, current] = await Promise.all([
      calls.invoke(ReadDirectoryGitBase, { path }, { object: resource }),
      calls.invoke(ReadDirectoryFile, { path }, { object: resource }),
    ]);
    return current.kind === "text" ? { before: base.text, after: current.text } : null;
  }, [calls, path, resource]);
  return <IslandPanel title={path} source={<ResourceSourceChip resource={resource} />} description={i18n.text(messages.diffBase)} action={<>
    <IconButton label={i18n.text(commonMessages.wordWrap)} aria-pressed={lineWrapping} disabled={data?.kind !== "patch"}
      variant={lineWrapping ? "selected" : "ghost"} onClick={() => setLineWrapping(value => !value)}><WrapText /></IconButton>
    <IconButton label={i18n.text(messages.directoryRefresh)} disabled={loading} onClick={() => setAttempt(value => value + 1)}>
      {loading ? <Spinner /> : <RefreshCw />}
    </IconButton>
    <ResourceLocationActions resource={resource} location={path} />
  </>}>
    {error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>}
    {data?.kind === "patch" ? <Diff diff={data.patch} wrap={lineWrapping} highlightChanges="word" loadContext={loadContext} />
      : data ? <p className="type-caption text-muted-foreground">{i18n.text(data.kind === "binary" ? messages.diffBinary : messages.diffEmpty)}</p>
      : loading ? <Spinner /> : null}
  </IslandPanel>;
}
