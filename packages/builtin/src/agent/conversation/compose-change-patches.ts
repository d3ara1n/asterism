import { diffArrays, formatPatch, parsePatch, type StructuredPatchHunk } from "diff";
import type { AgentChangeReport } from "@asterism-app/builtin-api/contracts";

type Piece = { start: number; length: number } | { lines: readonly string[] };
const lengthOf = (piece: Piece) => "start" in piece ? piece.length : piece.lines.length;
type Replaced = { at: number; old: string[]; next: string[] };
export interface ComposedPatch { added: number; removed: number; text: string }
const emptyDigest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** Divide the sparse line sequence at a coordinate, without allocating untouched lines. */
function split(pieces: Piece[], at: number): number {
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    if (at === 0) return i;
    const length = lengthOf(piece);
    if (at < length) {
      if ("start" in piece) pieces.splice(i, 1,
        { start: piece.start, length: at }, { start: piece.start + at, length: length - at });
      else pieces.splice(i, 1, { lines: piece.lines.slice(0, at) }, { lines: piece.lines.slice(at) });
      return i + 1;
    }
    at -= length;
  }
  if (at === 0) return pieces.length;
  throw new Error("Patch runs beyond the end of the file.");
}

function replacements(hunk: StructuredPatchHunk): Replaced[] {
  const edits: Replaced[] = [];
  let at = hunk.newStart - 1;
  let edit: Replaced | undefined;
  let old = 0, next = 0;
  for (let i = 0; i < hunk.lines.length; i++) {
    const row = hunk.lines[i]!;
    const prefix = row[0] ?? " ";
    if (prefix !== " " && prefix !== "+" && prefix !== "-") throw new Error("Invalid patch row.");
    const noNewline = hunk.lines[i + 1] === "\\ No newline at end of file";
    if (noNewline) i++;
    const line = row.slice(1) + (noNewline ? "" : "\n");
    if (prefix === " ") {
      edit = undefined;
    } else {
      if (!edit) { edit = { at, old: [], next: [] }; edits.push(edit); }
      if (prefix === "-") edit.old.push(line); else edit.next.push(line);
    }
    if (prefix !== "+") old++;
    if (prefix !== "-") { next++; at++; }
  }
  if (old !== hunk.oldLines || next !== hunk.newLines) throw new Error("Invalid patch length.");
  return edits;
}

/** Compose the reported versions, not the current file. Untouched original ranges are opaque. */
export function composeChangePatches(reports: readonly AgentChangeReport[]): ComposedPatch | null {
  const first = reports[0]!, last = reports.at(-1)!;
  const startsEmpty = !first.before || first.before.digest === emptyDigest;
  const pieces: Piece[] = startsEmpty ? [] : [{ start: 0, length: Infinity }];
  const removedOriginal = new Map<number, string>();
  let originalLength = startsEmpty ? 0 : Infinity;
  try {
    for (const report of reports) {
      if (report.patch.format !== "unified") return null;
      const patches = report.patch.text ? parsePatch(report.patch.text) : [];
      if (report.patch.text && (patches.length !== 1 || patches[0]!.isBinary)) return null;
      const hunks = patches[0]?.hunks ?? [];
      let delta = 0, previousEnd = 0;
      if (!hunks.length && (report.before?.digest ?? emptyDigest) !== (report.after?.digest ?? emptyDigest)) return null;
      for (const hunk of hunks) {
        const start = hunk.oldStart - 1;
        if (![start, hunk.oldLines, hunk.newStart, hunk.newLines].every(Number.isSafeInteger)
          || start < previousEnd || hunk.newStart - 1 !== start + delta) return null;
        previousEnd = start + hunk.oldLines;
        delta += hunk.newLines - hunk.oldLines;
        for (const edit of replacements(hunk)) {
          const start = split(pieces, edit.at);
          const end = split(pieces, edit.at + edit.old.length);
          const gone = pieces.splice(start, end - start, ...(edit.next.length ? [{ lines: edit.next }] : []));
          let i = 0;
          for (const piece of gone) {
            if ("start" in piece) {
              for (let j = 0; j < piece.length; j++) removedOriginal.set(piece.start + j, edit.old[i++]!);
            } else {
              for (const line of piece.lines) if (line !== edit.old[i++]) return null;
            }
          }
        }
      }
      if (!report.after || report.after.digest === emptyDigest) {
        // Deletion reports cover the whole file; the untouched infinite tail now denotes EOF.
        const tail = pieces[0];
        if (pieces.length === 1 && tail && "start" in tail && tail.length === Infinity) {
          originalLength = tail.start;
          pieces.pop();
        } else if (pieces.length) return null;
      }
    }

    let added = 0, removed = 0, oldAt = 0, newAt = 0;
    let pending: string[] = [];
    const hunks: StructuredPatchHunk[] = [];
    const flush = (until: number): boolean => {
      const previous: string[] = [];
      // Every removed original row must be supplied by a patch. Never materialize an unknown gap.
      if (until - oldAt > removedOriginal.size) return false;
      for (let i = oldAt; i < until; i++) {
        const line = removedOriginal.get(i);
        if (line === undefined) return false;
        previous.push(line);
      }
      const next = pending;
      pending = [];
      const parts = diffArrays(previous, next, { timeout: 1000 });
      if (!parts) return false;
      for (const part of parts) {
        if (part.added || part.removed) {
          let hunk = hunks.at(-1);
          if (!hunk || hunk.oldStart - 1 + hunk.oldLines !== oldAt || hunk.newStart - 1 + hunk.newLines !== newAt) {
            hunk = { oldStart: oldAt + 1, newStart: newAt + 1, oldLines: 0, newLines: 0, lines: [] };
            hunks.push(hunk);
          }
          for (const line of part.value) {
            hunk.lines.push((part.added ? "+" : "-") + (line.endsWith("\n") ? line.slice(0, -1) : line));
            if (!line.endsWith("\n")) hunk.lines.push("\\ No newline at end of file");
          }
          if (part.added) { hunk.newLines += part.value.length; added += part.value.length; }
          else { hunk.oldLines += part.value.length; removed += part.value.length; }
        }
        if (!part.added) oldAt += part.value.length;
        if (!part.removed) newAt += part.value.length;
      }
      return true;
    };
    for (const piece of pieces) {
      if ("lines" in piece) {
        for (const line of piece.lines) pending.push(line);
      } else {
        if (!flush(piece.start)) return null;
        oldAt += piece.length;
        newAt += piece.length;
      }
    }
    if (oldAt !== Infinity && !flush(originalLength)) return null;
    const label = (endpoint: AgentChangeReport["before"]) => endpoint?.location.replace(/[\r\n\t]/gu, " ") ?? "/dev/null";
    return { added, removed, text: hunks.length ? formatPatch({
      oldFileName: label(first.before), newFileName: label(last.after), oldHeader: "", newHeader: "", hunks,
    }) : "" };
  } catch {
    return null;
  }
}
