import type { z } from "zod";
import type { DirectoryList } from "./contract.ts";

type ListEntry = z.infer<typeof DirectoryList.schema>["entries"][number];

const rank: Record<ListEntry["type"], number> = { directory: 0, file: 1, other: 2 };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Listing order follows the file system; the view groups directories first, then files and special entries, each in natural name order. */
export function sortEntries<T extends ListEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => rank[a.type] - rank[b.type] || collator.compare(a.name, b.name));
}

/** Resource-relative location of an entry inside the listed directory, where '.' denotes the root. */
export function entryPath(directory: string, name: string): string {
  const parent = directory.replace(/\/+$/u, "");
  return parent === "" || parent === "." ? name : `${parent}/${name}`;
}

/** Compact model view of a directory listing: emits the shared FileRef source once instead of repeating it on every file entry. */
export function listToModel(data: z.infer<typeof DirectoryList.schema>): string {
  const count = data.entries.length;
  const header = `${JSON.stringify(data.path)} · ${count} ${count === 1 ? "entry" : "entries"}${data.truncated ? " · truncated" : ""}`;
  const lines = [header];
  const source = data.entries.find(entry => entry.ref)?.ref?.source;
  if (source) {
    const parent = data.path.replace(/\/+$/u, "");
    const locator = parent === "" || parent === "." ? "entry name" : `${JSON.stringify(`${parent}/`)} + entry name`;
    lines.push(`FileRef for each file entry: source=${JSON.stringify(source)}, locator.path=${locator}`);
  }
  if (!count) lines.push("Empty directory.");
  else for (const entry of data.entries) lines.push(`${entry.type === "directory" ? "dir" : entry.type} ${JSON.stringify(entry.name)}`);
  if (data.truncated) lines.push("Listing stopped at the 500-entry limit.");
  return lines.join("\n");
}
