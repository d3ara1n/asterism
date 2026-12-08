import { createHash, randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { copyFile, cp, lstat, mkdir, readdir, readlink, rename, rm, rmdir, symlink, unlink } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { formatPatch, structuredPatch } from "diff";
import { agentChangeReportType, AgentToolReport, type AgentChangeReport } from "@asterism-app/builtin-api/contracts";
import { present, type Presentation } from "@asterism-app/sdk/contracts";
import type { CallResult } from "@asterism-app/sdk/runtime";
import { TextError } from "../shared/text.ts";
import type { DirectoryEntryKind } from "./contract.ts";
import { failed, FilesystemError, filesystemFailure, rejected } from "./errors.ts";
import { directoryEntryTarget } from "./paths.ts";
import { readTextFile } from "./text-io.ts";

const MAX_TREE_REPORT_ENTRIES = 500;
const MAX_DIFF_TEXT_BYTES = 512 * 1024;
const MAX_BATCH_DIFF_CHARS = 128 * 1024;

export interface FileSnapshot {
  readonly exists: boolean;
  readonly text: string | null;
}

interface TreeEntrySnapshot {
  readonly rel: string;
  readonly text: string | null;
}

interface TreeSnapshot {
  readonly overflow: boolean;
  readonly entries: readonly TreeEntrySnapshot[];
}

function entryKind(info: Stats): DirectoryEntryKind {
  if (info.isSymbolicLink()) return "symlink";
  if (info.isDirectory()) return "directory";
  if (info.isFile()) return "file";
  return "other";
}

function sameInode(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.ino !== 0;
}

function isDescendant(ancestor: string, candidate: string): boolean {
  const rel = relative(ancestor, candidate);
  return rel !== "" && !rel.startsWith("..") && !rel.split(sep).includes("..");
}

async function hasAncestorInode(root: string, candidatePath: string, targetStat: Stats): Promise<boolean> {
  let current = dirname(candidatePath);
  while (current !== root && current !== dirname(current)) {
    const info = await lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw error;
    });
    if (info && sameInode(info, targetStat)) return true;
    current = dirname(current);
  }
  return false;
}

async function isCaseOnlyRename(sourcePath: string, destPath: string, sourceStat: Stats, destStat: Stats): Promise<boolean> {
  if (!sameInode(sourceStat, destStat)) return false;
  const srcBase = basename(sourcePath);
  const dstBase = basename(destPath);
  if (srcBase === dstBase || srcBase.toLowerCase() !== dstBase.toLowerCase()) return false;
  const [srcDirStat, dstDirStat] = await Promise.all([lstat(dirname(sourcePath)), lstat(dirname(destPath))]);
  if (!sameInode(srcDirStat, dstDirStat)) return false;
  if (sourceStat.nlink > 1) {
    // Distinguish two case-differing hard links on a case-sensitive filesystem from one case-folded entry.
    const names = await readdir(dirname(sourcePath));
    if (names.includes(srcBase) && names.includes(dstBase)) return false;
  }
  return true;
}

async function replaceDirectory(destPath: string, perform: () => Promise<void>): Promise<void> {
  const backupPath = join(dirname(destPath), `.asterism-replace-${randomUUID()}`);
  await rename(destPath, backupPath);
  let replaced = false;
  try {
    await perform();
    replaced = true;
  } catch (error) {
    await rm(destPath, { recursive: true, force: true }).catch(() => {});
    await rename(backupPath, destPath).catch(() => {});
    throw error;
  }
  if (replaced) await rm(backupPath, { recursive: true, force: true });
}

