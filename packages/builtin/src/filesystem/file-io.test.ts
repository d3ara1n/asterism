import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createDirectoryEntry, fileFailure, readViewerFile, renameDirectoryEntry } from "./file-io.ts";
import { FilesystemError, failed, rejected } from "./errors.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(contents?: string | Buffer) {
  const root = mkdtempSync(join(tmpdir(), "asterism-file-view-"));
  roots.push(root);
  const file = join(root, "file");
  if (contents !== undefined) writeFileSync(file, contents);
  return { root, file, signal: new AbortController().signal };
}

it.each([
  ["PDF", Buffer.from("%PDF-1.7\n")],
  ["binary", Buffer.from([0, 255, 128, 1])],
] as const)("returns an unavailable preview for %s instead of turning a format mismatch into an I/O failure", async (_, bytes) => {
  const f = fixture(bytes);
  expect(await readViewerFile(f.file, f.signal)).toEqual({ kind: "unsupported", reason: "format", size: bytes.length });
});

it("keeps an oversized text file available for external opening without loading it into the editor", async () => {
  const f = fixture(Buffer.alloc(8 * 1024 * 1024 + 1, 65));
  expect(await readViewerFile(f.file, f.signal)).toEqual({ kind: "unsupported", reason: "size", size: 8 * 1024 * 1024 + 1 });
});

it("recognizes a directory before attempting to read its contents as a file", async () => {
  const f = fixture();
  expect(await readViewerFile(f.root, f.signal)).toEqual({ kind: "directory" });
});

it("still rejects missing files rather than reporting an unsupported format", async () => {
  const f = fixture();
  await expect(readViewerFile(f.file, f.signal)).rejects.toMatchObject({ code: "ENOENT" });
});

it("reads extensionless text but returns only metadata for an extensionless image", async () => {
  const text = fixture("你好\n");
  expect((await readViewerFile(text.file, text.signal)).kind).toBe("text");
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMZkAAAAASUVORK5CYII=", "base64");
  const image = fixture(bytes);
  expect(await readViewerFile(image.file, image.signal)).toEqual({ kind: "image", mediaType: "image/png", size: bytes.length });
});

it("renames files, directories, and symlinks in place while refusing to overwrite an existing sibling or invalid names", async () => {
  const f = fixture("hello");
  mkdirSync(join(f.root, "sub"));
  writeFileSync(join(f.root, "sub/a.txt"), "A");
  writeFileSync(join(f.root, "sub/b.txt"), "B");
  symlinkSync("a.txt", join(f.root, "sub/link.txt"));

  await expect(renameDirectoryEntry(f.root, "sub/a.txt", "b.txt", f.signal)).rejects.toMatchObject({ code: "conflict", reason: "entry_exists" });
  expect(readFileSync(join(f.root, "sub/b.txt"), "utf8")).toBe("B");

  for (const invalid of ["", ".", "..", "nested/name", "a\\b", "a\0b"]) {
    await expect(renameDirectoryEntry(f.root, "sub/a.txt", invalid, f.signal)).rejects.toMatchObject({ code: "invalid_argument", reason: "invalid_entry_name" });
  }
  await expect(renameDirectoryEntry(f.root, ".", "renamed", f.signal)).rejects.toMatchObject({ code: "invalid_argument", reason: "cannot_rename_root" });

  expect(await renameDirectoryEntry(f.root, "sub/link.txt", "alias.txt", f.signal)).toEqual({ path: "sub/alias.txt" });
  expect(lstatSync(join(f.root, "sub/alias.txt")).isSymbolicLink()).toBe(true);
  expect(existsSync(join(f.root, "sub/a.txt"))).toBe(true);

  expect(await renameDirectoryEntry(f.root, "sub/a.txt", "A.txt", f.signal)).toEqual({ path: "sub/A.txt" });
  expect(readFileSync(join(f.root, "sub/A.txt"), "utf8")).toBe("A");

  expect(await renameDirectoryEntry(f.root, "sub", "renamed-sub", f.signal)).toEqual({ path: "renamed-sub" });
  expect(readFileSync(join(f.root, "renamed-sub/A.txt"), "utf8")).toBe("A");
});

it("creates nested files and folders safely while rejecting traversal or overwriting existing targets", async () => {
  const f = fixture("seed");
  expect(await createDirectoryEntry(f.root, ".", "src/utils/helper.ts", "file", f.signal)).toEqual({
    path: "src/utils/helper.ts",
    kind: "file",
  });
  expect(readFileSync(join(f.root, "src/utils/helper.ts"), "utf8")).toBe("");

  expect(await createDirectoryEntry(f.root, "src", "components/ui", "directory", f.signal)).toEqual({
    path: "src/components/ui",
    kind: "directory",
  });
  expect(lstatSync(join(f.root, "src/components/ui")).isDirectory()).toBe(true);

  await expect(createDirectoryEntry(f.root, ".", "file", "file", f.signal)).rejects.toMatchObject({ code: "conflict", reason: "entry_exists" });
  for (const invalid of ["", ".", "..", "../escape.ts", "a/../b.ts", "a\0b", "/abs.ts", "\\abs.ts", "a//b.ts"]) {
    await expect(createDirectoryEntry(f.root, ".", invalid, "file", f.signal)).rejects.toMatchObject({ code: "invalid_argument", reason: "invalid_entry_name" });
  }
});

it("rejects creating entries through symlinks that escape the directory root", async () => {
  const f = fixture();
  const outside = mkdtempSync(join(tmpdir(), "asterism-file-outside-"));
  roots.push(outside);
  symlinkSync(outside, join(f.root, "escape"));

  await expect(createDirectoryEntry(f.root, ".", "escape/evil.txt", "file", f.signal)).rejects.toMatchObject({
    outcome: { kind: "rejected", error: { code: "outside_resource" } },
  });
  await expect(createDirectoryEntry(f.root, "escape", "evil.txt", "file", f.signal)).rejects.toMatchObject({
    outcome: { kind: "rejected", error: { code: "outside_resource" } },
  });
  expect(existsSync(join(outside, "evil.txt"))).toBe(false);
});

it("maps missing paths to not_found and rejected filesystem errors to invalid_argument", () => {
  const enoent = Object.assign(new Error("no such file"), { code: "ENOENT" });
  expect(() => fileFailure(enoent)).toThrow(expect.objectContaining({ code: "not_found", reason: "path_not_found" }));

  const missingRoot = new FilesystemError(failed("resource_not_found", "Root missing"));
  expect(() => fileFailure(missingRoot)).toThrow(expect.objectContaining({ code: "not_found", reason: "resource_not_found" }));

  const escaped = new FilesystemError(rejected("outside_resource", "Outside root"));
  expect(() => fileFailure(escaped)).toThrow(expect.objectContaining({ code: "invalid_argument", reason: "outside_resource" }));
});
