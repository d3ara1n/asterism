import { basename, resolve } from "node:path";
import { realpath, stat } from "node:fs/promises";
import { implementCall, PluginApiError, type PluginContext } from "@asterism-app/sdk/runtime";
import type { z } from "zod";
import { CreateDirectory, Directory } from "./contract.ts";
import {
  ApplyDirectoryHunk, CheckoutDirectoryBranch, CommitDirectoryChanges, CreateDirectoryEntry, CreateDirectoryWorktree,
  DeleteDirectoryEntry, DiscardDirectoryChanges, MountDirectoryWorktree, PruneDirectoryWorktrees,
  ReadDirectoryDiff, ReadDirectoryFile, ReadDirectoryGitBase, ReadDirectoryGitDetails, ReadLastCommitMessage,
  RemoveDirectoryWorktree, RenameDirectoryEntry, ResolveDirectoryLocation, SaveDirectoryText, SearchDirectoryPaths,
  StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract.ts";
import { withinDirectory } from "./paths.ts";
import { readTextFile, commitTextFile } from "./text-io.ts";
import { createDirectoryEntry, fileFailure, readViewerFile, renameDirectoryEntry } from "./file-io.ts";
import { deleteDirectoryEntry } from "./entries.ts";
import { readGitBase } from "./git-base.ts";
import { readDirectoryDiff } from "./git-diff.ts";
import {
  applyDirectoryHunk, commitDirectoryChanges, discardDirectoryChanges, readLastCommitMessage,
  stageDirectoryChanges, unstageDirectoryChanges,
} from "./git-actions.ts";
import {
  checkoutDirectoryBranch, createLinkedWorktree, pruneLinkedWorktrees,
  readDirectoryGitDetails, removeLinkedWorktree,
} from "./git-worktree.ts";
import { searchDirectoryPaths } from "./reference-search.ts";

async function normalizePath(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

async function sessionDirectoryMap(plugin: PluginContext, sessionId: string): Promise<Map<string, string>> {
  const mounted = new Map<string, string>();
  const snapshot = plugin.session(sessionId).snapshot();
  const entries = snapshot.resources.all().filter(resource => resource.ref.kind === Directory.kind);
  await Promise.all(entries.map(async resource => {
    const parsed = Directory.stateSchema.safeParse(resource.data);
    if (!parsed.success) return;
    const normalized = await normalizePath(parsed.data.path);
    if (!mounted.has(normalized)) mounted.set(normalized, resource.ref.id);
  }));
  return mounted;
}

export function createEditorCalls(plugin: PluginContext) {
  return [
    implementCall(ResolveDirectoryLocation, async ({ path }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const selected = await withinDirectory(Directory.stateSchema.parse(snapshot.data).path, path || ".");
        signal.throwIfAborted();
        const info = await stat(selected);
        return { path: selected, directory: info.isDirectory(), ...(info.isFile() ? { filename: basename(path) } : {}) };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadDirectoryFile, async ({ path }, { object, signal }): Promise<z.infer<typeof ReadDirectoryFile.output>> => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const selected = await withinDirectory(Directory.stateSchema.parse(snapshot.data).path, path);
        return await readViewerFile(selected, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadDirectoryGitBase, async ({ path, scope }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      const selected = await withinDirectory(Directory.stateSchema.parse(snapshot.data).path, path);
      return { text: await readGitBase(selected, signal, scope ?? "head") };
    }),
    implementCall(ReadDirectoryDiff, async ({ path, scope }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return await readDirectoryDiff(Directory.stateSchema.parse(snapshot.data).path, path, signal, scope ?? "all");
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(StageDirectoryChanges, async ({ paths }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        await stageDirectoryChanges(Directory.stateSchema.parse(snapshot.data).path, paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(UnstageDirectoryChanges, async ({ paths }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        await unstageDirectoryChanges(Directory.stateSchema.parse(snapshot.data).path, paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(DiscardDirectoryChanges, async ({ paths }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        await discardDirectoryChanges(Directory.stateSchema.parse(snapshot.data).path, paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ApplyDirectoryHunk, async ({ path, scope, action, hunkIndex }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        await applyDirectoryHunk(Directory.stateSchema.parse(snapshot.data).path, path, scope, action, hunkIndex, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CommitDirectoryChanges, async ({ message, amend, stageAll }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return await commitDirectoryChanges(Directory.stateSchema.parse(snapshot.data).path, message, signal, { amend, stageAll });
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadLastCommitMessage, async (_input, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return { message: await readLastCommitMessage(Directory.stateSchema.parse(snapshot.data).path, signal) };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(SaveDirectoryText, async ({ path, text }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const selected = await withinDirectory(Directory.stateSchema.parse(snapshot.data).path, path);
        const before = await readTextFile(selected, signal);
        await commitTextFile(selected, before, text, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(RenameDirectoryEntry, async ({ path, name }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return await renameDirectoryEntry(Directory.stateSchema.parse(snapshot.data).path, path, name, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CreateDirectoryEntry, async ({ parentPath, name, kind }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return await createDirectoryEntry(Directory.stateSchema.parse(snapshot.data).path, parentPath, name, kind, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(DeleteDirectoryEntry, async ({ path }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      const result = await deleteDirectoryEntry(Directory.stateSchema.parse(snapshot.data).path, { path, recursive: true }, signal);
      if (result.kind !== "succeeded") {
        if (result.kind === "rejected" || result.kind === "failed") {
          throw new PluginApiError(result.kind === "rejected" ? "invalid_argument" : "unavailable", result.error.message, result.error.code);
        }
        throw new PluginApiError("unavailable", result.message);
      }
      return { path: result.data.path };
    }),
    implementCall(SearchDirectoryPaths, async ({ query, limit }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      return searchDirectoryPaths(Directory.stateSchema.parse(snapshot.data).path, query, signal, limit ?? 200);
    }),
    implementCall(ReadDirectoryGitDetails, async (_input, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const details = await readDirectoryGitDetails(Directory.stateSchema.parse(snapshot.data).path, signal);
        if (!details) return null;
        const mounted = await sessionDirectoryMap(plugin, object.ref.sessionId);
        return {
          ...details,
          worktrees: details.worktrees.map(entry => ({
            ...entry,
            mountedResourceId: mounted.get(entry.path) ?? null,
          })),
          branches: [...details.branches],
        };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CheckoutDirectoryBranch, async (input, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        return await checkoutDirectoryBranch(Directory.stateSchema.parse(snapshot.data).path, input, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CreateDirectoryWorktree, async ({ branch, path, baseRef, detach, mount = true }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const created = await createLinkedWorktree(Directory.stateSchema.parse(snapshot.data).path, { branch, path, baseRef, detach }, signal);
        let mountedResourceId: string | null = null;
        if (mount) {
          const session = plugin.session(object.ref.sessionId);
          const resource = await session.create(CreateDirectory, { path: created.path, mode: "existing", title: created.title }, { signal });
          mountedResourceId = resource.id;
        }
        return { ...created, mountedResourceId };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(MountDirectoryWorktree, async ({ path, title }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const normalized = await normalizePath(path);
        const mounted = await sessionDirectoryMap(plugin, object.ref.sessionId);
        const existingId = mounted.get(normalized);
        if (existingId) return { resourceId: existingId, alreadyMounted: true };
        const session = plugin.session(object.ref.sessionId);
        const created = await session.create(CreateDirectory, { path: normalized, mode: "existing", ...(title ? { title } : {}) }, { signal });
        return { resourceId: created.id, alreadyMounted: false };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(RemoveDirectoryWorktree, async ({ path, force, deleteBranch }, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        const normalized = await normalizePath(path);
        // Release any mounted Directory resource for this worktree first so native watchers close before git deletes it.
        const mounted = await sessionDirectoryMap(plugin, object.ref.sessionId);
        const mountedId = mounted.get(normalized);
        if (mountedId && mountedId !== object.ref.id) {
          plugin.session(object.ref.sessionId).remove({ sessionId: object.ref.sessionId, id: mountedId, kind: Directory.kind });
        }
        return await removeLinkedWorktree(Directory.stateSchema.parse(snapshot.data).path, { path: normalized, force, deleteBranch }, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(PruneDirectoryWorktrees, async (_input, { object, signal }) => {
      const snapshot = object.snapshot();
      if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      try {
        await pruneLinkedWorktrees(Directory.stateSchema.parse(snapshot.data).path, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
  ];
}
