import type { Text } from "@codemirror/state";

/** A one-based cursor or inclusive line-range request for the current document. */
export interface TextEditorNavigation { readonly startLine: number; readonly endLine?: number }
/** A resolved one-based inclusive line range for the current cursor or selection. */
export interface TextEditorLineRange { readonly startLine: number; readonly endLine: number }

export function resolveLineSelection(doc: Text, { startLine, endLine }: TextEditorNavigation): { anchor: number; head: number } | undefined {
  if (startLine > doc.lines || (endLine ?? startLine) > doc.lines) return undefined;
  const anchor = doc.line(startLine).from;
  return { anchor, head: endLine === undefined ? anchor : doc.line(endLine).to };
}

/** Resolve a CodeMirror selection into a one-based inclusive line range; a trailing newline boundary stays on the previous line. */
export function selectionLineRange(doc: Text, from: number, to: number): TextEditorLineRange {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const startLine = doc.lineAt(start).number;
  if (start === end) return { startLine, endLine: startLine };
  const endLineObj = doc.lineAt(end);
  const endLine = endLineObj.from === end && end > start ? doc.lineAt(end - 1).number : endLineObj.number;
  return { startLine, endLine };
}

export function formatLineRangeFragment({ startLine, endLine }: TextEditorLineRange): string {
  return startLine === endLine ? String(startLine) : `${startLine}-${endLine}`;
}
