import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
});
