import { referenceMarkdown, resourceUrl } from "@asterism-app/sdk/contracts";
import { formatLineRangeFragment, type TextEditorLineRange, type TextEditorNavigation } from "../editor/navigation.ts";

/** Collapse portable relative aliases before assigning an editor identity. Other paths keep their original spelling and validation. */
export function directoryFileLocation(path: string): string {
  if (path.startsWith("/") || /[:\\\0]/u.test(path)) return path;
  const parts = path.split("/");
  if (parts.includes("..")) return path;
  return parts.filter(part => part !== "" && part !== ".").join("/") || ".";
}

/** A directory text reference moves the cursor to a line or selects an inclusive line range. */
export function parseLineFragment(fragment: string | undefined): TextEditorNavigation | undefined {
  const match = fragment?.match(/^(\d+)(?:-(\d+))?$/u);
  if (!match) return undefined;
  const startLine = Number(match[1]);
  if (!Number.isSafeInteger(startLine) || startLine < 1) return undefined;
  if (match[2] === undefined) return { startLine };
  const endLine = Number(match[2]);
  return Number.isSafeInteger(endLine) && endLine >= startLine ? { startLine, endLine } : undefined;
}

/** Format a resource location (and optional 1-based inclusive line range) as a portable Markdown reference link. */
export function formatDirectoryReference(resourceId: string, path: string, range?: TextEditorLineRange): string {
  const clean = path.endsWith("/") ? path.slice(0, -1) : path;
  const location = directoryFileLocation(clean);
  const slash = location.lastIndexOf("/");
  const name = slash < 0 ? location : location.slice(slash + 1);
  if (!range) return referenceMarkdown(name, resourceUrl(resourceId, location));
  const fragment = formatLineRangeFragment(range);
  return referenceMarkdown(`${name}:${fragment}`, resourceUrl(resourceId, location, fragment));
}
