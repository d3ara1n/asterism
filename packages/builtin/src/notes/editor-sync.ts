import { ResourceCreated, ResourceRemoved, ResourceRenamed, type ResourceRef } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { parseEditorText, serializeEditorText, type TextFormat } from "../editor/text-format.ts";
import { NoteChanged } from "./contract.ts";

export interface NoteSyncState {
  readonly savedText: string;
  readonly bufferText: string;
  readonly format: TextFormat;
  readonly pendingSaveText: string | null;
  readonly dismissedExternalText: string | null;
  readonly externalBannerText: string | null;
}

export type NoteReconcileResult =
  | {
    readonly action: "noop";
    readonly savedText: string;
    readonly externalBannerText: string | null;
    readonly dismissedExternalText: string | null;
  }
  | {
    readonly action: "auto_sync";
    readonly savedText: string;
    readonly bufferText: string;
    readonly format: TextFormat;
  }
  | {
    readonly action: "conflict";
    readonly savedText: string;
    readonly externalBannerText: string;
    readonly dismissedExternalText: null;
  };

/**
 * Reconcile a freshly read persisted note text against the editor's current buffer state.
 * Clean buffers auto-sync silently; dirty buffers keep local edits and surface a conflict banner
 * for each unseen external revision.
 */
export function reconcileExternalNote(state: NoteSyncState, latestText: string): NoteReconcileResult {
  const currentSerialized = serializeEditorText(state.bufferText, state.format);
  if (latestText === currentSerialized) {
    return { action: "noop", savedText: latestText, externalBannerText: null, dismissedExternalText: null };
  }
  if (state.pendingSaveText !== null && latestText === state.pendingSaveText) {
    return { action: "noop", savedText: latestText, externalBannerText: null, dismissedExternalText: null };
  }
  if (currentSerialized === state.savedText) {
    const parsed = parseEditorText(latestText);
    return { action: "auto_sync", savedText: latestText, bufferText: parsed.content, format: parsed.format };
  }
  if (latestText === state.savedText) {
    return {
      action: "noop",
      savedText: state.savedText,
      externalBannerText: state.externalBannerText,
      dismissedExternalText: state.dismissedExternalText,
    };
  }
  if (latestText === state.dismissedExternalText) {
    return {
      action: "noop",
      savedText: latestText,
      externalBannerText: null,
      dismissedExternalText: state.dismissedExternalText,
    };
  }
  return { action: "conflict", savedText: latestText, externalBannerText: latestText, dismissedExternalText: null };
}

/**
 * Cheap synchronous fingerprint of timeline records that can affect a note's text, title, or availability.
 * Unrelated layout changes and other objects' records leave this fingerprint unchanged.
 */
export function noteSyncFingerprint(
  snapshot: RendererSessionSnapshot | null,
  noteId: string,
  projectedText: string | null,
): string {
  if (!snapshot) return `none|${projectedText === null ? "0" : "1"}`;
  const changes = snapshot.records.index({ scope: "timeline", source: noteId, contracts: [NoteChanged.id] });
  const lifecycle = snapshot.records.index({
    scope: "timeline",
    contracts: [ResourceCreated.id, ResourceRenamed.id, ResourceRemoved.id],
  });
  const changeTip = changes.at(-1)?.id ?? "";
  const lifecycleTip = lifecycle.at(-1)?.id ?? "";
  return `${snapshot.id}|${changes.length}:${changeTip}|${lifecycle.length}:${lifecycleTip}|${projectedText === null ? "0" : "1"}`;
}

interface NoteObserverEntry {
  mounts: number;
  fingerprint: string | null;
  listeners: Set<() => void>;
}

const observers = new Map<string, NoteObserverEntry>();

function keyOf(ref: Pick<ResourceRef, "sessionId" | "id">): string {
  return `${ref.sessionId}:${ref.id}`;
}

function entryFor(key: string): NoteObserverEntry {
  let entry = observers.get(key);
  if (!entry) {
    entry = { mounts: 0, fingerprint: null, listeners: new Set() };
    observers.set(key, entry);
  }
  return entry;
}

function prune(key: string, entry: NoteObserverEntry): void {
  if (entry.mounts === 0 && entry.listeners.size === 0) observers.delete(key);
}

function notify(entry: NoteObserverEntry): void {
  for (const listener of entry.listeners) listener();
}

/** Called by mounted NoteActions headers to register observation and detect note-relevant session changes. */
export function mountNoteObserver(ref: Pick<ResourceRef, "sessionId" | "id">, initialFingerprint: string): () => void {
  const key = keyOf(ref);
  const entry = entryFor(key);
  const wasUnobserved = entry.mounts === 0;
  const changed = entry.fingerprint !== null && entry.fingerprint !== initialFingerprint;
  entry.mounts++;
  entry.fingerprint = initialFingerprint;
  if (wasUnobserved || changed) notify(entry);
  return () => {
    entry.mounts = Math.max(0, entry.mounts - 1);
    if (entry.mounts === 0) {
      entry.fingerprint = null;
      notify(entry);
    }
    prune(key, entry);
  };
}

export function updateNoteObserver(ref: Pick<ResourceRef, "sessionId" | "id">, fingerprint: string): void {
  const entry = observers.get(keyOf(ref));
  if (!entry || entry.fingerprint === fingerprint) return;
  entry.fingerprint = fingerprint;
  notify(entry);
}

export function hasLiveNoteObserver(ref: Pick<ResourceRef, "sessionId" | "id">): boolean {
  return (observers.get(keyOf(ref))?.mounts ?? 0) > 0;
}

export function subscribeNoteObserver(ref: Pick<ResourceRef, "sessionId" | "id">, listener: () => void): () => void {
  const key = keyOf(ref);
  const entry = entryFor(key);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    prune(key, entry);
  };
}
