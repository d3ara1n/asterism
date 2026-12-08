export type DirectoryDiffScope = "all" | "staged" | "unstaged";

export interface SplitPatchHunk {
  readonly index: number;
  readonly headerLine: string;
  readonly patch: string;
}

/**
 * Split a single-file unified diff into standalone per-hunk patches that can be rendered individually
 * or applied via `git apply`. Returns an empty hunk list for header-only or malformed patches.
 */
export function splitPatchHunks(patch: string): { header: string; hunks: SplitPatchHunk[] } {
  const normalized = patch.replace(/\r\n/gu, "\n");
  const lines = normalized.endsWith("\n") ? normalized.slice(0, -1).split("\n") : normalized.split("\n");
  const headerLines: string[] = [];
  const hunkGroups: { headerLine: string; lines: string[] }[] = [];
  let current: { headerLine: string; lines: string[] } | null = null;

  for (const line of lines) {
    if (line.startsWith("@@ ")) {
      current = { headerLine: line, lines: [line] };
      hunkGroups.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      headerLines.push(line);
    }
  }

  const header = headerLines.join("\n");
  const hunks = hunkGroups.map((group, index) => ({
    index,
    headerLine: group.headerLine,
    patch: `${header}\n${group.lines.join("\n")}\n`,
  }));
  return { header, hunks };
}
