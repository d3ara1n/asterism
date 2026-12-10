import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git } from "./git.ts";
import { readDirectoryDiff, splitPatchHunks } from "./git-diff.ts";
import { applyDirectoryHunk, commitDirectoryChanges, discardDirectoryChanges, readLastCommitMessage, stageDirectoryChanges, unstageDirectoryChanges } from "./git-actions.ts";
import { readGitBase } from "./git-base.ts";
import { discoverGitWorktree } from "./git-repository.ts";
import { readDirectoryStatus } from "./git-status.ts";

const temps: string[] = [];
const signal = new AbortController().signal;

afterEach(async () => {
  await Promise.all(temps.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

async function createRepo() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "asterism-git-actions-")));
  temps.push(root);
  await git(root, ["init", "-qb", "main"], signal);
  await git(root, ["config", "user.name", "Asterism Test"], signal);
  await git(root, ["config", "user.email", "test@example.invalid"], signal);
  await git(root, ["config", "commit.gpgsign", "false"], signal);
  return root;
}

describe("splitPatchHunks", () => {
  it("splits a multi-hunk patch into standalone patches that retain the shared file header", () => {
    const patch = [
      "diff --git a/app/a.txt b/app/a.txt",
      "index 1111111..2222222 100644",
      "--- a/app/a.txt",
      "+++ b/app/a.txt",
      "@@ -1,2 +1,2 @@",
      "-alpha",
      "+ALPHA",
      " keep",
      "@@ -10,2 +10,2 @@",
      " tail",
      "-omega",
      "+OMEGA",
      "",
    ].join("\n");
    const split = splitPatchHunks(patch);
    expect(split.hunks).toHaveLength(2);
    expect(split.hunks[0]?.headerLine).toBe("@@ -1,2 +1,2 @@");
    expect(split.hunks[0]?.patch).toContain("diff --git a/app/a.txt b/app/a.txt");
    expect(split.hunks[0]?.patch).toContain("+ALPHA");
    expect(split.hunks[0]?.patch).not.toContain("+OMEGA");
    expect(split.hunks[1]?.headerLine).toBe("@@ -10,2 +10,2 @@");
    expect(split.hunks[1]?.patch).toContain("+OMEGA");
    expect(split.hunks[1]?.patch).not.toContain("+ALPHA");
  });

  it("preserves CRLF diff lines, handles no-newline markers, and returns empty hunks for empty or header-only patches", () => {
    expect(splitPatchHunks("")).toEqual({ header: "", hunks: [] });
    expect(splitPatchHunks("diff --git a/empty.txt b/empty.txt\nnew file mode 100644\n").hunks).toEqual([]);
    expect(splitPatchHunks("@@ -1 +1 @@\n-a\n+b\n").hunks).toEqual([]);

    const crlfPatch = [
      "diff --git a/win.txt b/win.txt",
      "index 1111111..2222222 100644",
      "--- a/win.txt",
      "+++ b/win.txt",
      "@@ -1,2 +1,2 @@ context\r",
      "-alpha\r",
      "+ALPHA\r",
      " tail\r",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    const split = splitPatchHunks(crlfPatch);
    expect(split.hunks).toHaveLength(1);
    expect(split.hunks[0]?.headerLine).toBe("@@ -1,2 +1,2 @@ context");
    expect(split.hunks[0]?.patch).toContain("-alpha\r\n+ALPHA\r\n tail\r\n\\ No newline at end of file\n");
  });
});

describe("Directory Git actions", () => {
  it("stages, unstages (including before initial commit), discards tracked/untracked files, and commits", async () => {
    const root = await createRepo();
    const scoped = join(root, "pkg");
    await mkdir(scoped);
    await writeFile(join(scoped, "a.txt"), "hello\n");

    // Stage and unstage before HEAD exists (unborn branch) at repo root.
    await writeFile(join(root, "init.txt"), "seed\n");
    const rootRepo = (await discoverGitWorktree(root, signal))!;
    await stageDirectoryChanges(root, ["init.txt"], signal);
    expect((await readDirectoryStatus(root, rootRepo, signal)).files).toContainEqual(
      { path: "init.txt", status: "added", staged: "added", unstaged: null },
    );

    await unstageDirectoryChanges(root, ["init.txt"], signal);
    expect((await readDirectoryStatus(root, rootRepo, signal)).files).toContainEqual(
      { path: "init.txt", status: "untracked", staged: null, unstaged: "untracked" },
    );
    expect(await readFile(join(root, "init.txt"), "utf8")).toBe("seed\n");

    // Stage and commit inside scoped directory.
    const repo = (await discoverGitWorktree(scoped, signal))!;
    await stageDirectoryChanges(scoped, undefined, signal);
    const firstCommit = await commitDirectoryChanges(scoped, "Initial commit\n\nBody line", signal);
    expect(firstCommit.hash.length).toBeGreaterThanOrEqual(7);
    expect(firstCommit.subject).toBe("Initial commit");
    expect((await readDirectoryStatus(scoped, repo, signal)).files).toEqual([]);

    // Modify tracked file and create untracked file, then discard both.
    await writeFile(join(scoped, "a.txt"), "modified\n");
    await writeFile(join(scoped, "temp.txt"), "untracked\n");
    await discardDirectoryChanges(scoped, ["a.txt", "temp.txt"], signal);
    expect(await readFile(join(scoped, "a.txt"), "utf8")).toBe("hello\n");
    expect((await readDirectoryStatus(scoped, repo, signal)).files).toEqual([]);
  });

  it("stages, unstages, and discards individual hunks inside a scoped subdirectory", async () => {
    const root = await createRepo();
    const scoped = join(root, "sub");
    await mkdir(scoped);
    const lines = Array.from({ length: 20 }, (_, i) => `line-${i + 1}`);
    await writeFile(join(scoped, "multi.txt"), `${lines.join("\n")}\n`);
    await stageDirectoryChanges(scoped, ["multi.txt"], signal);
    await commitDirectoryChanges(scoped, "Seed multi-hunk file", signal);

    const edited = [...lines];
    edited[0] = "LINE-1-CHANGED";
    edited[19] = "LINE-20-CHANGED";
    await writeFile(join(scoped, "multi.txt"), `${edited.join("\n")}\n`);

    const unstagedBefore = await readDirectoryDiff(scoped, "multi.txt", signal, "unstaged");
    expect(unstagedBefore.kind).toBe("patch");
    expect(splitPatchHunks(unstagedBefore.kind === "patch" ? unstagedBefore.patch : "").hunks).toHaveLength(2);

    // Stage only hunk #0; hunk #1 stays unstaged.
    await applyDirectoryHunk(scoped, "multi.txt", "unstaged", "stage", 0, signal);
    const stagedAfter = await readDirectoryDiff(scoped, "multi.txt", signal, "staged");
    const unstagedAfter = await readDirectoryDiff(scoped, "multi.txt", signal, "unstaged");
    expect(stagedAfter.kind === "patch" ? stagedAfter.patch : "").toContain("+LINE-1-CHANGED");
    expect(stagedAfter.kind === "patch" ? stagedAfter.patch : "").not.toContain("+LINE-20-CHANGED");
    expect(unstagedAfter.kind === "patch" ? unstagedAfter.patch : "").toContain("+LINE-20-CHANGED");
    expect(unstagedAfter.kind === "patch" ? unstagedAfter.patch : "").not.toContain("+LINE-1-CHANGED");

    // Discard remaining unstaged hunk #0 (which is now LINE-20-CHANGED).
    await applyDirectoryHunk(scoped, "multi.txt", "unstaged", "discard", 0, signal);
    const diskText = await readFile(join(scoped, "multi.txt"), "utf8");
    expect(diskText).toContain("LINE-1-CHANGED");
    expect(diskText).toContain("line-20");
    expect(diskText).not.toContain("LINE-20-CHANGED");

    // Unstage the staged hunk #0.
    await applyDirectoryHunk(scoped, "multi.txt", "staged", "unstage", 0, signal);
    expect(await readDirectoryDiff(scoped, "multi.txt", signal, "staged")).toEqual({ kind: "empty" });
    const finalUnstaged = await readDirectoryDiff(scoped, "multi.txt", signal, "unstaged");
    expect(finalUnstaged.kind === "patch" ? finalUnstaged.patch : "").toContain("+LINE-1-CHANGED");
  });

  it("unstages modified files with HEAD and resets both old and new paths for staged renames", async () => {
    const root = await createRepo();
    const scoped = join(root, "pkg");
    await mkdir(scoped);
    await writeFile(join(scoped, "orig.txt"), "original content\nline 2\n");
    await stageDirectoryChanges(scoped, undefined, signal);
    await commitDirectoryChanges(scoped, "Seed files", signal);

    const repo = (await discoverGitWorktree(scoped, signal))!;
    // Stage and unstage a normal modification when HEAD exists.
    await writeFile(join(scoped, "orig.txt"), "edited content\nline 2\n");
    await stageDirectoryChanges(scoped, ["orig.txt"], signal);
    expect((await readDirectoryStatus(scoped, repo, signal)).files).toContainEqual(
      { path: "orig.txt", status: "modified", staged: "modified", unstaged: null },
    );
    await unstageDirectoryChanges(scoped, ["orig.txt"], signal);
    expect((await readDirectoryStatus(scoped, repo, signal)).files).toContainEqual(
      { path: "orig.txt", status: "modified", staged: null, unstaged: "modified" },
    );
    await discardDirectoryChanges(scoped, ["orig.txt"], signal);

    // Stage a rename, then unstage by passing only the new path: both old and new paths must be unstaged.
    await rename(join(scoped, "orig.txt"), join(scoped, "moved.txt"));
    await stageDirectoryChanges(scoped, undefined, signal);
    expect((await readDirectoryStatus(scoped, repo, signal)).files).toContainEqual(
      { path: "moved.txt", oldPath: "orig.txt", status: "renamed", staged: "renamed", unstaged: null },
    );
    await unstageDirectoryChanges(scoped, ["moved.txt"], signal);
    const afterUnstage = (await readDirectoryStatus(scoped, repo, signal)).files;
    expect(afterUnstage.every(file => file.staged === null)).toBe(true);
    expect(afterUnstage).toContainEqual({ path: "orig.txt", status: "deleted", staged: null, unstaged: "deleted" });
    expect(afterUnstage).toContainEqual({ path: "moved.txt", status: "untracked", staged: null, unstaged: "untracked" });
  });

  it("stages and discards CRLF file hunks without corrupting line endings, even with diff.noprefix=true", async () => {
    const root = await createRepo();
    await git(root, ["config", "core.autocrlf", "false"], signal);
    await git(root, ["config", "diff.noprefix", "true"], signal);
    await git(root, ["config", "diff.mnemonicPrefix", "true"], signal);
    await git(root, ["config", "diff.relative", "true"], signal);

    const scoped = join(root, "win");
    await mkdir(scoped);
    const lines = Array.from({ length: 16 }, (_, i) => `row-${i + 1}`);
    await writeFile(join(scoped, "crlf.txt"), `${lines.join("\r\n")}\r\n`);
    await stageDirectoryChanges(scoped, ["crlf.txt"], signal);
    await commitDirectoryChanges(scoped, "Seed CRLF file", signal);

    const edited = [...lines];
    edited[0] = "ROW-1-EDIT";
    edited[15] = "ROW-16-EDIT";
    await writeFile(join(scoped, "crlf.txt"), `${edited.join("\r\n")}\r\n`);

    const diff = await readDirectoryDiff(scoped, "crlf.txt", signal, "unstaged");
    expect(diff.kind).toBe("patch");
    if (diff.kind === "patch") {
      expect(diff.patch).toContain("diff --git a/win/crlf.txt b/win/crlf.txt");
      expect(splitPatchHunks(diff.patch).hunks).toHaveLength(2);
    }

    await applyDirectoryHunk(scoped, "crlf.txt", "unstaged", "stage", 0, signal);
    const stagedBlob = await git(root, ["show", ":win/crlf.txt"], signal);
    expect(stagedBlob).toContain("ROW-1-EDIT\r\n");
    expect(stagedBlob).toContain("row-16\r\n");

    await applyDirectoryHunk(scoped, "crlf.txt", "unstaged", "discard", 0, signal);
    const worktreeText = await readFile(join(scoped, "crlf.txt"), "utf8");
    expect(worktreeText).toContain("ROW-1-EDIT\r\n");
    expect(worktreeText).toContain("row-16\r\n");
    expect(worktreeText).not.toContain("ROW-16-EDIT");
  });

  it("validates hunk/commit errors, delegates untracked hunks, and protects conflicts and nested Git repos on discard", async () => {
    const root = await createRepo();
    await writeFile(join(root, "base.txt"), "base\n");
    await stageDirectoryChanges(root, ["base.txt"], signal);
    await commitDirectoryChanges(root, "Base", signal);

    // Empty commit message rejected.
    await expect(commitDirectoryChanges(root, "   \n  ", signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "empty_message" } },
    });

    // Invalid scope and directory target rejected in applyDirectoryHunk.
    await expect(applyDirectoryHunk(root, "base.txt", "staged", "stage", 0, signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "invalid_scope" } },
    });
    await expect(applyDirectoryHunk(root, "base.txt", "unstaged", "unstage", 0, signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "invalid_scope" } },
    });
    await mkdir(join(root, "folder"));
    await expect(applyDirectoryHunk(root, "folder", "unstaged", "stage", 0, signal)).rejects.toMatchObject({
      outcome: { kind: "failed", error: { code: "not_file" } },
    });

    // Out-of-bounds hunkIndex rejected.
    await writeFile(join(root, "base.txt"), "changed\n");
    await expect(applyDirectoryHunk(root, "base.txt", "unstaged", "stage", 5, signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "invalid_hunk" } },
    });
    await discardDirectoryChanges(root, ["base.txt"], signal);

    // Untracked file hunk stage & discard delegation + empty parent directory cleanup.
    await mkdir(join(root, "scratch/deep"), { recursive: true });
    await writeFile(join(root, "scratch/deep/new.txt"), "hello\n");
    await applyDirectoryHunk(root, "scratch/deep/new.txt", "unstaged", "stage", 0, signal);
    const repo = (await discoverGitWorktree(root, signal))!;
    expect((await readDirectoryStatus(root, repo, signal)).files).toContainEqual(
      { path: "scratch/deep/new.txt", status: "added", staged: "added", unstaged: null },
    );
    await unstageDirectoryChanges(root, ["scratch/deep/new.txt"], signal);
    await applyDirectoryHunk(root, "scratch/deep/new.txt", "unstaged", "discard", 0, signal);
    expect(existsSync(join(root, "scratch"))).toBe(false);

    // Nested Git repository in an untracked directory must not be deleted on discard.
    const nested = join(root, "nested-repo");
    await mkdir(nested);
    await git(nested, ["init", "-qb", "main"], signal);
    await writeFile(join(nested, "keep.txt"), "nested\n");
    await expect(discardDirectoryChanges(root, ["nested-repo"], signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "nested_repository" } },
    });
    expect(existsSync(join(nested, "keep.txt"))).toBe(true);
    await rm(nested, { recursive: true, force: true });

    // Unmerged conflict entry must be rejected on discard rather than passed to git checkout.
    await git(root, ["checkout", "-qb", "branch-a"], signal);
    await writeFile(join(root, "base.txt"), "from branch a\n");
    await stageDirectoryChanges(root, ["base.txt"], signal);
    await commitDirectoryChanges(root, "Branch A", signal);

    await git(root, ["checkout", "-q", "main"], signal);
    await writeFile(join(root, "base.txt"), "from main\n");
    await stageDirectoryChanges(root, ["base.txt"], signal);
    await commitDirectoryChanges(root, "Main edit", signal);

    await git(root, ["merge", "branch-a"], signal).catch(() => {});
    await expect(discardDirectoryChanges(root, ["base.txt"], signal)).rejects.toMatchObject({
      outcome: { kind: "rejected", error: { code: "unmerged_entry" } },
    });
  });

  it("supports stageAll, amend, reading the last commit message, and reading index vs HEAD git base", async () => {
    const root = await createRepo();
    const target = join(root, "doc.txt");
    await writeFile(target, "v1\n");
    const first = await commitDirectoryChanges(root, "Initial commit", signal, { stageAll: true });
    expect(first.subject).toBe("Initial commit");
    expect(await readLastCommitMessage(root, signal)).toBe("Initial commit");

    await writeFile(target, "v2\n");
    await stageDirectoryChanges(root, ["doc.txt"], signal);
    await writeFile(target, "v3\n");
    expect(await readGitBase(target, signal, "head")).toBe("v1\n");
    expect(await readGitBase(target, signal, "index")).toBe("v2\n");

    const amended = await commitDirectoryChanges(root, "Amended commit", signal, { amend: true });
    expect(amended.subject).toBe("Amended commit");
    expect(await readLastCommitMessage(root, signal)).toBe("Amended commit");
    expect((await git(root, ["rev-list", "--count", "HEAD"], signal)).trim()).toBe("1");
  });
});
