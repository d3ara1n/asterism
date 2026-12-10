import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { git } from "./git.ts";
import { readGitBase } from "./git-base.ts";
import {
  checkoutDirectoryBranch, createLinkedWorktree, defaultWorktreeLocation, normalizeExistingPath, parseBranchList,
  parseUpstreamTrack, parseWorktreeList, pruneLinkedWorktrees, readDirectoryGitDetails, removeLinkedWorktree,
  sanitizeWorktreeSlug,
} from "./git-worktree.ts";
import { rankDirectorySearchPaths } from "./search-output.ts";
import { searchDirectoryPaths } from "./reference-search.ts";

const temps: string[] = [];
const signal = new AbortController().signal;

afterEach(async () => {
  await Promise.all(temps.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

async function createRepo() {
  const container = await realpath(await mkdtemp(join(tmpdir(), "asterism-wt-")));
  temps.push(container);
  const root = join(container, "repo");
  await mkdir(root);
  await git(root, ["init", "-qb", "main"], signal);
  await git(root, ["config", "user.name", "Asterism Test"], signal);
  await git(root, ["config", "user.email", "test@example.invalid"], signal);
  await git(root, ["config", "commit.gpgsign", "false"], signal);
  await writeFile(join(root, "README.md"), "# demo\n");
  await git(root, ["add", "README.md"], signal);
  await git(root, ["commit", "-q", "-m", "initial"], signal);
  return { container, root };
}

describe("Git worktree and branch parsing", () => {
  it("parses NUL-delimited porcelain worktree records including detached, bare, locked, prunable, and paths with newlines", () => {
    const raw = [
      "worktree /tmp/repo",
      "HEAD 1234567890abcdef1234567890abcdef12345678",
      "branch refs/heads/main",
      "",
      "worktree /tmp/repo-wt/feature\nline2",
      "HEAD fedcba0987654321fedcba0987654321fedcba09",
      "detached",
      "locked reason text",
      "prunable gitdir file points to non-existent location",
      "",
      "",
    ].join("\0");
    expect(parseWorktreeList(raw)).toEqual([
      {
        path: "/tmp/repo",
        head: "1234567",
        branch: "main",
        detached: false,
        bare: false,
        locked: false,
        prunable: false,
      },
      {
        path: "/tmp/repo-wt/feature\nline2",
        head: "fedcba0",
        branch: null,
        detached: true,
        bare: false,
        locked: true,
        prunable: true,
      },
    ]);
  });

  it("parses local branches and upstream ahead/behind counts", () => {
    expect(parseUpstreamTrack("[ahead 3, behind 2]")).toEqual({ ahead: 3, behind: 2 });
    expect(parseUpstreamTrack("[gone]")).toEqual({ ahead: 0, behind: 0 });
    const raw = [
      "*\u0000main\u0000abcdef1234\u0000origin/main\u0000[ahead 1]",
      " \u0000feat/ui\u00001234567890\u0000\u0000",
    ].join("\n");
    expect(parseBranchList(raw)).toEqual([
      { name: "main", current: true, head: "abcdef1", upstream: "origin/main", ahead: 1, behind: 0 },
      { name: "feat/ui", current: false, head: "1234567", upstream: null, ahead: 0, behind: 0 },
    ]);
  });

  it("places default linked worktrees outside the source repository root", () => {
    expect(sanitizeWorktreeSlug("wt/feat/My Branch!")).toBe("feat-My-Branch");
    const target = defaultWorktreeLocation("/work/my-app", "feat/login");
    expect(dirname(dirname(target))).toBe("/work");
    expect(target).toBe(join("/work", "my-app-wt", "feat-login"));
  });
});

describe("Git worktree and branch operations", () => {
  it("lists, creates, switches branches, and creates/removes/prunes worktrees", async () => {
    const { container, root } = await createRepo();

    await checkoutDirectoryBranch(root, { branch: "feat/one", create: true }, signal);
    await checkoutDirectoryBranch(root, { branch: "main" }, signal);

    const created = await createLinkedWorktree(root, { branch: "wt/ui-polish" }, signal);
    expect(existsSync(created.path)).toBe(true);
    expect(created.branch).toBe("wt/ui-polish");
    expect(created.path.startsWith(join(container, "repo-wt"))).toBe(true);

    const details = await readDirectoryGitDetails(root, signal);
    expect(details).not.toBeNull();
    expect(details?.branches.map(b => b.name)).toEqual(expect.arrayContaining(["main", "feat/one", "wt/ui-polish"]));
    expect(details?.worktrees).toHaveLength(2);
    expect(details?.worktrees.find(w => w.isMain)?.isCurrent).toBe(true);
    expect(details?.worktrees.find(w => w.path === created.path)?.branch).toBe("wt/ui-polish");

    // Refuse removing the primary worktree or removing the current worktree from itself.
    await expect(removeLinkedWorktree(root, { path: root }, signal)).rejects.toThrow(/primary repository worktree/i);
    await expect(removeLinkedWorktree(created.path, { path: created.path }, signal)).rejects.toThrow(/currently open worktree/i);

    const removed = await removeLinkedWorktree(root, { path: created.path, deleteBranch: true }, signal);
    expect(removed.branchDeleted).toBe(true);
    expect(existsSync(created.path)).toBe(false);

    // Create a second worktree, delete its directory externally, and verify prune clears stale metadata.
    const stale = await createLinkedWorktree(root, { branch: "wt/stale" }, signal);
    await rm(stale.path, { recursive: true, force: true });
    const beforePrune = await readDirectoryGitDetails(root, signal);
    expect(beforePrune?.worktrees.find(w => w.path === stale.path)?.prunable).toBe(true);
    await pruneLinkedWorktrees(root, signal);
    const afterPrune = await readDirectoryGitDetails(root, signal);
    expect(afterPrune?.worktrees).toHaveLength(1);
  });

  it("rejects option-like branch/ref values and invalid created branch names", async () => {
    const { root } = await createRepo();

    await expect(checkoutDirectoryBranch(root, { branch: "--orphan" }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
      reason: "invalid_branch",
    });
    await expect(checkoutDirectoryBranch(root, { branch: "feat/ok", create: true, startPoint: "--track" }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
      reason: "invalid_ref",
    });
    await expect(checkoutDirectoryBranch(root, { branch: "bad..name", create: true }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
      reason: "invalid_branch",
    });
    await expect(createLinkedWorktree(root, { branch: "-b" }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
      reason: "invalid_branch",
    });
    await expect(createLinkedWorktree(root, { branch: "wt/ok", baseRef: "--force" }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
      reason: "invalid_ref",
    });
  });

  it("validates dirty and locked worktrees before running beforeRemove", async () => {
    const { root } = await createRepo();
    const wt = await createLinkedWorktree(root, { branch: "wt/guarded" }, signal);
    const beforeRemove = vi.fn();

    // Dirty worktree must be rejected before beforeRemove unmounts anything.
    await writeFile(join(wt.path, "dirty.txt"), "untracked\n");
    await expect(removeLinkedWorktree(root, { path: wt.path, beforeRemove }, signal)).rejects.toMatchObject({
      code: "rejected",
      reason: "worktree_dirty",
    });
    expect(beforeRemove).not.toHaveBeenCalled();

    // Clean but locked worktree must also be rejected before beforeRemove.
    await rm(join(wt.path, "dirty.txt"));
    await git(root, ["worktree", "lock", wt.path], signal);
    await expect(removeLinkedWorktree(root, { path: wt.path, beforeRemove }, signal)).rejects.toMatchObject({
      code: "rejected",
      reason: "worktree_locked",
    });
    expect(beforeRemove).not.toHaveBeenCalled();

    // Unlock and remove cleanly; beforeRemove runs once.
    await git(root, ["worktree", "unlock", wt.path], signal);
    await removeLinkedWorktree(root, { path: wt.path, beforeRemove }, signal);
    expect(beforeRemove).toHaveBeenCalledTimes(1);
    expect(existsSync(wt.path)).toBe(false);
  });

  it("normalizes missing leaf paths through their nearest existing symlinked ancestor and reads git base for deleted directories", async () => {
    const { container, root } = await createRepo();
    const alias = join(container, "alias-root");
    await symlink(root, alias);
    expect(await normalizeExistingPath(join(alias, "deleted-dir", "leaf"))).toBe(join(root, "deleted-dir", "leaf"));

    await mkdir(join(root, "removed-dir"), { recursive: true });
    await writeFile(join(root, "removed-dir/gone.txt"), "baseline\n");
    await git(root, ["add", "removed-dir/gone.txt"], signal);
    await git(root, ["commit", "-q", "-m", "add removed-dir"], signal);
    await rm(join(root, "removed-dir"), { recursive: true, force: true });

    expect(await readGitBase(join(root, "removed-dir/gone.txt"), signal, "head", root)).toBe("baseline\n");
  });
});

describe("Bounded directory path search", () => {
  it("ranks exact and basename matches ahead of deeper path-only matches", () => {
    const ranked = rankDirectorySearchPaths([
      "src/file-tree/helpers/index.ts",
      "packages/ui/FileTree.tsx",
      "FileTree.tsx",
      "src/FileTreeMenu.tsx",
    ], "filetree.tsx");
    expect(ranked[0]).toBe("FileTree.tsx");
    expect(ranked[1]).toBe("packages/ui/FileTree.tsx");
  });

  it("searches lazily with ripgrep using multi-token queries, respecting .gitignore and early-stop limits", async () => {
    const { root } = await createRepo();
    await writeFile(join(root, ".gitignore"), "ignored_dir/\n");
    await mkdir(join(root, "ignored_dir"));
    await writeFile(join(root, "ignored_dir/secret-tree.ts"), "ignored\n");
    await mkdir(join(root, "src/components"), { recursive: true });
    await writeFile(join(root, "src/components/FileTree.tsx"), "export {};\n");
    await writeFile(join(root, "src/components/TreeStore.ts"), "export {};\n");
    await writeFile(join(root, "src/components/OtherTree.ts"), "export {};\n");

    const multi = await searchDirectoryPaths(root, "components tree", signal, 50);
    expect(multi.limited).toBe(false);
    expect(multi.paths).toEqual(expect.arrayContaining([
      "src/components/FileTree.tsx",
      "src/components/TreeStore.ts",
      "src/components/OtherTree.ts",
    ]));
    expect(multi.paths).not.toContain("ignored_dir/secret-tree.ts");

    const capped = await searchDirectoryPaths(root, "tree", signal, 2);
    expect(capped.paths).toHaveLength(2);
    expect(capped.limited).toBe(true);

    // Includes hidden dotfiles while continuing to exclude .git metadata.
    await writeFile(join(root, ".env.tree"), "SECRET=1\n");
    const hidden = await searchDirectoryPaths(root, "env.tree", signal, 20);
    expect(hidden.paths).toContain(".env.tree");
    const gitMeta = await searchDirectoryPaths(root, "config", signal, 50);
    expect(gitMeta.paths.some(path => path.startsWith(".git/"))).toBe(false);
  });
});
