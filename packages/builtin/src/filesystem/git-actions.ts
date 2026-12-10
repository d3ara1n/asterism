import { lstat, readdir, rm, rmdir } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { FilesystemError, failed, rejected } from "./errors.ts";
import { git, GitExit, gitWrite, insideWorkTree } from "./git.ts";
import { readDirectoryDiff, splitPatchHunks } from "./git-diff.ts";
import { discoverGitWorktree } from "./git-repository.ts";
import { directoryEntryTarget, insideDirectory } from "./paths.ts";

const UNMERGED_STATUS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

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

async function expandStagedRenameTargets(
  scopedRoot: string,
  worktree: string,
  targets: readonly string[],
  signal: AbortSignal,
): Promise<string[]> {
  const raw = await git(scopedRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=no"], signal);
  const records = raw.split("\0");
  const expanded = [...targets];
  const seen = new Set(expanded);
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    if (record.length < 4) continue;
    const xy = record.slice(0, 2);
    const repoPath = record.slice(3);
    if (xy[0] !== "R" && xy[0] !== "C") continue;
    const oldRepoPath = records[++i];
    if (xy[0] !== "R" || !oldRepoPath) continue;
    const newAbs = resolve(worktree, repoPath);
    if (!insideDirectory(scopedRoot, newAbs)) continue;
    const newRel = relative(scopedRoot, newAbs).split(sep).join("/");
    const matched = targets.some(target => target === "." || newRel === target || newRel.startsWith(`${target}/`));
    if (!matched) continue;
    const oldAbs = resolve(worktree, oldRepoPath);
    if (!insideDirectory(scopedRoot, oldAbs)) continue;
    const oldRel = relative(scopedRoot, oldAbs).split(sep).join("/");
    if (oldRel && !seen.has(oldRel)) {
      seen.add(oldRel);
      expanded.push(oldRel);
    }
  }
  return expanded;
}

async function hasNestedGitRepository(dirPath: string, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted();
  const entries = await readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    signal.throwIfAborted();
    if (entry.name === ".git") return true;
    if (entry.isDirectory() && await hasNestedGitRepository(join(dirPath, entry.name), signal)) return true;
  }
  return false;
}

async function removeEmptyParents(filePath: string, stopRoot: string, signal: AbortSignal): Promise<void> {
  let current = dirname(filePath);
  while (current !== stopRoot && insideDirectory(stopRoot, current) && current !== dirname(current)) {
    signal.throwIfAborted();
    try {
      await rmdir(current);
    } catch {
      break;
    }
    current = dirname(current);
  }
}

export async function unstageDirectoryChanges(root: string, paths: readonly string[] | undefined, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const { root: scopedRoot, worktree } = await resolveGitRoot(root, signal);
  const { targets } = await resolveScopedGitPaths(scopedRoot, paths);
  try {
    const expandedTargets = paths && paths.length > 0
      ? await expandStagedRenameTargets(scopedRoot, worktree, targets, signal)
      : targets;
    if (await hasHeadCommit(scopedRoot, signal)) {
      await gitWrite(scopedRoot, ["--literal-pathspecs", "reset", "-q", "HEAD", "--", ...expandedTargets], signal);
    } else {
      await gitWrite(scopedRoot, ["--literal-pathspecs", "rm", "-r", "--cached", "-q", "--ignore-unmatch", "--", ...expandedTargets], signal);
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
    const unmerged: string[] = [];
    for (let i = 0; i < records.length; i++) {
      const record = records[i]!;
      const xy = record.slice(0, 2);
      const repoPath = record.slice(3);
      if (xy[0] === "R" || xy[0] === "C") i++; // Skip rename/copy source record.
      if (!repoPath) continue;
      if (UNMERGED_STATUS.has(xy)) unmerged.push(repoPath);
      else if (xy === "??") untracked.push(repoPath);
      else if (xy[1] !== " ") tracked.push(repoPath);
    }

    if (unmerged.length > 0) {
      throw new FilesystemError(rejected("unmerged_entry", `Cannot discard unmerged conflict entry "${unmerged[0]}". Resolve the conflict first.`));
    }

    const untrackedTargets: string[] = [];
    for (const repoPath of untracked) {
      signal.throwIfAborted();
      const abs = resolve(worktree, repoPath);
      const relFromScoped = relative(scopedRoot, abs);
      // Verify the deletion target remains inside the directory resource before removing.
      await directoryEntryTarget(scopedRoot, relFromScoped);
      const info = await lstat(abs).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (info?.isDirectory() && await hasNestedGitRepository(abs, signal)) {
        throw new FilesystemError(rejected("nested_repository", `Cannot discard "${repoPath}" because it contains a nested Git repository.`));
      }
      untrackedTargets.push(abs);
    }

    if (tracked.length > 0) {
      await gitWrite(worktree, ["--literal-pathspecs", "checkout", "--", ...tracked], signal);
    }
    for (const abs of untrackedTargets) {
      signal.throwIfAborted();
      await rm(abs, { recursive: true, force: true });
      await removeEmptyParents(abs, scopedRoot, signal);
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
  const targetPath = resolve(selected.root, path);
  const file = relative(selected.root, targetPath).split(sep).join("/");
  if (!file || path.endsWith("/")) {
    throw new FilesystemError(failed("not_file", "Hunk actions require a file; directories are not supported."));
  }
  const info = await lstat(selected.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (info?.isDirectory()) {
    throw new FilesystemError(failed("not_file", "Hunk actions require a file; directories are not supported."));
  }

  if (scope === "unstaged") {
    const status = await git(scopedRoot, ["--literal-pathspecs", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", file], signal);
    if (status.startsWith("?? ")) {
      if (action === "stage") { await stageDirectoryChanges(scopedRoot, [file], signal); return; }
      if (action === "discard") { await discardDirectoryChanges(scopedRoot, [file], signal); return; }
    }
  }

  const diff = await readDirectoryDiff(selected.root, file, signal, scope);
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

export async function readLastCommitMessage(root: string, signal: AbortSignal): Promise<string | null> {
  signal.throwIfAborted();
  const { root: scopedRoot } = await resolveGitRoot(root, signal);
  if (!await hasHeadCommit(scopedRoot, signal)) return null;
  try {
    const message = await git(scopedRoot, ["log", "-1", "--pretty=%B"], signal);
    return message.trim() || null;
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Read last commit message");
  }
}

export async function commitDirectoryChanges(
  root: string,
  message: string,
  signal: AbortSignal,
  options?: { amend?: boolean; stageAll?: boolean },
): Promise<{ hash: string; subject: string }> {
  signal.throwIfAborted();
  const trimmed = message.trim();
  if (!trimmed) throw new FilesystemError(rejected("empty_message", "Enter a commit message."));
  const { root: scopedRoot } = await resolveGitRoot(root, signal);
  if (options?.stageAll) {
    await stageDirectoryChanges(scopedRoot, undefined, signal);
  }
  const args = ["commit", ...(options?.amend ? ["--amend"] : []), "-F", "-"];
  try {
    await gitWrite(scopedRoot, args, signal, { stdin: `${trimmed}\n` });
    const hash = (await git(scopedRoot, ["rev-parse", "--short", "HEAD"], signal)).trim();
    const subject = trimmed.split(/\r?\n/u, 1)[0] ?? trimmed;
    return { hash, subject };
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Commit changes");
  }
}
