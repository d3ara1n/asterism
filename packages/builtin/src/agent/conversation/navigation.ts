import { displayInputParts, inputFileName, type AgentInputPart, type AgentMessageSender } from "@asterism-app/builtin-api/contracts";

const previewLength = 600;

export interface InputPreview {
  id: string;
  sender: AgentMessageSender;
  summary: string;
  preview: string;
}

export interface ConversationOutline {
  chapters: readonly InputPreview[];
  /** Number of inputs before the resident window. */
  preceding: number;
  /** More records follow the resident window, not necessarily more inputs. */
  later: boolean;
}

export function inputPreview(id: string, input: { parts: readonly AgentInputPart[]; sender: AgentMessageSender }): InputPreview {
  const parts = displayInputParts(input);
  const text = parts.filter(part => part.kind === "text").map(part => part.text).join("\n").trim();
  const content = text || parts.filter(part => part.kind !== "text").map(inputFileName).join("\n");
  const excerpt = content.slice(0, previewLength);
  return { id, sender: input.sender, summary: excerpt.replace(/\s+/gu, " ").trim(),
    preview: content.length > previewLength ? `${excerpt}…` : excerpt };
}

/** One slot per resident item. Layout offsets exclude the canvas transform and the item's entrance motion. */
export function timelineRow(rows: HTMLElement, index: number) {
  return rows.children.item(index) as HTMLElement | null;
}

/** Last row starting at or before a viewport edge, clamped to the resident range. */
export function rowIndexAt(rows: HTMLElement, offset: number) {
  return Math.max(0, indexAt(rows.childElementCount, index => timelineRow(rows, index)!.offsetTop, offset));
}

function indexAt(count: number, startAt: (index: number) => number, offset: number) {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (startAt(middle) <= offset) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export interface ReadingPosition {
  /** Index in the full outline, including inputs outside the resident rows. */
  chapter: number;
  /** Progress requires both the chapter start and its end to be measurable. */
  progress: number | null;
  /** The chapter's input has scrolled above the reading line. */
  past: boolean;
}

/**
 * Locates the reader by input chapters. `startAt` reads ascending layout offsets on demand, `offset` is the scroll position,
 * `end` is the last reachable scroll position, and `inset` places the reading line below the viewport top where navigation lands inputs.
 * Only the actual timeline tip belongs to the last chapter regardless of the reading line.
 * Before the first resident input we are still reading the preceding chapter, if one exists.
 */
export function readingPosition(count: number, startAt: (index: number) => number, offset: number, end: number, inset: number,
  { preceding, later }: { preceding: number; later: boolean }): ReadingPosition {
  const line = offset + inset;
  const atEnd = !later && offset >= end - 1;
  const index = atEnd ? count - 1 : indexAt(count, startAt, line);
  if (index < 0 && (preceding > 0 || !count)) {
    return { chapter: Math.max(0, preceding - 1), progress: null, past: preceding > 0 };
  }
  const local = Math.max(0, index);
  const chapter = preceding + local;
  const start = startAt(local) - inset;
  if (local + 1 === count && later) return { chapter, progress: null, past: start < offset };
  const finish = local + 1 === count ? end : startAt(local + 1) - inset;
  const progress = atEnd ? 1 : finish <= start ? (offset >= finish ? 1 : 0) : Math.max(0, Math.min(1, (offset - start) / (finish - start)));
  return { chapter, progress, past: start < offset };
}
