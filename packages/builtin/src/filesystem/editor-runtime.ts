import { basename } from "node:path";
import { stat } from "node:fs/promises";
import { implementCall, PluginApiError, type ObjectReader, type PluginContext } from "@asterism-app/sdk/runtime";
import type { z } from "zod";
import { CreateDirectory, Directory } from "./contract.ts";
import {
  ApplyDirectoryHunk, CheckoutDirectoryBranch, CommitDirectoryChanges, CreateDirectoryEntry, CreateDirectoryWorktree,
  DeleteDirectoryEntry, DiscardDirectoryChanges, MountDirectoryWorktree, PruneDirectoryWorktrees,
  ReadDirectoryDiff, ReadDirectoryFile, ReadDirectoryGitBase, ReadDirectoryGitDetails, ReadLastCommitMessage,
  RemoveDirectoryWorktree, RenameDirectoryEntry, ResolveDirectoryLocation, SaveDirectoryText, SearchDirectoryPaths,
  StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract.ts";
import { directoryEntryTarget, insideDirectory, withinDirectory } from "./paths.ts";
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
  checkoutDirectoryBranch, createLinkedWorktree, normalizeExistingPath, pruneLinkedWorktrees,
  readDirectoryGitDetails, removeLinkedWorktree,
} from "./git-worktree.ts";
import { searchDirectoryPaths } from "./reference-search.ts";

function rootOf(object: ObjectReader): string {
  const snapshot = object.snapshot();
  if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
  return Directory.stateSchema.parse(snapshot.data).path;
}

async function sessionDirectoryEntries(plugin: PluginContext, sessionId: string): Promise<Array<{ id: string; path: string }>> {
  const snapshot = plugin.session(sessionId).snapshot();
  const resources = snapshot.resources.all().filter(resource => resource.ref.kind === Directory.kind);
  const resolved = await Promise.all(resources.map(async resource => {
    const parsed = Directory.stateSchema.safeParse(resource.data);
    if (!parsed.success) return null;
    return { id: resource.ref.id, path: await normalizeExistingPath(parsed.data.path) };
  }));
  return resolved.filter((entry): entry is { id: string; path: string } => entry !== null);
}

