import { basename } from "node:path";
import { stat } from "node:fs/promises";
import { implementCall, PluginApiError } from "@asterism-app/sdk/runtime";
import type { z } from "zod";
import { Directory } from "./contract.ts";
import {
  ApplyDirectoryHunk, CommitDirectoryChanges, DiscardDirectoryChanges, ReadDirectoryDiff, ReadDirectoryFile,
  ReadDirectoryGitBase, RenameDirectoryEntry, ResolveDirectoryLocation, SaveDirectoryText,
  StageDirectoryChanges, UnstageDirectoryChanges,
} from "./editor-contract.ts";
import { withinDirectory } from "./paths.ts";
import { readTextFile, commitTextFile } from "./text-io.ts";
import { fileFailure, readViewerFile, renameDirectoryEntry } from "./file-io.ts";
import { readGitBase } from "./git-base.ts";
import { readDirectoryDiff } from "./git-diff.ts";
import { applyDirectoryHunk, commitDirectoryChanges, discardDirectoryChanges, stageDirectoryChanges, unstageDirectoryChanges } from "./git-actions.ts";

export const editorCalls = [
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
  implementCall(ReadDirectoryGitBase, async ({ path }, { object, signal }) => {
    const snapshot = object.snapshot();
    if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
    const selected = await withinDirectory(Directory.stateSchema.parse(snapshot.data).path, path);
    return { text: await readGitBase(selected, signal) };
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
  implementCall(CommitDirectoryChanges, async ({ message }, { object, signal }) => {
    const snapshot = object.snapshot();
    if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
    try {
      return await commitDirectoryChanges(Directory.stateSchema.parse(snapshot.data).path, message, signal);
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
];
