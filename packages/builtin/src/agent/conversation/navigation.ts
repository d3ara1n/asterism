/** One slot per resident item. Layout offsets exclude the canvas transform and the item's entrance motion. */
export function timelineRow(rows: HTMLElement, index: number) {
  return rows.children.item(index) as HTMLElement | null;
}

/** Last row starting at or before a viewport edge, clamped to the resident range. */
export function rowIndexAt(rows: HTMLElement, offset: number) {
  return indexAt(rows.childElementCount, index => timelineRow(rows, index)!.offsetTop, offset);
}

function indexAt(count: number, startAt: (index: number) => number, offset: number) {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (startAt(middle) <= offset) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

export interface ReadingPosition {
  /** Index into the chapter starts; 0 when the reading line is above the first input. */
  chapter: number;
  /** Position between this chapter's navigation target and the next one's, from 0 to 1. */
  progress: number;
  /** The chapter's input has scrolled above the reading line. */
  past: boolean;
}

/**
 * Locates the reader by input chapters. `startAt` reads ascending layout offsets on demand, `offset` is the scroll position,
 * `end` is the last reachable scroll position, and `inset` places the reading line below the viewport top where navigation lands inputs.
 * The final scroll position always belongs to the last chapter, even when its input is below the reading line.
 */
export function readingPosition(count: number, startAt: (index: number) => number, offset: number, end: number, inset: number): ReadingPosition {
  const line = offset + inset;
  const atEnd = offset >= end - 1;
  const chapter = atEnd ? count - 1 : indexAt(count, startAt, line);
  const start = startAt(chapter) - inset;
  const finish = chapter + 1 === count ? end : startAt(chapter + 1) - inset;
  const progress = atEnd ? 1 : finish <= start ? (offset >= finish ? 1 : 0) : Math.max(0, Math.min(1, (offset - start) / (finish - start)));
  return { chapter, progress, past: start < offset };
}
