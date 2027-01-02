import type { Decoded, SessionSnapshot } from "@asterism-app/sdk/contracts";
import { MAX_NOTE_LENGTH, NoteChanged } from "./contract.ts";
import { applyNoteDelta, NOTE_SNAPSHOT_INTERVAL } from "./delta.ts";

export interface FoldedNote {
  readonly text: string;
  readonly deltaChain: number;
}

type DecodedNoteChange = Decoded<typeof NoteChanged.schema._output>;

interface CachedFold {
  readonly tipId: string;
  readonly baseText: string;
  readonly state: FoldedNote | null;
}

const CACHE_LIMIT = 256;
const foldedCache = new Map<string, CachedFold>();

function remember(key: string, entry: CachedFold): FoldedNote | null {
  foldedCache.delete(key);
  if (foldedCache.size >= CACHE_LIMIT) {
    const oldest = foldedCache.keys().next().value;
    if (oldest !== undefined) foldedCache.delete(oldest);
  }
  foldedCache.set(key, entry);
  return entry.state;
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

function lastSnapshot(records: readonly DecodedNoteChange[]): { index: number; text: string } | null {
  for (let i = records.length - 1; i >= 0; i--) {
    const entry = records[i]!;
    if (entry.status === "known" && entry.data.kind === "snapshot") {
      return { index: i, text: entry.data.text };
    }
  }
  return null;
}

/**
 * Reconstruct a note's text at the snapshot's timeline cursor from its creation text
 * and timeline-scoped NoteChanged records (latest snapshot + subsequent deltas).
 */
export function foldNoteState(baseText: string, snapshot: SessionSnapshot, noteId: string): FoldedNote | null {
  if (baseText.length > MAX_NOTE_LENGTH) return null;
  const [tip] = snapshot.records.index({ scope: "timeline", source: noteId, contracts: [NoteChanged.id], edge: "last" });
  if (!tip) return { text: baseText, deltaChain: 0 };

  const tipId = tip.id;
  const cacheKey = `${snapshot.id}:${noteId}`;
  const cached = foldedCache.get(cacheKey);
  if (cached !== undefined && cached.tipId === tipId && cached.baseText === baseText) {
    foldedCache.delete(cacheKey);
    foldedCache.set(cacheKey, cached);
    return cached.state;
  }

  const windowLimit = NOTE_SNAPSHOT_INTERVAL + 1;
  const tail = snapshot.records.query(NoteChanged, {
    scope: "timeline", source: noteId, edge: "last", limit: windowLimit,
  });
  const tailAnchor = lastSnapshot(tail);
  if (tailAnchor) {
    return remember(cacheKey, { tipId, baseText, state: replay(tailAnchor.text, tail, tailAnchor.index + 1) });
  }
  if (tail.length < windowLimit) {
    return remember(cacheKey, { tipId, baseText, state: replay(baseText, tail, 0) });
  }

  // An unanchored full window can omit earlier deltas. Read only the missing prefix.
  const prefix = snapshot.records.query(NoteChanged, { scope: "timeline", source: noteId, before: tail[0]!.record.id });
  const anchor = lastSnapshot(prefix);
  return remember(cacheKey, { tipId, baseText, state: replay(anchor?.text ?? baseText, [...prefix, ...tail], anchor ? anchor.index + 1 : 0) });
}
