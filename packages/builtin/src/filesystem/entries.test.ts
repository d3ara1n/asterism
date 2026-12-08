import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentToolReport, type AgentChangeReport } from "@asterism-app/builtin-api/contracts";
import type { CallResult } from "@asterism-app/sdk/runtime";
import { turnChanges } from "../agent/conversation/turn-changes.ts";
import { copyDirectoryEntry, deleteDirectoryEntry, moveDirectoryEntry, saveChangeReport, snapshotRegularFile } from "./entries.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function setup() { const root = mkdtempSync(join(tmpdir(), "asterism-entries-")); roots.push(root); return root; }
const signal = () => new AbortController().signal;

function decodeChangeReports(result: CallResult): AgentChangeReport[] {
  if (!("reports" in result) || !result.reports) return [];
  return result.reports.flatMap(entry => {
    if (entry.contract.id !== AgentToolReport.id) return [];
    const parsed = AgentToolReport.schema.parse(entry.data);
    return parsed.type === "asterism.builtin/change" ? [parsed] : [];
  });
}

describe("Directory entry operations", () => {
  it("deletes files, symlinks, and directories with recursive guard and accurate change reports", async () => {
    const root = setup();
    writeFileSync(join(root, "keep.txt"), "kept\n");
    writeFileSync(join(root, "remove.txt"), "line1\nline2\n");
    writeFileSync(join(root, "blob.bin"), Buffer.from([0, 1, 2, 255]));
    symlinkSync("keep.txt", join(root, "link.txt"));
    mkdirSync(join(root, "empty"));
    mkdirSync(join(root, "nested/sub"), { recursive: true });
    writeFileSync(join(root, "nested/a.txt"), "a\n");
    writeFileSync(join(root, "nested/sub/b.txt"), "b\n");

    const fileDel = await deleteDirectoryEntry(root, { path: "remove.txt" }, signal());
    expect(fileDel).toMatchObject({ kind: "succeeded", data: { path: "remove.txt", type: "file" } });
    expect(existsSync(join(root, "remove.txt"))).toBe(false);
    expect(decodeChangeReports(fileDel)).toMatchObject([
      { before: { location: "remove.txt", digest: expect.any(String) }, after: null, patch: { format: "unified" } },
    ]);

    const binDel = await deleteDirectoryEntry(root, { path: "blob.bin" }, signal());
    expect(decodeChangeReports(binDel)).toEqual([
      { type: "asterism.builtin/change", before: { location: "blob.bin", digest: null }, after: null, patch: { format: "unavailable" } },
    ]);

    const linkDel = await deleteDirectoryEntry(root, { path: "link.txt" }, signal());
    expect(linkDel).toMatchObject({ kind: "succeeded", data: { path: "link.txt", type: "symlink" } });
    expect(existsSync(join(root, "keep.txt"))).toBe(true);
    expect(decodeChangeReports(linkDel)).toEqual([
      { type: "asterism.builtin/change", before: { location: "link.txt", digest: null }, after: null, patch: { format: "unavailable" } },
    ]);

    const emptyDel = await deleteDirectoryEntry(root, { path: "empty" }, signal());
    expect(emptyDel).toMatchObject({ kind: "succeeded", data: { path: "empty", type: "directory" } });
    expect(decodeChangeReports(emptyDel)).toEqual([]);

    expect(await deleteDirectoryEntry(root, { path: "nested" }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "directory_not_empty" } });
    expect(existsSync(join(root, "nested/a.txt"))).toBe(true);

    const treeDel = await deleteDirectoryEntry(root, { path: "nested", recursive: true }, signal());
    expect(treeDel).toMatchObject({ kind: "succeeded", data: { path: "nested", type: "directory" } });
    expect(existsSync(join(root, "nested"))).toBe(false);
    expect(decodeChangeReports(treeDel).map(r => r.before?.location)).toEqual(["nested/a.txt", "nested/sub/b.txt"]);

    expect(await deleteDirectoryEntry(root, { path: "." }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "cannot_delete_root" } });
    expect(await deleteDirectoryEntry(root, { path: "../outside" }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "outside_resource" } });
  });

  it("moves files and directories, enforces overwrite and containment, and composes cleanly in turnChanges", async () => {
    const root = setup();
    writeFileSync(join(root, "src.txt"), "hello\n");
    writeFileSync(join(root, "dst.txt"), "old\n");
    mkdirSync(join(root, "folder/sub"), { recursive: true });
    writeFileSync(join(root, "folder/sub/item.txt"), "item\n");

    expect(await moveDirectoryEntry(root, { from: "src.txt", to: "dst.txt" }, {}, signal()))
      .toMatchObject({ kind: "failed", error: { code: "path_exists" } });

    const overwritten = await moveDirectoryEntry(root, { from: "src.txt", to: "dst.txt" }, { overwrite: true }, signal());
    expect(overwritten).toMatchObject({ kind: "succeeded", data: { from: "src.txt", to: "dst.txt", type: "file", overwrote: true } });
    expect(existsSync(join(root, "src.txt"))).toBe(false);
    expect(readFileSync(join(root, "dst.txt"), "utf8")).toBe("hello\n");

    const reports = decodeChangeReports(overwritten);
    expect(reports.map(r => [r.before?.location ?? null, r.after?.location ?? null])).toEqual([
      ["dst.txt", null],
      ["src.txt", "dst.txt"],
    ]);
    const resource = { ref: { sessionId: "s", kind: "directory", id: "d" }, title: "Dir" };
    const summary = turnChanges(reports.map(report => ({ resource, report })));
    expect(summary).toMatchObject({ files: 2, added: 0, removed: 1, partial: false });

    const movedNested = await moveDirectoryEntry(root, { from: "dst.txt", to: "deep/path/final.txt" }, {}, signal());
    expect(movedNested).toMatchObject({ kind: "succeeded", data: { from: "dst.txt", to: "deep/path/final.txt", overwrote: false } });
    expect(readFileSync(join(root, "deep/path/final.txt"), "utf8")).toBe("hello\n");

    expect(await moveDirectoryEntry(root, { from: "folder", to: "folder/inside" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(await moveDirectoryEntry(root, { from: "folder", to: "deep/path/final.txt" }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "failed", error: { code: "destination_type_mismatch" } });

    const movedDir = await moveDirectoryEntry(root, { from: "folder", to: "renamed" }, {}, signal());
    expect(movedDir).toMatchObject({ kind: "succeeded", data: { from: "folder", to: "renamed", type: "directory", overwrote: false } });
    expect(decodeChangeReports(movedDir)).toMatchObject([
      { before: { location: "folder/sub/item.txt" }, after: { location: "renamed/sub/item.txt" }, patch: { format: "unified", text: "" } },
    ]);
  });

  it("copies files, symlinks, and directories with overwrite control and change reports", async () => {
    const root = setup();
    writeFileSync(join(root, "origin.txt"), "v1\n");
    writeFileSync(join(root, "existing.txt"), "v0\n");
    symlinkSync("origin.txt", join(root, "sym.txt"));
    mkdirSync(join(root, "dir"), { recursive: true });
    writeFileSync(join(root, "dir/f.txt"), "file\n");

    const copied = await copyDirectoryEntry(root, { from: "origin.txt", to: "out/copy.txt" }, {}, signal());
    expect(copied).toMatchObject({ kind: "succeeded", data: { from: "origin.txt", to: "out/copy.txt", type: "file", overwrote: false } });
    expect(readFileSync(join(root, "out/copy.txt"), "utf8")).toBe("v1\n");
    expect(decodeChangeReports(copied)).toMatchObject([
      { before: null, after: { location: "out/copy.txt", digest: expect.any(String) }, patch: { format: "unified" } },
    ]);

    expect(await copyDirectoryEntry(root, { from: "origin.txt", to: "existing.txt" }, {}, signal()))
      .toMatchObject({ kind: "failed", error: { code: "path_exists" } });

    const replaced = await copyDirectoryEntry(root, { from: "origin.txt", to: "existing.txt" }, { overwrite: true }, signal());
    expect(replaced).toMatchObject({ kind: "succeeded", data: { overwrote: true } });
    expect(decodeChangeReports(replaced)).toMatchObject([
      { before: { location: "existing.txt" }, after: { location: "existing.txt" }, patch: { format: "unified" } },
    ]);

    // Overwriting with identical text emits no change report.
    const identical = await copyDirectoryEntry(root, { from: "origin.txt", to: "existing.txt" }, { overwrite: true }, signal());
    expect(identical).toMatchObject({ kind: "succeeded", data: { overwrote: true } });
    expect(decodeChangeReports(identical)).toEqual([]);

    const copiedLink = await copyDirectoryEntry(root, { from: "sym.txt", to: "sym-copy.txt" }, {}, signal());
    expect(copiedLink).toMatchObject({ kind: "succeeded", data: { type: "symlink" } });
    expect(lstatSync(join(root, "sym-copy.txt")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(root, "sym-copy.txt"))).toBe("origin.txt");

    const copiedDir = await copyDirectoryEntry(root, { from: "dir", to: "dir-copy" }, {}, signal());
    expect(copiedDir).toMatchObject({ kind: "succeeded", data: { type: "directory", overwrote: false } });
    expect(readFileSync(join(root, "dir-copy/f.txt"), "utf8")).toBe("file\n");
    expect(decodeChangeReports(copiedDir).map(r => r.after?.location)).toEqual(["dir-copy/f.txt"]);

    expect(await copyDirectoryEntry(root, { from: "dir", to: "dir/sub" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(await copyDirectoryEntry(root, { from: "origin.txt", to: "origin.txt" }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "same_path" } });
  });

  it("produces unified or unavailable save change reports and omits identical overwrites", async () => {
    const root = setup();
    const textPath = join(root, "saved.txt");
    const beforeMissing = await snapshotRegularFile(textPath, signal());
    writeFileSync(textPath, "hello\n");
    const afterCreated = await snapshotRegularFile(textPath, signal());
    expect(saveChangeReport("saved.txt", beforeMissing, afterCreated)).toHaveLength(1);
    expect(saveChangeReport("saved.txt", afterCreated, afterCreated)).toBeUndefined();

    const binPath = join(root, "saved.bin");
    const binBefore = await snapshotRegularFile(binPath, signal());
    writeFileSync(binPath, Buffer.from([0, 2, 4, 255]));
    const binAfter = await snapshotRegularFile(binPath, signal());
    const binReports = saveChangeReport("saved.bin", binBefore, binAfter);
    expect(binReports).toHaveLength(1);
    expect(AgentToolReport.schema.parse(binReports![0]!.data)).toEqual({
      type: "asterism.builtin/change",
      before: null,
      after: { location: "saved.bin", digest: null },
      patch: { format: "unavailable" },
    });
  });

  it("protects roots, rejects same-inode copy, and handles hard-link moves cleanly", async () => {
    const root = setup();
    writeFileSync(join(root, "alpha.txt"), "shared\n");
    linkSync(join(root, "alpha.txt"), join(root, "beta.txt"));
    mkdirSync(join(root, "dirA"));
    mkdirSync(join(root, "dirB"));
    writeFileSync(join(root, "dirA/item.txt"), "cross\n");
    linkSync(join(root, "dirA/item.txt"), join(root, "dirB/ITEM.txt"));

    expect(await moveDirectoryEntry(root, { from: ".", to: "moved" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "cannot_move_root" } });
    expect(await moveDirectoryEntry(root, { from: "alpha.txt", to: "." }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "cannot_overwrite_root" } });
    expect(await copyDirectoryEntry(root, { from: ".", to: "copied" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "cannot_copy_root" } });
    expect(await copyDirectoryEntry(root, { from: "alpha.txt", to: "." }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "cannot_overwrite_root" } });

    // Copying between hard links to the same inode is rejected.
    expect(await copyDirectoryEntry(root, { from: "alpha.txt", to: "beta.txt" }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "same_path" } });

    // Distinct hard links are not mistaken for case-only renames.
    expect(await moveDirectoryEntry(root, { from: "alpha.txt", to: "beta.txt" }, {}, signal()))
      .toMatchObject({ kind: "failed", error: { code: "path_exists" } });
    expect(existsSync(join(root, "alpha.txt"))).toBe(true);

    const overwrittenSameDir = await moveDirectoryEntry(root, { from: "alpha.txt", to: "beta.txt" }, { overwrite: true }, signal());
    expect(overwrittenSameDir).toMatchObject({ kind: "succeeded", data: { from: "alpha.txt", to: "beta.txt", type: "file", overwrote: true } });
    expect(existsSync(join(root, "alpha.txt"))).toBe(false);
    expect(readFileSync(join(root, "beta.txt"), "utf8")).toBe("shared\n");

    // Hard links in different directories with case-differing basenames are also distinct links.
    expect(await moveDirectoryEntry(root, { from: "dirA/item.txt", to: "dirB/ITEM.txt" }, {}, signal()))
      .toMatchObject({ kind: "failed", error: { code: "path_exists" } });
    const overwrittenCrossDir = await moveDirectoryEntry(root, { from: "dirA/item.txt", to: "dirB/ITEM.txt" }, { overwrite: true }, signal());
    expect(overwrittenCrossDir).toMatchObject({ kind: "succeeded", data: { overwrote: true } });
    expect(existsSync(join(root, "dirA/item.txt"))).toBe(false);
    expect(readFileSync(join(root, "dirB/ITEM.txt"), "utf8")).toBe("cross\n");
  });

  it("handles case-only renames and blocks mixed-case ancestor/descendant operations on case-insensitive filesystems", async () => {
    const root = setup();
    writeFileSync(join(root, "case-probe"), "1");
    const caseInsensitive = existsSync(join(root, "CASE-PROBE"));
    if (!caseInsensitive) return;

    // Case-only file rename succeeds without requiring overwrite.
    writeFileSync(join(root, "readme.md"), "doc\n");
    const renamedFile = await moveDirectoryEntry(root, { from: "readme.md", to: "README.md" }, {}, signal());
    expect(renamedFile).toMatchObject({ kind: "succeeded", data: { from: "readme.md", to: "README.md", overwrote: false } });
    expect(readdirSync(root)).toContain("README.md");

    // Mixed-case ancestor protection: moving or copying Foo/bar onto foo (overwrite: true) must reject and preserve Foo/bar.
    mkdirSync(join(root, "Foo/bar"), { recursive: true });
    writeFileSync(join(root, "Foo/bar/keep.txt"), "precious\n");
    expect(await moveDirectoryEntry(root, { from: "Foo/bar", to: "foo" }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(readFileSync(join(root, "Foo/bar/keep.txt"), "utf8")).toBe("precious\n");

    expect(await copyDirectoryEntry(root, { from: "Foo/bar", to: "foo" }, { overwrite: true }, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(readFileSync(join(root, "Foo/bar/keep.txt"), "utf8")).toBe("precious\n");

    // Mixed-case self-descendant protection: moving or copying foo into Foo/sub (or deeper nonexistent Foo/a/b) must reject.
    expect(await moveDirectoryEntry(root, { from: "foo", to: "Foo/sub" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(await moveDirectoryEntry(root, { from: "foo", to: "FOO/a/b" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(await copyDirectoryEntry(root, { from: "foo", to: "Foo/sub" }, {}, signal()))
      .toMatchObject({ kind: "rejected", error: { code: "invalid_destination" } });
    expect(readFileSync(join(root, "Foo/bar/keep.txt"), "utf8")).toBe("precious\n");
  });

  it("replaces existing directories cleanly on move and copy with combined deletion and transfer reports", async () => {
    const root = setup();
    mkdirSync(join(root, "srcDir"));
    writeFileSync(join(root, "srcDir/new.txt"), "fresh\n");
    mkdirSync(join(root, "dstDir"));
    writeFileSync(join(root, "dstDir/old.txt"), "stale\n");

    const copied = await copyDirectoryEntry(root, { from: "srcDir", to: "dstDir" }, { overwrite: true }, signal());
    expect(copied).toMatchObject({ kind: "succeeded", data: { from: "srcDir", to: "dstDir", type: "directory", overwrote: true } });
    expect(existsSync(join(root, "dstDir/old.txt"))).toBe(false);
    expect(readFileSync(join(root, "dstDir/new.txt"), "utf8")).toBe("fresh\n");
    expect(readdirSync(root).filter(name => name.startsWith(".asterism-replace-"))).toEqual([]);
    expect(decodeChangeReports(copied).map(r => [r.before?.location ?? null, r.after?.location ?? null])).toEqual([
      ["dstDir/old.txt", null],
      [null, "dstDir/new.txt"],
    ]);

    mkdirSync(join(root, "moveTarget"));
    writeFileSync(join(root, "moveTarget/prev.txt"), "prev\n");
    const moved = await moveDirectoryEntry(root, { from: "srcDir", to: "moveTarget" }, { overwrite: true }, signal());
    expect(moved).toMatchObject({ kind: "succeeded", data: { from: "srcDir", to: "moveTarget", type: "directory", overwrote: true } });
    expect(existsSync(join(root, "srcDir"))).toBe(false);
    expect(existsSync(join(root, "moveTarget/prev.txt"))).toBe(false);
    expect(readFileSync(join(root, "moveTarget/new.txt"), "utf8")).toBe("fresh\n");
    expect(readdirSync(root).filter(name => name.startsWith(".asterism-replace-"))).toEqual([]);
    expect(decodeChangeReports(moved).map(r => [r.before?.location ?? null, r.after?.location ?? null])).toEqual([
      ["moveTarget/prev.txt", null],
      ["srcDir/new.txt", "moveTarget/new.txt"],
    ]);
  });

  it("degrades to directory-level unavailable reports past the entry cap and drops patches past the diff budget", async () => {
    const root = setup();
    mkdirSync(join(root, "huge"));
    for (let i = 0; i < 501; i++) writeFileSync(join(root, `huge/f${i}.txt`), "x\n");
    const movedHuge = await moveDirectoryEntry(root, { from: "huge", to: "huge-moved" }, {}, signal());
    expect(movedHuge).toMatchObject({ kind: "succeeded" });
    expect(decodeChangeReports(movedHuge)).toEqual([
      {
        type: "asterism.builtin/change",
        before: { location: "huge/", digest: null },
        after: { location: "huge-moved/", digest: null },
        patch: { format: "unavailable" },
      },
    ]);

    const deletedHuge = await deleteDirectoryEntry(root, { path: "huge-moved", recursive: true }, signal());
    expect(deletedHuge).toMatchObject({ kind: "succeeded" });
    expect(decodeChangeReports(deletedHuge)).toEqual([
      {
        type: "asterism.builtin/change",
        before: { location: "huge-moved/", digest: null },
        after: null,
        patch: { format: "unavailable" },
      },
    ]);

    // Diff character budget (128 KiB): three ~60 KiB text files exhaust the batch budget so later patches degrade to unavailable.
    mkdirSync(join(root, "budget"));
    const chunk = `${"a".repeat(99)}\n`.repeat(600); // 60,000 bytes
    writeFileSync(join(root, "budget/1.txt"), chunk);
    writeFileSync(join(root, "budget/2.txt"), chunk);
    writeFileSync(join(root, "budget/3.txt"), chunk);
    const copiedBudget = await copyDirectoryEntry(root, { from: "budget", to: "budget-copy" }, {}, signal());
    const budgetReports = decodeChangeReports(copiedBudget);
    expect(budgetReports).toHaveLength(3);
    expect(budgetReports[0]?.patch.format).toBe("unified");
    expect(budgetReports[1]?.patch.format).toBe("unified");
    expect(budgetReports[2]?.patch).toEqual({ format: "unavailable" });
    expect(budgetReports[2]?.after?.digest).toEqual(expect.any(String));
  });
});