function normalizedLocation(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function endpoint(location: string, text: string | null): NonNullable<AgentChangeReport["before"]> {
  return { location, digest: text === null ? null : sha256(text) };
}

function sanitizeLabel(path: string): string {
  return path.replace(/[\r\n\t]/gu, " ");
}

function buildPatch(
  oldLocation: string | null,
  newLocation: string | null,
  before: string | null,
  after: string | null,
  budget: { remaining: number },
): AgentChangeReport["patch"] {
  const hasBefore = oldLocation !== null;
  const hasAfter = newLocation !== null;
  if ((hasBefore && before === null) || (hasAfter && after === null)) return { format: "unavailable" };
  const prev = before ?? "";
  const next = after ?? "";
  if (prev === next) return { format: "unified", text: "" };
  if (budget.remaining <= 0 || Buffer.byteLength(prev) + Buffer.byteLength(next) > MAX_DIFF_TEXT_BYTES) {
    return { format: "unavailable" };
  }
  const patch = structuredPatch(
    oldLocation === null ? "/dev/null" : sanitizeLabel(oldLocation),
    newLocation === null ? "/dev/null" : sanitizeLabel(newLocation),
    prev, next, "", "", { context: 3, timeout: 500, maxEditLength: 10000 },
  );
  if (!patch) return { format: "unavailable" };
  const text = formatPatch(patch);
  if (text.length > budget.remaining) return { format: "unavailable" };
  budget.remaining -= text.length;
  return { format: "unified", text };
}

function reportPresentations(reports: readonly AgentChangeReport[]): Presentation[] | undefined {
  return reports.length ? reports.map(report => present(AgentToolReport, report)) : undefined;
}

/** Read UTF-8 text when within limits; binary or oversized regular files still record existence without text. */
export async function snapshotRegularFile(path: string, signal: AbortSignal): Promise<FileSnapshot> {
  signal.throwIfAborted();
  let info: Stats;
  try { info = await lstat(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { exists: false, text: null };
    throw error;
  }
  if (!info.isFile()) return { exists: true, text: null };
  try {
    const { text } = await readTextFile(path, signal);
    return { exists: true, text };
  } catch (error) {
    if (error instanceof TextError && (error.code === "unsupported_text" || error.code === "file_too_large")) {
      return { exists: true, text: null };
    }
    throw error;
  }
}

export function saveChangeReport(location: string, before: FileSnapshot, after: FileSnapshot): Presentation[] | undefined {
  if (before.exists && before.text !== null && after.text !== null && before.text === after.text) return undefined;
  const budget = { remaining: MAX_BATCH_DIFF_CHARS };
  const report: AgentChangeReport = {
    type: agentChangeReportType,
    before: before.exists ? endpoint(location, before.text) : null,
    after: endpoint(location, after.text),
    patch: buildPatch(before.exists ? location : null, location, before.exists ? before.text : null, after.text, budget),
  };
  return [present(AgentToolReport, report)];
}

async function readTextIfEligible(path: string, info: Stats, signal: AbortSignal): Promise<string | null> {
  if (!info.isFile()) return null;
  try {
    return (await readTextFile(path, signal)).text;
  } catch (error) {
    if (error instanceof TextError && (error.code === "unsupported_text" || error.code === "file_too_large")) return null;
    throw error;
  }
}

/** Collect direct and nested non-directory entries without following symbolic links, stopping once the entry budget is exceeded. */
async function snapshotDirectoryTree(dirPath: string, signal: AbortSignal): Promise<TreeSnapshot> {
  const entries: TreeEntrySnapshot[] = [];
  const walk = async (current: string, prefix: string): Promise<boolean> => {
    signal.throwIfAborted();
    const children = await readdir(current, { withFileTypes: true });
    children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const child of children) {
      signal.throwIfAborted();
      const childPath = join(current, child.name);
      const rel = prefix ? `${prefix}/${child.name}` : child.name;
      if (child.isDirectory()) {
        if (await walk(childPath, rel)) return true;
        continue;
      }
      if (entries.length >= MAX_TREE_REPORT_ENTRIES) return true;
      const info = await lstat(childPath);
      const text = await readTextIfEligible(childPath, info, signal);
      entries.push({ rel, text });
    }
    return false;
  };
  const overflow = await walk(dirPath, "");
  return { overflow, entries: overflow ? [] : entries };
}

function appendDeletionReports(
  reports: AgentChangeReport[],
  baseRel: string,
  kind: DirectoryEntryKind,
  fileText: string | null,
  tree: TreeSnapshot | null,
  budget: { remaining: number },
): void {
  if (kind === "directory") {
    if (!tree) return;
    if (tree.overflow) {
      reports.push({
        type: agentChangeReportType,
        before: { location: `${baseRel}/`, digest: null },
        after: null,
        patch: { format: "unavailable" },
      });
      return;
    }
    for (const entry of tree.entries) {
      const location = `${baseRel}/${entry.rel}`;
      reports.push({
        type: agentChangeReportType,
        before: endpoint(location, entry.text),
        after: null,
        patch: buildPatch(location, null, entry.text, null, budget),
      });
    }
    return;
  }
  reports.push({
    type: agentChangeReportType,
    before: endpoint(baseRel, fileText),
    after: null,
    patch: buildPatch(baseRel, null, fileText, null, budget),
  });
}

function appendMoveReports(
  reports: AgentChangeReport[],
  fromRel: string,
  toRel: string,
  kind: DirectoryEntryKind,
  fileText: string | null,
  tree: TreeSnapshot | null,
): void {
  if (kind === "directory") {
    if (!tree) return;
    if (tree.overflow) {
      reports.push({
        type: agentChangeReportType,
        before: { location: `${fromRel}/`, digest: null },
        after: { location: `${toRel}/`, digest: null },
        patch: { format: "unavailable" },
      });
      return;
    }
    for (const entry of tree.entries) {
      const beforeLoc = `${fromRel}/${entry.rel}`;
      const afterLoc = `${toRel}/${entry.rel}`;
      reports.push({
        type: agentChangeReportType,
        before: endpoint(beforeLoc, entry.text),
        after: endpoint(afterLoc, entry.text),
        patch: entry.text === null ? { format: "unavailable" } : { format: "unified", text: "" },
      });
    }
    return;
  }
  reports.push({
    type: agentChangeReportType,
    before: endpoint(fromRel, fileText),
    after: endpoint(toRel, fileText),
    patch: fileText === null ? { format: "unavailable" } : { format: "unified", text: "" },
  });
}

function appendCopyReports(
  reports: AgentChangeReport[],
  toRel: string,
  kind: DirectoryEntryKind,
  fileText: string | null,
  replacedFile: FileSnapshot | null,
  tree: TreeSnapshot | null,
  budget: { remaining: number },
): void {
  if (kind === "directory") {
    if (!tree) return;
    if (tree.overflow) {
      reports.push({
        type: agentChangeReportType,
        before: null,
        after: { location: `${toRel}/`, digest: null },
        patch: { format: "unavailable" },
      });
      return;
    }
    for (const entry of tree.entries) {
      const location = `${toRel}/${entry.rel}`;
      reports.push({
        type: agentChangeReportType,
        before: null,
        after: endpoint(location, entry.text),
        patch: buildPatch(null, location, null, entry.text, budget),
      });
    }
    return;
  }
  if (replacedFile?.exists) {
    if (replacedFile.text !== null && fileText !== null && replacedFile.text === fileText) return;
    reports.push({
      type: agentChangeReportType,
      before: endpoint(toRel, replacedFile.text),
      after: endpoint(toRel, fileText),
      patch: buildPatch(toRel, toRel, replacedFile.text, fileText, budget),
    });
    return;
  }
  reports.push({
    type: agentChangeReportType,
    before: null,
    after: endpoint(toRel, fileText),
    patch: buildPatch(null, toRel, null, fileText, budget),
  });
}

function entryFailure(error: unknown, signal: AbortSignal, operation: string): CallResult<never> {
  if (signal.aborted) return { kind: "cancelled", message: `${operation} was cancelled.` };
  if (error instanceof FilesystemError) return error.outcome;
  if (error instanceof TextError) return error.outcome();
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "";
  if (code === "ENOTEMPTY") {
    return rejected("directory_not_empty", "The target directory is not empty. Pass target.recursive: true to delete it and its descendants.");
  }
  return filesystemFailure(error, operation);
}

export async function deleteDirectoryEntry(
  root: string,
  target: { path: string; recursive?: boolean },
  signal: AbortSignal,
): Promise<CallResult<{ path: string; type: DirectoryEntryKind }>> {
  try {
    signal.throwIfAborted();
    const selected = await directoryEntryTarget(root, target.path);
    if (selected.path === selected.root) {
      throw new FilesystemError(rejected("cannot_delete_root", "The directory root itself cannot be deleted."));
    }
    signal.throwIfAborted();
    const info = await lstat(selected.path);
    const kind = entryKind(info);
    const rel = normalizedLocation(selected.root, selected.path);
    let fileText: string | null = null;
    let tree: TreeSnapshot | null = null;

    if (kind === "directory") {
      if (!target.recursive) {
        const children = await readdir(selected.path);
        if (children.length > 0) {
          throw new FilesystemError(rejected("directory_not_empty",
            "The target directory is not empty. Pass target.recursive: true to delete it and its descendants."));
        }
        signal.throwIfAborted();
        await rmdir(selected.path);
      } else {
        tree = await snapshotDirectoryTree(selected.path, signal);
        signal.throwIfAborted();
        await rm(selected.path, { recursive: true });
      }
    } else {
      fileText = await readTextIfEligible(selected.path, info, signal);
      signal.throwIfAborted();
      await unlink(selected.path);
    }

    const reports: AgentChangeReport[] = [];
    appendDeletionReports(reports, rel, kind, fileText, tree, { remaining: MAX_BATCH_DIFF_CHARS });
    const presented = reportPresentations(reports);
    return { kind: "succeeded", data: { path: rel, type: kind }, ...(presented ? { reports: presented } : {}) };
  } catch (error) {
    return entryFailure(error, signal, "Delete target entry");
  }
}

export async function moveDirectoryEntry(
  root: string,
  target: { from: string; to: string },
  args: { overwrite?: boolean },
  signal: AbortSignal,
): Promise<CallResult<{ from: string; to: string; type: DirectoryEntryKind; overwrote: boolean }>> {
  try {
    signal.throwIfAborted();
    const source = await directoryEntryTarget(root, target.from);
    const dest = await directoryEntryTarget(root, target.to);
    if (source.path === source.root) {
      throw new FilesystemError(rejected("cannot_move_root", "The directory root itself cannot be moved."));
    }
    if (dest.path === dest.root) {
      throw new FilesystemError(rejected("cannot_overwrite_root", "The directory root itself cannot be used as a move destination."));
    }
    if (source.path === dest.path) {
      throw new FilesystemError(rejected("same_path", "Source and destination refer to the same path."));
    }
    signal.throwIfAborted();
    const sourceStat = await lstat(source.path);
    const kind = entryKind(sourceStat);
    const destStat = await lstat(dest.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (kind === "directory" && (isDescendant(source.path, dest.path) || await hasAncestorInode(dest.root, dest.path, sourceStat))) {
      throw new FilesystemError(rejected("invalid_destination", "Cannot move a directory into itself."));
    }
    if (isDescendant(dest.path, source.path) || (destStat !== null && await hasAncestorInode(source.root, source.path, destStat))) {
      throw new FilesystemError(rejected("invalid_destination", "Cannot replace an ancestor directory of the source."));
    }

    const caseOnlyRename = destStat !== null && await isCaseOnlyRename(source.path, dest.path, sourceStat, destStat);
    const replacing = destStat !== null && !caseOnlyRename;
    if (replacing) {
      if (!args.overwrite) {
        throw new FilesystemError(failed("path_exists", "The destination path already exists. Set args.overwrite to true to replace it."));
      }
      if (sourceStat.isDirectory() !== destStat.isDirectory()) {
        throw new FilesystemError(failed("destination_type_mismatch",
          destStat.isDirectory()
            ? "Cannot replace an existing directory with a non-directory entry."
            : "Cannot replace an existing non-directory entry with a directory."));
      }
    }

    const fromRel = normalizedLocation(source.root, source.path);
    const toRel = normalizedLocation(dest.root, dest.path);

    let destKind: DirectoryEntryKind | null = null;
    let destText: string | null = null;
    let destTree: TreeSnapshot | null = null;
    if (replacing && destStat) {
      destKind = entryKind(destStat);
      if (destKind === "directory") destTree = await snapshotDirectoryTree(dest.path, signal);
      else destText = await readTextIfEligible(dest.path, destStat, signal);
    }

    let sourceText: string | null = null;
    let sourceTree: TreeSnapshot | null = null;
    if (kind === "directory") sourceTree = await snapshotDirectoryTree(source.path, signal);
    else sourceText = await readTextIfEligible(source.path, sourceStat, signal);

    signal.throwIfAborted();
    await mkdir(dirname(dest.path), { recursive: true });
    if (replacing && destStat?.isDirectory()) {
      await replaceDirectory(dest.path, () => rename(source.path, dest.path));
    } else if (replacing && destStat && sameInode(sourceStat, destStat)) {
      // POSIX rename(2) is a no-op when source and destination are hard links to the same inode.
      await unlink(source.path);
    } else {
      await rename(source.path, dest.path);
    }

    const reports: AgentChangeReport[] = [];
    const budget = { remaining: MAX_BATCH_DIFF_CHARS };
    if (replacing && destKind) appendDeletionReports(reports, toRel, destKind, destText, destTree, budget);
    appendMoveReports(reports, fromRel, toRel, kind, sourceText, sourceTree);
    const presented = reportPresentations(reports);
    return {
      kind: "succeeded",
      data: { from: fromRel, to: toRel, type: kind, overwrote: replacing },
      ...(presented ? { reports: presented } : {}),
    };
  } catch (error) {
    return entryFailure(error, signal, "Move entry");
  }
}

async function copyFileAtomically(sourcePath: string, destPath: string, signal: AbortSignal): Promise<void> {
  const parent = dirname(destPath);
  await mkdir(parent, { recursive: true });
  const temp = join(parent, `.builtin-${randomUUID()}.tmp`);
  try {
    signal.throwIfAborted();
    await copyFile(sourcePath, temp);
    signal.throwIfAborted();
    await rename(temp, destPath);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

async function copySymlinkAtomically(sourcePath: string, destPath: string, signal: AbortSignal): Promise<void> {
  const parent = dirname(destPath);
  await mkdir(parent, { recursive: true });
  const linkTarget = await readlink(sourcePath);
  const temp = join(parent, `.builtin-${randomUUID()}.tmp`);
  try {
    signal.throwIfAborted();
    await symlink(linkTarget, temp);
    signal.throwIfAborted();
    await rename(temp, destPath);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

export async function copyDirectoryEntry(
  root: string,
  target: { from: string; to: string },
  args: { overwrite?: boolean },
  signal: AbortSignal,
): Promise<CallResult<{ from: string; to: string; type: DirectoryEntryKind; overwrote: boolean }>> {
  try {
    signal.throwIfAborted();
    const source = await directoryEntryTarget(root, target.from);
    const dest = await directoryEntryTarget(root, target.to);
    if (source.path === source.root) {
      throw new FilesystemError(rejected("cannot_copy_root", "The directory root itself cannot be copied."));
    }
    if (dest.path === dest.root) {
      throw new FilesystemError(rejected("cannot_overwrite_root", "The directory root itself cannot be used as a copy destination."));
    }
    if (source.path === dest.path) {
      throw new FilesystemError(rejected("same_path", "Source and destination refer to the same path."));
    }
    signal.throwIfAborted();
    const sourceStat = await lstat(source.path);
    const kind = entryKind(sourceStat);
    if (kind === "other") {
      throw new FilesystemError(failed("unsupported_entry_type", "Only regular files, directories, and symbolic links can be copied."));
    }
    const destStat = await lstat(dest.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (kind === "directory" && (isDescendant(source.path, dest.path) || await hasAncestorInode(dest.root, dest.path, sourceStat))) {
      throw new FilesystemError(rejected("invalid_destination", "Cannot copy a directory into itself."));
    }
    if (isDescendant(dest.path, source.path) || (destStat !== null && await hasAncestorInode(source.root, source.path, destStat))) {
      throw new FilesystemError(rejected("invalid_destination", "Cannot replace an ancestor directory of the source."));
    }
    if (destStat && sameInode(sourceStat, destStat)) {
      throw new FilesystemError(rejected("same_path", "Source and destination refer to the same entry."));
    }
    const replacing = destStat !== null;
    if (replacing) {
      if (!args.overwrite) {
        throw new FilesystemError(failed("path_exists", "The destination path already exists. Set args.overwrite to true to replace it."));
      }
      if (sourceStat.isDirectory() !== destStat.isDirectory()) {
        throw new FilesystemError(failed("destination_type_mismatch",
          destStat.isDirectory()
            ? "Cannot replace an existing directory with a non-directory entry."
            : "Cannot replace an existing non-directory entry with a directory."));
      }
    }

    const fromRel = normalizedLocation(source.root, source.path);
    const toRel = normalizedLocation(dest.root, dest.path);

    let replacedFile: FileSnapshot | null = null;
    let replacedDirTree: TreeSnapshot | null = null;
    if (replacing && destStat) {
      if (destStat.isDirectory()) replacedDirTree = await snapshotDirectoryTree(dest.path, signal);
      else replacedFile = { exists: true, text: await readTextIfEligible(dest.path, destStat, signal) };
    }

    let sourceText: string | null = null;
    let sourceTree: TreeSnapshot | null = null;
    if (kind === "directory") sourceTree = await snapshotDirectoryTree(source.path, signal);
    else sourceText = await readTextIfEligible(source.path, sourceStat, signal);

    signal.throwIfAborted();
    if (kind === "file") {
      await copyFileAtomically(source.path, dest.path, signal);
    } else if (kind === "symlink") {
      await copySymlinkAtomically(source.path, dest.path, signal);
    } else {
      await mkdir(dirname(dest.path), { recursive: true });
      const copyTree = () => cp(source.path, dest.path, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });
      if (replacing) await replaceDirectory(dest.path, copyTree);
      else await copyTree();
    }

    const reports: AgentChangeReport[] = [];
    const budget = { remaining: MAX_BATCH_DIFF_CHARS };
    if (replacing && kind === "directory") appendDeletionReports(reports, toRel, "directory", null, replacedDirTree, budget);
    appendCopyReports(reports, toRel, kind, sourceText, replacedFile, sourceTree, budget);
    const presented = reportPresentations(reports);
    return {
      kind: "succeeded",
      data: { from: fromRel, to: toRel, type: kind, overwrote: replacing },
      ...(presented ? { reports: presented } : {}),
    };
  } catch (error) {
    return entryFailure(error, signal, "Copy entry");
  }
}
