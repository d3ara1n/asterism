import { referenceMarkdown, resourceUrl } from "@asterism-app/sdk/contracts";
import { formatLineRangeFragment, type TextEditorLineRange } from "../editor/navigation.ts";

/** Format a note reference with an optional 1-based inclusive line range. */
export function formatNoteReference(resourceId: string, title: string, range?: TextEditorLineRange): string {
  if (!range) return referenceMarkdown(title, resourceUrl(resourceId, ""));
  const fragment = formatLineRangeFragment(range);
  return referenceMarkdown(`${title}:${fragment}`, resourceUrl(resourceId, "", fragment));
}
