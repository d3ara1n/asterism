const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** A single-line header excerpt; stops scanning once the normalized prefix must be truncated. */
export function headerExcerptText(text: string, limit = 160): string {
  let summary = "", length = 0, space = false;
  for (const { segment } of graphemes.segment(text)) {
    if (/^\s+$/u.test(segment)) {
      space = length > 0;
      continue;
    }
    if (length === limit || (space && length === limit - 1)) return summary + "…";
    if (space) {
      summary += " ";
      length++;
      space = false;
    }
    summary += segment;
    length++;
  }
  return summary;
}
