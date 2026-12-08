import { rm } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { FilesystemError, failed, rejected } from "./errors.ts";
import { git, GitExit, gitWrite, insideWorkTree } from "./git.ts";
import { readDirectoryDiff, splitPatchHunks } from "./git-diff.ts";
import { discoverGitWorktree } from "./git-repository.ts";
import { directoryEntryTarget } from "./paths.ts";

async function resolveGitRoot(root: string, signal: AbortSignal): Promise<{ root: string; worktree: string }> {
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo || !await insideWorkTree(base.root, signal)) {
    throw new FilesystemError(rejected("not_repository", "This directory is not inside a Git repository."));
  }
  return { root: base.root, worktree: repo.worktree };
}

async function resolveScopedGitPaths(root: string, paths: readonly string[] | undefined): Promise<{ root: string; targets: string[] }> {
  const base = await directoryEntryTarget(root, ".");
  if (!paths || paths.length === 0) return { root: base.root, targets: ["."] };
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    const clean = raw.endsWith("/") && raw.length > 1 ? raw.slice(0, -1) : raw;
    const entry = await directoryEntryTarget(base.root, clean || ".");
    const target = resolve(entry.root, clean || ".");
    const rel = relative(base.root, target).split(sep).join("/") || ".";
    if (!seen.has(rel)) {
      seen.add(rel);
      targets.push(rel);
    }
  }
  return { root: base.root, targets };
}

async function hasHeadCommit(cwd: string, signal: AbortSignal): Promise<boolean> {
  try {
    await git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"], signal);
    return true;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof GitExit && error.exitCode === 1) return false;
    throw error;
  }
}

function wrapGitError(error: unknown, operation: string): never {
  if (error instanceof FilesystemError) throw error;
  if (error instanceof GitExit) throw new FilesystemError(failed("git_failed", `${operation}: ${error.message}`));
  throw error;
}

export async function stageDirectoryChanges(root: string, paths: readonly string[] | undefined, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await resolveGitRoot(root, signal);
  const { root: scopedRoot, targets } = await resolveScopedGitPaths(root, paths);
  try {
    await gitWrite(scopedRoot, ["--literal-pathspecs", "add", "-A", "--", ...targets], signal);
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Stage changes");
  }
}

export async function unstageDirectoryChanges(root: string, paths: readonly string[] | undefined, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  await resolveGitRoot(root, signal);
  const { root: scopedRoot, targets } = await resolveScopedGitPaths(root, paths);
  try {
    if (await hasHeadCommit(scopedRoot, signal)) {
      await gitWrite(scopedRoot, ["--literal-pathspecs", "reset", "-q", "HEAD", "--", ...targets], signal);
    } else {
      await gitWrite(scopedRoot, ["--literal-pathspecs", "rm", "-r", "--cached", "-q", "--ignore-unmatch", "--", ...targets], signal);
    }
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Unstage changes");
  }
}

export async function discardDirectoryChanges(root: string, paths: readonly string[] | undefined, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const { root: scopedRoot, worktree } = await resolveGitRoot(root, signal);
  const { targets } = await resolveScopedGitPaths(scopedRoot, paths);
  try {
    const raw = await git(scopedRoot, ["--literal-pathspecs", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...targets], signal);
    const records = raw.split("\0").filter(Boolean);
    const untracked: string[] = [];
    const tracked: string[] = [];
    for (let i = 0; i < records.length; i++) {
      const record = records[i]!;
      const xy = record.slice(0, 2);
      const repoPath = record.slice(3);
      if (xy[0] === "R" || xy[0] === "C") i++; // Skip rename/copy source record.
      if (!repoPath) continue;
      if (xy === "??") untracked.push(repoPath);
      else if (xy[1] !== " ") tracked.push(repoPath);
    }

    if (tracked.length > 0) {
      await gitWrite(worktree, ["--literal-pathspecs", "checkout", "--", ...tracked], signal);
    }
    for (const repoPath of untracked) {
      signal.throwIfAborted();
      const abs = resolve(worktree, repoPath);
      const relFromScoped = relative(scopedRoot, abs);
      // Verify the deletion target remains inside the directory resource before removing.
      await directoryEntryTarget(scopedRoot, relFromScoped);
      await rm(abs, { recursive: true, force: true });
    }
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Discard changes");
  }
}

export type HunkAction = "stage" | "unstage" | "discard";

export async function applyDirectoryHunk(
  root: string,
  path: string,
  scope: "staged" | "unstaged",
  action: HunkAction,
  hunkIndex: number,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  if ((action === "stage" || action === "discard") && scope !== "unstaged") {
    throw new FilesystemError(rejected("invalid_scope", `Cannot ${action} a hunk from the staged diff.`));
  }
  if (action === "unstage" && scope !== "staged") {
    throw new FilesystemError(rejected("invalid_scope", "Cannot unstage a hunk from the unstaged diff."));
  }
  const { root: scopedRoot, worktree } = await resolveGitRoot(root, signal);
  const selected = await directoryEntryTarget(scopedRoot, path);

  if (scope === "unstaged") {
    const status = await git(scopedRoot, ["--literal-pathspecs", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", path], signal);
    if (status.startsWith("?? ")) {
      if (action === "stage") { await stageDirectoryChanges(scopedRoot, [path], signal); return; }
      if (action === "discard") { await discardDirectoryChanges(scopedRoot, [path], signal); return; }
    }
  }

  const diff = await readDirectoryDiff(selected.root, path, signal, scope);
  if (diff.kind !== "patch") {
    throw new FilesystemError(rejected("no_patch", "No text patch hunks are available for this file."));
  }
  const { hunks } = splitPatchHunks(diff.patch);
  const target = hunks[hunkIndex];
  if (!target) {
    throw new FilesystemError(rejected("invalid_hunk", `Hunk #${hunkIndex + 1} is no longer available. Refresh the diff and try again.`));
  }

  const args = action === "stage"
    ? ["apply", "--cached", "--unidiff-zero", "-"]
    : action === "unstage"
      ? ["apply", "--cached", "-R", "--unidiff-zero", "-"]
      : ["apply", "-R", "--unidiff-zero", "-"];

  try {
    await gitWrite(worktree, args, signal, { stdin: target.patch });
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, `${action[0]!.toUpperCase()}${action.slice(1)} hunk`);
  }
}

export async function commitDirectoryChanges(root: string, message: string, signal: AbortSignal): Promise<{ hash: string; subject: string }> {
  signal.throwIfAborted();
  const trimmed = message.trim();
  if (!trimmed) throw new FilesystemError(rejected("empty_message", "Enter a commit message."));
  const { root: scopedRoot } = await resolveGitRoot(root, signal);
  try {
    await gitWrite(scopedRoot, ["commit", "-F", "-"], signal, { stdin: `${trimmed}\n` });
    const hash = (await git(scopedRoot, ["rev-parse", "--short", "HEAD"], signal)).trim();
    const subject = trimmed.split(/\r?\n/u, 1)[0] ?? trimmed;
    return { hash, subject };
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Commit changes");
  }
}
