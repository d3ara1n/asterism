import { randomBytes } from "node:crypto";
import { lstat, mkdir, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { withValues } from "@asterism-app/sdk/contracts";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { filesystemMessages } from "../messages/filesystem.ts";
import { FilesystemError, failed } from "./errors.ts";
import { git, GitExit, gitWrite } from "./git.ts";
import { discoverGitWorktree, readGitIdentity } from "./git-repository.ts";
import { resolveLocalPath } from "./local-path.ts";
import { directoryEntryTarget } from "./paths.ts";

export type GitWorktreeEntry = {
  readonly path: string;
  readonly head: string | null;
  readonly branch: string | null;
  readonly detached: boolean;
  readonly bare: boolean;
  readonly locked: boolean;
  readonly prunable: boolean;
  readonly isMain: boolean;
  readonly isCurrent: boolean;
};

export type GitBranchEntry = {
  readonly name: string;
  readonly current: boolean;
  readonly head: string;
  readonly upstream: string | null;
  readonly ahead: number;
  readonly behind: number;
};

export type DirectoryGitDetails = {
  readonly repoRoot: string;
  readonly currentWorktree: string;
  readonly currentBranch: string | null;
  readonly head: string | null;
  readonly linkedWorktree: boolean;
  readonly ahead: number;
  readonly behind: number;
  readonly upstream: string | null;
  readonly worktrees: readonly GitWorktreeEntry[];
  readonly branches: readonly GitBranchEntry[];
};

function wrapGitError(error: unknown, operation: string, branch?: string | null): never {
  if (error instanceof PluginApiError || error instanceof FilesystemError) throw error;
  if (error instanceof GitExit) {
    const detail = error.message;
    if (/contains modified or untracked files/iu.test(detail)) {
      throw new PluginApiError("rejected", `${operation}: ${detail}`, "worktree_dirty", filesystemMessages.gitWorktreeRemoveDirty);
    }
    if (/is already (?:used by worktree|checked out at)/iu.test(detail) && branch) {
      throw new PluginApiError("conflict", `${operation}: ${detail}`, "branch_in_use",
        withValues(filesystemMessages.gitWorktreeBranchInUse, { branch }));
    }
    if (/would be overwritten by checkout|Please commit your changes or stash them/iu.test(detail)) {
      throw new PluginApiError("rejected", `${operation}: ${detail}`, "checkout_dirty", filesystemMessages.gitBranchCheckoutDirty);
    }
    throw new FilesystemError(failed("git_failed", `${operation}: ${detail}`));
  }
  throw error;
}

async function normalizeExistingPath(target: string): Promise<string> {
  return realpath(target).catch(() => resolve(target));
}

/** Parse `git worktree list --porcelain` blocks into structured worktree entries. */
export function parseWorktreeList(output: string): Omit<GitWorktreeEntry, "isMain" | "isCurrent">[] {
  const entries: Omit<GitWorktreeEntry, "isMain" | "isCurrent">[] = [];
  const blocks = output.split(/\r?\n\r?\n/u);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/u).filter(Boolean);
    if (!lines.length) continue;
    let path: string | null = null;
    let head: string | null = null;
    let branch: string | null = null;
    let detached = false;
    let bare = false;
    let locked = false;
    let prunable = false;
    for (const line of lines) {
      if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
      else if (line.startsWith("HEAD ")) {
        const oid = line.slice("HEAD ".length).trim();
        head = oid && !/^0+$/u.test(oid) ? oid.slice(0, 7) : null;
      } else if (line.startsWith("branch ")) {
        const ref = line.slice("branch ".length).trim();
        branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
      } else if (line === "detached") detached = true;
      else if (line === "bare") bare = true;
      else if (line === "locked" || line.startsWith("locked ")) locked = true;
      else if (line === "prunable" || line.startsWith("prunable ")) prunable = true;
    }
    if (path) entries.push({ path, head, branch, detached, bare, locked, prunable });
  }
  return entries;
}

/** Parse `%(upstream:track)` such as `[ahead 2, behind 1]` or `[gone]`. */
export function parseUpstreamTrack(track: string): { ahead: number; behind: number } {
  const aheadMatch = /ahead\s+(\d+)/u.exec(track);
  const behindMatch = /behind\s+(\d+)/u.exec(track);
  return {
    ahead: aheadMatch ? Number(aheadMatch[1]) : 0,
    behind: behindMatch ? Number(behindMatch[1]) : 0,
  };
}

/** Parse NUL-delimited `git for-each-ref` lines for local branches. */
export function parseBranchList(output: string): GitBranchEntry[] {
  const branches: GitBranchEntry[] = [];
  for (const line of output.split(/\r?\n/u)) {
    if (!line) continue;
    const [headMark = "", name = "", head = "", upstream = "", track = ""] = line.split("\0");
    if (!name) continue;
    const { ahead, behind } = parseUpstreamTrack(track);
    branches.push({
      name,
      current: headMark === "*",
      head: head.slice(0, 7),
      upstream: upstream || null,
      ahead,
      behind,
    });
  }
  return branches;
}

