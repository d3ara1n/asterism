import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git } from "./git.ts";
import { readDirectoryDiff, splitPatchHunks } from "./git-diff.ts";
import { applyDirectoryHunk, commitDirectoryChanges, discardDirectoryChanges, stageDirectoryChanges, unstageDirectoryChanges } from "./git-actions.ts";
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
});
