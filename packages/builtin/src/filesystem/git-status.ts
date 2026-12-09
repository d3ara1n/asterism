import type { GitChange, GitSummary } from "./contract.ts";
import type { GitWorktree } from "./git-repository.ts";
import { git } from "./git.ts";

function classifyCode(code: string): Exclude<GitChange["status"], "untracked"> | null {
  if (code === "." || code === " ") return null;
  if (code === "D") return "deleted";
  if (code === "R") return "renamed";
  if (code === "A" || code === "C") return "added";
  return "modified";
}

function classify(x: string, y: string): GitChange["status"] {
  if (x === "D" || y === "D") return "deleted";
  if (x === "R" || y === "R") return "renamed";
  if (x === "A" || x === "C" || y === "A" || y === "C") return "added";
  return "modified";
}

/** Read HEAD OID and branch name from the same porcelain snapshot as the files. Paths are repository-relative. */
export function parseStatus(output: string, prefix: string): { head: string | null; branch: string | null; files: GitChange[] } {
  const records = output.split("\0");
  const files: GitChange[] = [];
  let head: string | null | undefined;
  let branch: string | null | undefined;
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    if (record.startsWith("# branch.oid ")) {
      const oid = record.slice("# branch.oid ".length);
      if (oid === "(initial)") head = null;
      else if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(oid)) head = oid;
      continue;
    }
    if (record.startsWith("# branch.head ")) {
      const name = record.slice("# branch.head ".length);
      branch = name === "(detached)" ? null : name;
      continue;
    }
    const type = record[0];
    let path: string, oldPath: string | undefined, status: GitChange["status"];
    let staged: GitChange["staged"] = null, unstaged: GitChange["unstaged"] = null;
    if (type === "?") {
      path = record.slice(2);
      status = "untracked";
      unstaged = "untracked";
    } else if (type === "1" || type === "2" || type === "u") {
      // Consume only the fixed header; a path can contain spaces, tabs, and newlines.
      const fields = record.split(" ", type === "1" ? 8 : type === "2" ? 9 : 10);
      const origPath = type === "2" ? records[++i] : undefined; // The source of a rename/copy is the next NUL record.
      const xy = fields[1];
      if (xy?.length !== 2) continue;
      status = classify(xy[0]!, xy[1]!);
      staged = classifyCode(xy[0]!);
      unstaged = classifyCode(xy[1]!);
      path = record.slice(fields.join(" ").length + 1);
      if (staged === "renamed" && origPath && origPath.startsWith(prefix) && origPath.length > prefix.length) {
        oldPath = origPath.slice(prefix.length);
      }
    } else continue;
    if (path.startsWith(prefix) && path.length > prefix.length) {
      files.push({ path: path.slice(prefix.length), ...(oldPath ? { oldPath } : {}), status, staged, unstaged });
    }
  }
  if (head === undefined) throw new Error("Git status did not report HEAD.");
  return { head, branch: branch ?? null, files };
}

/** Sum `git diff --numstat -z --no-renames`; binary files report '-' and contribute no lines. */
export function sumNumstat(output: string): { added: number; removed: number } {
  let added = 0, removed = 0;
  for (const record of output.split("\0")) {
    const [a, r] = record.split("\t");
    if (r === undefined) continue;
    if (a !== "-") added += Number(a);
    if (r !== "-") removed += Number(r);
  }
  return { added, removed };
}

/** Staged and unstaged changes against HEAD within the resource, without requiring another repository probe. */
export async function readDirectoryStatus(root: string, repository: GitWorktree, signal: AbortSignal, run = git): Promise<GitSummary> {
  const status = await run(root, ["status", "--porcelain=v2", "--branch", "--no-ahead-behind", "-z", "--untracked-files=normal", "--", "."], signal);
  const { files, head, branch } = parseStatus(status, repository.prefix);
  const meta = {
    branch,
    head: head ? head.slice(0, 7) : null,
    ...(repository.gitDir !== repository.commonDir ? { linkedWorktree: true as const } : {}),
    ...(repository.prefix ? { scoped: true as const } : {}),
  };
  if (files.every(file => file.status === "untracked")) return { files, added: 0, removed: 0, ...meta };
  // An unborn branch compares against the empty tree of the repository's object format.
  const base = head ?? (await run(root, ["hash-object", "-t", "tree", "--stdin"], signal)).trim();
  const numstat = await run(root, ["diff", base, "--numstat", "-z", "--no-renames", "--", "."], signal);
  return { files, ...sumNumstat(numstat), ...meta };
}