/** Turn a branch or task label into a filesystem-safe single path segment. */
export function sanitizeWorktreeSlug(name: string): string {
  const slug = name
    .trim()
    .replace(/^wt\//u, "")
    .replace(/[^A-Za-z0-9._-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 64);
  return slug || `wt-${randomBytes(3).toString("hex")}`;
}

/** Place linked worktrees outside the source repository root so watchers and ripgrep stay clean. */
export function defaultWorktreeLocation(repoRoot: string, name: string): string {
  const repoName = basename(repoRoot) || "repo";
  return join(dirname(repoRoot), `${repoName}-wt`, sanitizeWorktreeSlug(name));
}

export async function readDirectoryGitDetails(root: string, signal: AbortSignal): Promise<DirectoryGitDetails | null> {
  signal.throwIfAborted();
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo) return null;
  try {
    const [rawWorktrees, rawBranches, identity] = await Promise.all([
      git(repo.worktree, ["worktree", "list", "--porcelain"], signal),
      git(repo.worktree, [
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(HEAD)%00%(refname:short)%00%(objectname:short)%00%(upstream:short)%00%(upstream:track)",
        "refs/heads",
      ], signal),
      readGitIdentity(base.root, signal),
    ]);
    signal.throwIfAborted();
    const parsedWorktrees = parseWorktreeList(rawWorktrees);
    const normalizedPaths = await Promise.all(parsedWorktrees.map(entry => normalizeExistingPath(entry.path)));
    const currentNormalized = await normalizeExistingPath(repo.worktree);
    const worktrees: GitWorktreeEntry[] = parsedWorktrees.map((entry, index) => {
      const normalized = normalizedPaths[index]!;
      return {
        ...entry,
        path: normalized,
        isMain: index === 0,
        isCurrent: normalized === currentNormalized,
      };
    });
    const mainWorktree = worktrees[0]?.path ?? repo.worktree;
    const branches = parseBranchList(rawBranches);
    const currentBranchEntry = branches.find(branch => branch.current) ?? null;
    return {
      repoRoot: mainWorktree,
      currentWorktree: currentNormalized,
      currentBranch: identity?.branch ?? currentBranchEntry?.name ?? null,
      head: identity?.head ?? currentBranchEntry?.head ?? null,
      linkedWorktree: repo.gitDir !== repo.commonDir,
      ahead: currentBranchEntry?.ahead ?? 0,
      behind: currentBranchEntry?.behind ?? 0,
      upstream: currentBranchEntry?.upstream ?? null,
      worktrees,
      branches,
    };
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Read Git details");
  }
}

export async function checkoutDirectoryBranch(
  root: string,
  options: { branch: string; create?: boolean; startPoint?: string },
  signal: AbortSignal,
): Promise<{ branch: string }> {
  signal.throwIfAborted();
  const branch = options.branch.trim();
  if (!branch) throw new PluginApiError("invalid_argument", "Enter a branch name.", "invalid_branch", filesystemMessages.gitBranchEmpty);
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo) throw new PluginApiError("rejected", "This directory is not inside a Git repository.", "not_repository", filesystemMessages.notRepository);
  const args = options.create
    ? ["checkout", "-b", branch, ...(options.startPoint?.trim() ? [options.startPoint.trim()] : [])]
    : ["checkout", branch];
  try {
    await gitWrite(repo.worktree, args, signal);
    return { branch };
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, options.create ? "Create branch" : "Switch branch", branch);
  }
}

async function localBranchExists(cwd: string, branch: string, signal: AbortSignal): Promise<boolean> {
  try {
    await git(cwd, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], signal);
    return true;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof GitExit && error.exitCode === 1) return false;
    throw error;
  }
}

async function pickAvailableWorktreePath(repoRoot: string, baseSlug: string): Promise<string> {
  const first = defaultWorktreeLocation(repoRoot, baseSlug);
  const exists = await lstat(first).then(() => true, () => false);
  if (!exists) return first;
  for (let i = 2; i <= 20; i++) {
    const candidate = defaultWorktreeLocation(repoRoot, `${baseSlug}-${i}`);
    if (!await lstat(candidate).then(() => true, () => false)) return candidate;
  }
  return defaultWorktreeLocation(repoRoot, `${baseSlug}-${randomBytes(3).toString("hex")}`);
}

