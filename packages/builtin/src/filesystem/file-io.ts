import { lstat, mkdir, open, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import type { z } from "zod";
import type { ReadDirectoryFile } from "./editor-contract.ts";
import { directoryEntryTarget, insideDirectory } from "./paths.ts";
import { readTextFile } from "./text-io.ts";
import { imageMediaType } from "./image-io.ts";
import { filesystemFailure } from "./errors.ts";
import { TextError } from "../shared/text.ts";
import { editorMessages } from "../messages/editor.ts";
import { filesystemMessages } from "../messages/filesystem.ts";

export function fileFailure(error: unknown): never {
  if (error instanceof PluginApiError) throw error;
  if (error instanceof TextError && (error.code === "unsupported_text" || error.code === "file_too_large")) {
    throw new PluginApiError("invalid_argument", error.message, error.code,
      error.code === "unsupported_text" ? editorMessages.unsupported : editorMessages.tooLarge);
  }
  const failure = filesystemFailure(error, "Access file");
  throw new PluginApiError("unavailable", failure.error.message, failure.error.code);
}

/** Rename a file, directory, or symlink within its existing parent directory without silently overwriting a distinct target. */
export async function renameDirectoryEntry(root: string, path: string, name: string, signal: AbortSignal): Promise<{ path: string }> {
  signal.throwIfAborted();
  if (!name || name === "." || name === ".." || /[/\\\0]/u.test(name)) {
    throw new PluginApiError("invalid_argument", "Entry name cannot be empty, '.' or '..', or contain path separators.",
      "invalid_entry_name", filesystemMessages.renameInvalidName);
  }
  const source = await directoryEntryTarget(root, path);
  if (source.path === source.root) {
    throw new PluginApiError("invalid_argument", "The directory root itself cannot be renamed.",
      "cannot_rename_root", filesystemMessages.renameFailed);
  }
  signal.throwIfAborted();
  const sourceStat = await lstat(source.path);
  const target = join(dirname(source.path), name);
  if (!insideDirectory(source.root, target)) {
    throw new PluginApiError("invalid_argument", "The destination resolves outside this directory resource.",
      "outside_resource", filesystemMessages.renameFailed);
  }
  const relativePath = relative(source.root, target).replaceAll("\\", "/");
  if (source.path === target) return { path: relativePath };
  const existing = await lstat(target).catch(() => null);
  if (existing) {
    // Allow case-only renames on case-insensitive filesystems where both paths resolve to the same inode.
    const sameEntry = existing.dev === sourceStat.dev && existing.ino === sourceStat.ino && sourceStat.ino !== 0;
    if (!sameEntry) {
      throw new PluginApiError("conflict", "An entry with that name already exists.",
        "entry_exists", filesystemMessages.renameExists);
    }
  }
  signal.throwIfAborted();
  await rename(source.path, target);
  return { path: relativePath };
}

/** Create a new empty file or directory relative to `parentPath` (use '.' for root), supporting nested segments without overwriting. */
export async function createDirectoryEntry(
  root: string,
  parentPath: string,
  rawName: string,
  kind: "file" | "directory",
  signal: AbortSignal,
): Promise<{ path: string; kind: "file" | "directory" }> {
  signal.throwIfAborted();
  const trimmed = rawName.trim().replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
  const segments = trimmed.split("/");
  if (!trimmed || segments.some(segment => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
    throw new PluginApiError("invalid_argument", "Enter a valid relative file or folder name.",
      "invalid_entry_name", filesystemMessages.createEntryInvalidName);
  }
  const cleanParent = parentPath.replace(/\/+$/u, "") || ".";
  const parent = await directoryEntryTarget(root, cleanParent);
  const parentInfo = await stat(parent.path).catch(() => null);
  if (!parentInfo?.isDirectory()) {
    throw new PluginApiError("invalid_argument", "The parent location is not a directory.",
      "not_directory", filesystemMessages.createEntryFailed);
  }
  const target = join(parent.path, ...segments);
  if (!insideDirectory(parent.root, target)) {
    throw new PluginApiError("invalid_argument", "The destination resolves outside this directory resource.",
      "outside_resource", filesystemMessages.createEntryFailed);
  }
  const existing = await lstat(target).catch(() => null);
  if (existing) {
    throw new PluginApiError("conflict", "An entry with that path already exists.",
      "entry_exists", filesystemMessages.renameExists);
  }
  signal.throwIfAborted();
  if (kind === "directory") {
    await mkdir(target, { recursive: true });
  } else {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, "", { flag: "wx" });
  }
  return { path: relative(parent.root, target).replaceAll("\\", "/"), kind };
}

/** Classify a resolved location for an internal preview. Unsupported formats remain usable through source-owned actions. */
export async function readViewerFile(path: string, signal: AbortSignal): Promise<z.infer<typeof ReadDirectoryFile.output>> {
  signal.throwIfAborted();
  const info = await stat(path);
  if (info.isDirectory()) return { kind: "directory" };
  const file = await open(path, "r");
  let mediaType: string | null;
  try {
    const header = Buffer.alloc(16);
    await file.read(header, 0, header.length, 0);
    mediaType = imageMediaType(header);
  } finally { await file.close(); }
  if (mediaType) return { kind: "image" as const, mediaType, base64: (await readFile(path, { signal })).toString("base64") };
  try { return { kind: "text" as const, text: (await readTextFile(path, signal)).text }; }
  catch (error) {
    if (error instanceof TextError && (error.code === "unsupported_text" || error.code === "file_too_large"))
      return { kind: "unsupported", reason: error.code === "file_too_large" ? "size" : "format", size: info.size };
    throw error;
  }
}
