import { diffArrays } from "diff";

/**
 * Forward-replay UTF-16 character splice:
 * keep `skip` code units from the current cursor, remove `del` code units, then insert `ins`.
 */
export type NoteDeltaOp = [skip: number, del: number, ins: string];

export type NoteChangeData =
  | { kind: "snapshot"; text: string }
  | { kind: "delta"; ops: NoteDeltaOp[] };

/** Emit a full snapshot after this many consecutive deltas so replay stays bounded. */
export const NOTE_SNAPSHOT_INTERVAL = 24;
const MAX_DIFF_EDIT_LENGTH = 4_000;
const DIFF_TIMEOUT_MS = 200;
const MAX_DELTA_OPS = 256;

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

function commonEdges(before: string, after: string): { prefix: number; suffix: number } {
  const min = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < min && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))
    && ((prefix < before.length && isLowSurrogate(before.charCodeAt(prefix)))
      || (prefix < after.length && isLowSurrogate(after.charCodeAt(prefix))))) {
    prefix--;
  }
  const maxSuffix = min - prefix;
  let suffix = 0;
  while (suffix < maxSuffix
    && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) {
    suffix++;
  }
  if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))
    && ((before.length - suffix > 0 && isHighSurrogate(before.charCodeAt(before.length - suffix - 1)))
      || (after.length - suffix > 0 && isHighSurrogate(after.charCodeAt(after.length - suffix - 1))))) {
    suffix--;
  }
  return { prefix, suffix };
}

/** Split text into chunks retaining exact line terminators so chunks.join("") === text. */
function splitRawLines(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      chunks.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < text.length) chunks.push(text.slice(start));
  return chunks;
}

export function applyNoteDelta(before: string, ops: readonly NoteDeltaOp[]): string | null {
  const parts: string[] = [];
  let cursor = 0;
  for (const [skip, del, ins] of ops) {
    if (!Number.isSafeInteger(skip) || !Number.isSafeInteger(del) || skip < 0 || del < 0) return null;
    if (cursor + skip + del > before.length) return null;
    if (skip > 0) parts.push(before.slice(cursor, cursor + skip));
    if (ins.length > 0) parts.push(ins);
    cursor += skip + del;
  }
  if (cursor < before.length) parts.push(before.slice(cursor));
  return parts.join("");
}

export function computeNoteDelta(before: string, after: string): NoteDeltaOp[] | null {
  if (before === after) return [];
  const { prefix, suffix } = commonEdges(before, after);
  const midBefore = before.slice(prefix, before.length - suffix);
  const midAfter = after.slice(prefix, after.length - suffix);

  if (midBefore.length === 0 || midAfter.length === 0
    || (!midBefore.includes("\n") && !midAfter.includes("\n"))
    || midBefore.length + midAfter.length <= 256) {
    return [[prefix, midBefore.length, midAfter]];
  }

  const parts = diffArrays(splitRawLines(midBefore), splitRawLines(midAfter), {
    maxEditLength: MAX_DIFF_EDIT_LENGTH,
    timeout: DIFF_TIMEOUT_MS,
  });
  if (!parts) return null;

  const ops: NoteDeltaOp[] = [];
  let pendingSkip = prefix;
  let removed = "";
  let added = "";

  const flush = () => {
    if (!removed && !added) return;
    const inner = commonEdges(removed, added);
    const del = removed.length - inner.prefix - inner.suffix;
    const ins = added.slice(inner.prefix, added.length - inner.suffix);
    if (del > 0 || ins.length > 0) {
      ops.push([pendingSkip + inner.prefix, del, ins]);
      pendingSkip = inner.suffix;
    } else {
      pendingSkip += removed.length;
    }
    removed = "";
    added = "";
  };

  for (const part of parts) {
    const chunk = part.value.join("");
    if (part.removed) {
      removed += chunk;
    } else if (part.added) {
      added += chunk;
    } else {
      flush();
      pendingSkip += chunk.length;
      if (ops.length > MAX_DELTA_OPS) return null;
    }
  }
  flush();

  if (!ops.length || ops.length > MAX_DELTA_OPS) return null;
  return applyNoteDelta(before, ops) === after ? ops : null;
}

/**
 * Choose between an incremental delta and a full snapshot purely by replay bound,
 * diff budget, and serialized size rather than by tool kind.
 */
export function buildNoteChange(before: string, after: string, deltaChain: number): NoteChangeData {
  const snapshot: NoteChangeData = { kind: "snapshot", text: after };
  if (deltaChain >= NOTE_SNAPSHOT_INTERVAL) return snapshot;
  const ops = computeNoteDelta(before, after);
  if (!ops || !ops.length) return snapshot;
  const delta: NoteChangeData = { kind: "delta", ops };
  return JSON.stringify(delta).length < JSON.stringify(snapshot).length ? delta : snapshot;
}