export async function createLinkedWorktree(
  root: string,
  options: { branch?: string; path?: string; baseRef?: string; detach?: boolean },
  signal: AbortSignal,
): Promise<{ path: string; branch: string | null; title: string }> {
  signal.throwIfAborted();
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo) throw new PluginApiError("rejected", "This directory is not inside a Git repository.", "not_repository", filesystemMessages.notRepository);

  // Resolve the main worktree root so sibling paths stay grouped under `<main-repo>-wt/`.
  const rawWorktrees = await git(repo.worktree, ["worktree", "list", "--porcelain"], signal).catch(() => "");
  const firstWorktree = parseWorktreeList(rawWorktrees)[0]?.path;
  const mainRoot = firstWorktree ? await normalizeExistingPath(firstWorktree) : repo.worktree;

  const requestedBranch = options.branch?.trim() || undefined;
  const detach = options.detach === true;
  const autoSlug = requestedBranch ? sanitizeWorktreeSlug(requestedBranch) : `wt-${randomBytes(3).toString("hex")}`;
  const branchName = detach ? null : (requestedBranch ?? `wt/${autoSlug}`);

  let targetPath: string;
  if (options.path?.trim()) {
    targetPath = resolveLocalPath(options.path.trim());
    if (await lstat(targetPath).then(() => true, () => false)) {
      throw new PluginApiError("conflict", `Worktree path already exists: ${targetPath}`, "path_exists", filesystemMessages.gitWorktreePathExists);
    }
  } else {
    targetPath = await pickAvailableWorktreePath(mainRoot, autoSlug);
  }

  try {
    await mkdir(dirname(targetPath), { recursive: true });
    const args = ["worktree", "add"];
    if (detach) {
      args.push("--detach", targetPath);
      if (options.baseRef?.trim()) args.push(options.baseRef.trim());
    } else if (branchName) {
      const exists = await localBranchExists(repo.worktree, branchName, signal);
      if (exists) {
        args.push(targetPath, branchName);
      } else {
        args.push("-b", branchName, targetPath);
        if (options.baseRef?.trim()) args.push(options.baseRef.trim());
      }
    }
    await gitWrite(repo.worktree, args, signal);
    const resolvedPath = await normalizeExistingPath(targetPath);
    const label = branchName ? basename(branchName) : basename(resolvedPath);
    return {
      path: resolvedPath,
      branch: branchName,
      title: `${basename(mainRoot)} (${label})`,
    };
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Create worktree", branchName);
  }
}

export async function removeLinkedWorktree(
  root: string,
  options: { path: string; force?: boolean; deleteBranch?: boolean },
  signal: AbortSignal,
): Promise<{ path: string; branchDeleted: boolean; branchError?: string }> {
  signal.throwIfAborted();
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo) throw new PluginApiError("rejected", "This directory is not inside a Git repository.", "not_repository", filesystemMessages.notRepository);

  const details = await readDirectoryGitDetails(base.root, signal);
  if (!details) throw new PluginApiError("rejected", "This directory is not inside a Git repository.", "not_repository", filesystemMessages.notRepository);
  const targetNormalized = await normalizeExistingPath(options.path);
  const entry = details.worktrees.find(item => item.path === targetNormalized);
  if (!entry) throw new PluginApiError("not_found", "The selected worktree was not found in this repository.", "worktree_not_found", filesystemMessages.gitWorktreeNotFound);
  if (entry.isMain) throw new PluginApiError("rejected", "The primary repository worktree cannot be removed.", "cannot_remove_main", filesystemMessages.gitWorktreeCannotRemoveMain);
  if (entry.isCurrent) throw new PluginApiError("rejected", "Cannot remove the currently open worktree from itself.", "cannot_remove_current", filesystemMessages.gitWorktreeCannotRemoveCurrent);

  try {
    await gitWrite(repo.worktree, ["worktree", "remove", ...(options.force ? ["--force"] : []), entry.path], signal);
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Remove worktree", entry.branch);
  }

  let branchDeleted = false;
  let branchError: string | undefined;
  if (options.deleteBranch && entry.branch) {
    try {
      await gitWrite(repo.worktree, ["branch", options.force ? "-D" : "-d", entry.branch], signal);
      branchDeleted = true;
    } catch (error) {
      signal.throwIfAborted();
      branchError = error instanceof Error ? error.message : String(error);
    }
  }
  return { path: entry.path, branchDeleted, ...(branchError ? { branchError } : {}) };
}

export async function pruneLinkedWorktrees(root: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const base = await directoryEntryTarget(root, ".");
  const repo = await discoverGitWorktree(base.root, signal);
  if (!repo) throw new PluginApiError("rejected", "This directory is not inside a Git repository.", "not_repository", filesystemMessages.notRepository);
  try {
    await gitWrite(repo.worktree, ["worktree", "prune"], signal);
  } catch (error) {
    signal.throwIfAborted();
    wrapGitError(error, "Prune worktrees");
  }
}
