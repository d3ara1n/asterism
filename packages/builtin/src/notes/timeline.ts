import type { Decoded, SessionSnapshot } from "@asterism-app/sdk/contracts";
import { MAX_NOTE_LENGTH, NoteChanged } from "./contract.ts";
import { applyNoteDelta, NOTE_SNAPSHOT_INTERVAL } from "./delta.ts";

export interface FoldedNote {
  readonly text: string;
  readonly deltaChain: number;
}

type DecodedNoteChange = Decoded<typeof NoteChanged.schema._output>;

const CACHE_LIMIT = 256;
const foldedCache = new Map<string, FoldedNote | null>();

function remember(key: string, value: FoldedNote | null): FoldedNote | null {
  if (foldedCache.size >= CACHE_LIMIT) {
    const oldest = foldedCache.keys().next().value;
    if (oldest !== undefined) foldedCache.delete(oldest);
  }
  foldedCache.set(key, value);
  return value;
}

function replay(baseText: string, records: readonly DecodedNoteChange[], startIndex: number): FoldedNote | null {
  let text = baseText;
  let deltaChain = 0;
  for (let i = startIndex; i < records.length; i++) {
    const entry = records[i]!;
    if (entry.status !== "known") return null;
    if (entry.data.kind === "snapshot") {
      text = entry.data.text;
      deltaChain = 0;
    } else {
      const next = applyNoteDelta(text, entry.data.ops);
      if (next === null || next.length > MAX_NOTE_LENGTH) return null;
      text = next;
      deltaChain++;
    }
  }
  return { text, deltaChain };
}

function lastSnapshotIndex(records: readonly DecodedNoteChange[]): number {
  for (let i = records.length - 1; i >= 0; i--) {
    const entry = records[i]!;
    if (entry.status === "known" && entry.data.kind === "snapshot") return i;
  }
  return -1;
}

/**
 * Reconstruct a note's text at the snapshot's timeline cursor from its creation text
 * and timeline-scoped NoteChanged records (latest snapshot + subsequent deltas).
 */
export function foldNoteState(baseText: string, snapshot: SessionSnapshot, noteId: string): FoldedNote | null {
  if (baseText.length > MAX_NOTE_LENGTH) return null;
  const index = snapshot.records.index({ scope: "timeline", source: noteId, contracts: [NoteChanged.id] });
  if (!index.length) return { text: baseText, deltaChain: 0 };

  const tipId = index.at(-1)!.id;
  const cacheKey = `${snapshot.id}:${noteId}:${tipId}`;
  const cached = foldedCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const windowLimit = NOTE_SNAPSHOT_INTERVAL + 1;
  const tail = snapshot.records.query(NoteChanged, {
    scope: "timeline", source: noteId, edge: "last", limit: windowLimit,
  });
  const tailSnapshot = lastSnapshotIndex(tail);
  if (tailSnapshot >= 0) {
    const anchor = tail[tailSnapshot]!;
    const snapshotText = anchor.status === "known" && anchor.data.kind === "snapshot" ? anchor.data.text : baseText;
    return remember(cacheKey, replay(snapshotText, tail, tailSnapshot + 1));
  }
  if (tail.length === index.length) {
    return remember(cacheKey, replay(baseText, tail, 0));
  }

  const all = snapshot.records.query(NoteChanged, { scope: "timeline", source: noteId });
  const anchorIndex = lastSnapshotIndex(all);
  if (anchorIndex >= 0) {
    const anchor = all[anchorIndex]!;
    const snapshotText = anchor.status === "known" && anchor.data.kind === "snapshot" ? anchor.data.text : baseText;
    return remember(cacheKey, replay(snapshotText, all, anchorIndex + 1));
  }
  return remember(cacheKey, replay(baseText, all, 0));
}