export function createEditorCalls(plugin: PluginContext) {
  return [
    implementCall(ResolveDirectoryLocation, async ({ path }, { object, signal }) => {
      try {
        const selected = await withinDirectory(rootOf(object), path || ".");
        signal.throwIfAborted();
        const info = await stat(selected);
        return { path: selected, directory: info.isDirectory(), ...(info.isFile() ? { filename: basename(path) } : {}) };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadDirectoryFile, async ({ path }, { object, signal }): Promise<z.infer<typeof ReadDirectoryFile.output>> => {
      try {
        const selected = await withinDirectory(rootOf(object), path);
        return await readViewerFile(selected, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadDirectoryGitBase, async ({ path, scope }, { object, signal }) => {
      try {
        const selected = await directoryEntryTarget(rootOf(object), path);
        return { text: await readGitBase(selected.path, signal, scope ?? "head", selected.root) };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadDirectoryDiff, async ({ path, scope }, { object, signal }) => {
      try {
        return await readDirectoryDiff(rootOf(object), path, signal, scope ?? "all");
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(StageDirectoryChanges, async ({ paths }, { object, signal }) => {
      try {
        await stageDirectoryChanges(rootOf(object), paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(UnstageDirectoryChanges, async ({ paths }, { object, signal }) => {
      try {
        await unstageDirectoryChanges(rootOf(object), paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(DiscardDirectoryChanges, async ({ paths }, { object, signal }) => {
      try {
        await discardDirectoryChanges(rootOf(object), paths, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ApplyDirectoryHunk, async ({ path, scope, action, hunkIndex }, { object, signal }) => {
      try {
        await applyDirectoryHunk(rootOf(object), path, scope, action, hunkIndex, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CommitDirectoryChanges, async ({ message, amend, stageAll }, { object, signal }) => {
      try {
        return await commitDirectoryChanges(rootOf(object), message, signal, { amend, stageAll });
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(ReadLastCommitMessage, async (_input, { object, signal }) => {
      try {
        return { message: await readLastCommitMessage(rootOf(object), signal) };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(SaveDirectoryText, async ({ path, text }, { object, signal }) => {
      try {
        const selected = await withinDirectory(rootOf(object), path);
        const before = await readTextFile(selected, signal);
        await commitTextFile(selected, before, text, signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(RenameDirectoryEntry, async ({ path, name }, { object, signal }) => {
      try {
        return await renameDirectoryEntry(rootOf(object), path, name, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CreateDirectoryEntry, async ({ parentPath, name, kind }, { object, signal }) => {
      try {
        return await createDirectoryEntry(rootOf(object), parentPath, name, kind, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(DeleteDirectoryEntry, async ({ path }, { object, signal }) => {
      const result = await deleteDirectoryEntry(rootOf(object), { path, recursive: true }, signal);
      if (result.kind !== "succeeded") {
        if (result.kind === "rejected" || result.kind === "failed") {
          throw new PluginApiError(result.kind === "rejected" ? "invalid_argument" : "unavailable", result.error.message, result.error.code);
        }
        throw new PluginApiError("unavailable", result.message);
      }
      return { path: result.data.path };
    }),
    implementCall(SearchDirectoryPaths, async ({ query, limit }, { object, signal }) =>
      searchDirectoryPaths(rootOf(object), query, signal, limit ?? 200)),
    implementCall(ReadDirectoryGitDetails, async (_input, { object, signal }) => {
      try {
        const details = await readDirectoryGitDetails(rootOf(object), signal);
        if (!details) return null;
        const mounted = await sessionDirectoryEntries(plugin, object.ref.sessionId);
        return {
          ...details,
          worktrees: details.worktrees.map(entry => ({
            ...entry,
            mountedResourceId: mounted.find(dir => dir.path === entry.path)?.id ?? null,
          })),
          branches: [...details.branches],
        };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CheckoutDirectoryBranch, async (input, { object, signal }) => {
      try {
        return await checkoutDirectoryBranch(rootOf(object), input, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(CreateDirectoryWorktree, async ({ branch, path, baseRef, detach, mount = true }, { object, signal }) => {
      try {
        const created = await createLinkedWorktree(rootOf(object), { branch, path, baseRef, detach }, signal);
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
      try {
        rootOf(object);
        const normalized = await normalizeExistingPath(path);
        const mounted = await sessionDirectoryEntries(plugin, object.ref.sessionId);
        const existing = mounted.find(dir => dir.path === normalized);
        if (existing) return { resourceId: existing.id, alreadyMounted: true };
        const session = plugin.session(object.ref.sessionId);
        const created = await session.create(CreateDirectory, { path: normalized, mode: "existing", ...(title ? { title } : {}) }, { signal });
        return { resourceId: created.id, alreadyMounted: false };
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(RemoveDirectoryWorktree, async ({ path, force, deleteBranch }, { object, signal }) => {
      try {
        const root = rootOf(object);
        return await removeLinkedWorktree(root, {
          path,
          force,
          deleteBranch,
          async beforeRemove(entry) {
            // Release all mounted Directory resources at or inside this worktree after validation so native watchers close before git deletes it.
            const mounted = await sessionDirectoryEntries(plugin, object.ref.sessionId);
            const session = plugin.session(object.ref.sessionId);
            for (const dir of mounted) {
              if (dir.id !== object.ref.id && insideDirectory(entry.path, dir.path)) {
                session.remove({ sessionId: object.ref.sessionId, id: dir.id, kind: Directory.kind });
              }
            }
          },
        }, signal);
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
    implementCall(PruneDirectoryWorktrees, async (_input, { object, signal }) => {
      try {
        await pruneLinkedWorktrees(rootOf(object), signal);
        return null;
      } catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
  ];
}
