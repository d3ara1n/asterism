import { textChangeResult } from "../shared/text-report.ts";
import { parseWriteInput } from "../shared/write-input.ts";
import { directoryCard } from "../shared/card-appearance.ts";
import { createReadStream } from "node:fs";
import { z } from "zod";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { defineModule, defineResourceSkills, implementResource, implementTool, implementCall, implementChannel, PluginApiError, type CallResult, type ObjectReader } from "@asterism-app/sdk/runtime";
import { defineResourceContext } from "@asterism-app/builtin-api/runtime";
import { TextError, readToModel, editText, textChange, writeToModel, editToModel } from "../shared/text.ts";
import { Directory, ReadDirectoryDefaults, DirectoryView, DirectoryList, DirectoryMetadata, DirectoryRead, DirectoryEdit, DirectoryWrite, DirectorySave, DirectoryReplace, DirectoryDelete, DirectoryMove, DirectoryCopy, DirectorySee, DirectoryChildren, DirectoryWatch, filePath } from "./contract.ts";
import { saveFileContent } from "./save.ts";
import { copyDirectoryEntry, deleteDirectoryEntry, moveDirectoryEntry, saveChangeReport, snapshotRegularFile } from "./entries.ts";
import { replaceText, replaceToModel } from "../shared/replace.ts";
import { acceptsModelMedia } from "../shared/model-media.ts";
import { readImageFile } from "./image-io.ts";
import { withinDirectory, writableTarget } from "./paths.ts";
import { failed, filesystemFailure, rejected } from "./errors.ts";
import { readTextFile, commitTextFile, validateTextSize } from "./text-io.ts";
import { parseTimedSource } from "@asterism-app/sdk/contracts";
import { DirectoryExec } from "./exec-contract.ts";
import { createAskpass } from "./askpass.ts";
import { execToModel } from "../shell/contract.ts";
import type { BindHelper, ShellServices, ShellExecution } from "@asterism-app/sdk/runtime";
import { searchReferencePaths } from "./reference-search.ts";
import { SearchDirectoryReferences } from "./search-contract.ts";
import { searchTools } from "./search.ts";
import { listFiles, readMetadata, readFileContent, readChildren } from "./read.ts";
import { listToModel } from "./list-entries.ts";
import { watchDirectory } from "./watch.ts";
import { readGitIdentity } from "./git-repository.ts";
import { fileFailure } from "./file-io.ts";
import { createEditorCalls } from "./editor-runtime.ts";
import { directoryCreation } from "./creation-runtime.ts";
import { inspectPathTool } from "./inspect-path.ts";
import { readAgentContext } from "./agent-context.ts";

const changeLocation = ({ root, path }: { root: string; path: string }) => relative(root, path).split(sep).join("/");

function textFailure(error: unknown, signal: AbortSignal, operation: string): CallResult<never> {
  if (signal.aborted) return { kind: "cancelled", message: `${operation} was cancelled before committing file content.` };
  return error instanceof TextError ? error.outcome() : filesystemFailure(error, operation);
}

function rootOf(object: ObjectReader): string {
  const snapshot = object.snapshot();
  if (!snapshot) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
  return Directory.stateSchema.parse(snapshot.data).path;
}

export function createFilesystemModule(shell: ShellServices, helper: BindHelper) {
  const askpass = createAskpass(helper);
  const exec = (execution: ShellExecution) => implementTool(DirectoryExec, {
    async call(directory, text, context) {
      const input = parseTimedSource(text);
      if ("error" in input || !input.body) return { kind: "rejected", error: {
        code: "invalid_arguments", message: "error" in input ? input.error : "A shell command is required after the -- line.",
      } };
      const prompt = context.interactive ? askpass.prepare(context.object.ref, context.caller.ref, input.body) : undefined;
      return execution.execute(directory.path, { command: input.body, timeout: input.timeout },
        { signal: context.signal, publish: context.publish, ...prompt });
    },
    toModel: execToModel,
  });
  return defineModule(plugin => ({
  topLevelTools: [inspectPathTool],
  resources: [implementResource(Directory, DirectoryView, {
    guidelines: [
      "Each Directory resource scopes file operations, project context, and change tracking to its root. Directories pointing to the same path share live files across Agents, sessions, and history branches, and file references resolve to disk bytes when consumed.",
      "File operations use paths relative to this root. Shell commands start here and run as the current OS user; open a separate Directory resource when working in another directory or project.",
    ],
    card: directoryCard,
    async *openFile(directory, locator, { signal }) {
      const parsed = z.strictObject({ path: z.string().min(1) }).safeParse(locator);
      if (!parsed.success) throw new PluginApiError("invalid_argument", "A directory file locator requires a relative path.");
      try {
        signal.throwIfAborted();
        const path = await withinDirectory(directory.path, parsed.data.path);
        yield* createReadStream(path, { signal });
      } catch (error) {
        signal.throwIfAborted();
        const failure = filesystemFailure(error, "Open referenced file");
        throw new PluginApiError(failure.kind === "rejected" ? "invalid_argument"
          : failure.error.code === "path_not_found" || failure.error.code === "resource_not_found" ? "not_found" : "unavailable",
        failure.error.message, failure.error.code);
      }
    },
    template: { current: [] },
    project: directory => ({ path: directory.path }),
    async inspect(directory, object) {
      const resource = object.snapshot();
      if (!resource) throw new PluginApiError("unavailable", "The directory is not available on this session path.");
      const base = { type: Directory.kind, title: resource.title, path: directory.path };
      try {
        const info = await stat(directory.path);
        if (!info.isDirectory()) return { ...base, exists: false, error: failed("resource_not_directory", "The resource root requires an existing directory.").error };
        const git = await readGitIdentity(directory.path, AbortSignal.timeout(2_000)).catch(() => null);
        return git ? { ...base, exists: true, git } : { ...base, exists: true };
      } catch (error) {
        const failure = filesystemFailure(error, "Inspect resource root", true);
        return { ...base, exists: failure.error.code === "resource_not_found" || failure.error.code === "resource_not_directory" ? false : null, error: failure.error };
      }
    },
    creation: directoryCreation,
  })],
  tools: [
    ...searchTools,
    { ...exec(shell), capture: () => exec(shell.capture()) },
    implementTool(DirectoryList, {
      async call(directory, target, _args, { signal, object }) {
        const result = await listFiles(directory.path, target, signal);
        if (result.kind !== "succeeded") return result;
        return { ...result, data: { ...result.data, entries: result.data.entries.map(entry => entry.type === "file"
          ? { ...entry, ref: { source: { ...object.ref }, locator: { path: join(result.data.path, entry.name) } } }
          : entry) } };
      },
      toModel: listToModel,
    }),
    implementTool(DirectoryMetadata, {
      call: (directory, target, _args, { signal }) => readMetadata(directory.path, target, signal),
    }),
    implementTool(DirectoryRead, {
      call: (directory, target, _args, { signal }) => readFileContent(directory.path, target, signal),
      toModel: data => `${data.path}\n${readToModel(data)}`,
    }),
    implementTool(DirectoryEdit, {
      async call(directory, target, args, { signal }) {
        try {
          const selected = await writableTarget(directory.path, target.path);
          const before = await readTextFile(selected.path, signal);
          const edited = editText(before.text, args.edits);
          validateTextSize(edited.text);
          const result = textChangeResult({ path: target.path, ...textChange(before.text, edited.text, target.path, edited.touchedLines) },
            changeLocation(selected), before.text, edited.text);
          await commitTextFile(selected.path, before, edited.text, signal);
          return result;
        } catch (error) { return textFailure(error, signal, "Edit target file"); }
      },
      toModel: data => `${data.path}\n${editToModel(data)}`,
    }),
    implementTool(DirectoryReplace, {
      async call(directory, target, args, { signal }) {
        try {
          const selected = await writableTarget(directory.path, target.path);
          const before = await readTextFile(selected.path, signal);
          const replaced = replaceText(before.text, args);
          validateTextSize(replaced.text);
          const result = textChangeResult({ path: target.path, matches: replaced.matches, ...textChange(before.text, replaced.text, target.path, "diff") },
            changeLocation(selected), before.text, replaced.text);
          if (result.data.changed) await commitTextFile(selected.path, before, replaced.text, signal);
          return result;
        } catch (error) { return textFailure(error, signal, "Replace target text"); }
      },
      toModel: data => `${data.path}\n${replaceToModel(data)}`,
    }),
    implementTool(DirectoryWrite, {
      async call(directory, text, { signal }) {
        const input = parseWriteInput(text);
        if (!input?.path) return rejected("invalid_arguments", "Expected path <relative path> followed by a -- line ending in LF or CRLF.");
        const { path, content } = input;
        if (!filePath.safeParse(path).success) return rejected("invalid_arguments", "The path exceeds 4096 characters.");
        try {
          signal.throwIfAborted();
          validateTextSize(content);
          const selected = await writableTarget(directory.path, path);
          let before: Awaited<ReturnType<typeof readTextFile>> | null = null;
          try { before = await readTextFile(selected.path, signal); }
          catch (error) {
            const outcome = filesystemFailure(error, "Read existing target");
            if (outcome.error.code !== "path_not_found") throw error;
          }
          const change = textChange(before?.text ?? "", content, path);
          const result = textChangeResult({ path, created: before === null, ...change, changed: before === null || change.changed },
            changeLocation(selected), before?.text ?? null, content);
          if (result.data.changed) await commitTextFile(selected.path, before, content, signal);
          return result;
        } catch (error) { return textFailure(error, signal, "Write target file"); }
      },
      toModel: data => `${data.path}${data.created ? " (created)" : ""}: ${writeToModel(data)}`,
    }),
    implementTool(DirectorySave, {
      async call(directory, target, { ref }, { object, signal }) {
        try {
          const selected = await writableTarget(directory.path, target.path);
          const before = await snapshotRegularFile(selected.path, signal);
          const size = await saveFileContent(selected.path, plugin.files.open(ref, { signal }), signal);
          const after = await snapshotRegularFile(selected.path, signal);
          const reports = saveChangeReport(changeLocation(selected), before, after);
          return {
            kind: "succeeded",
            data: { path: target.path, size, ref: { source: { ...object.ref }, locator: { path: target.path } } },
            ...(reports ? { reports } : {}),
          };
        } catch (error) { return textFailure(error, signal, "Save referenced file"); }
      },
    }),
    implementTool(DirectoryDelete, {
      call: (directory, target, _args, { signal }) => deleteDirectoryEntry(directory.path, target, signal),
      toModel: data => `Deleted ${data.type} ${data.path}`,
    }),
    implementTool(DirectoryMove, {
      call: (directory, target, args, { signal }) => moveDirectoryEntry(directory.path, target, args, signal),
      toModel: data => `Moved ${data.type} ${data.from} -> ${data.to}${data.overwrote ? " (overwrote existing destination)" : ""}`,
    }),
    implementTool(DirectoryCopy, {
      call: (directory, target, args, { signal }) => copyDirectoryEntry(directory.path, target, args, signal),
      toModel: data => `Copied ${data.type} ${data.from} -> ${data.to}${data.overwrote ? " (overwrote existing destination)" : ""}`,
    }),
    implementTool(DirectorySee, {
      async call(directory, target, _args, { object, caller, signal }) {
        try {
          if (caller.modelInputModalities && !caller.modelInputModalities.includes("image"))
            throw new TextError("unsupported_image_input", "The current model is not configured for image input.");
          const image = await readImageFile(directory.path, target.path, signal);
          if (caller.modelInputModalities && !acceptsModelMedia(caller.modelInputModalities, image.mediaType, true))
            throw new TextError("unsupported_image_input", "The current model is not configured for this image format.");
          const ref = await object.content.stage(image.bytes);
          return { kind: "succeeded", data: { path: target.path, mediaType: image.mediaType, size: image.bytes.length, image: ref } };
        } catch (error) { return textFailure(error, signal, "View target image"); }
      },
      toModel: data => [{ kind: "text", text: `${data.path} (${data.mediaType}, ${data.size} bytes)` },
        { kind: "file", file: data.image, mediaType: data.mediaType, filename: basename(data.path) }],
    }),
  ],
  channels: [askpass.channel, implementChannel(DirectoryWatch, channel => {
    const refresh = watchDirectory(rootOf(channel.object), channel.signal, event => channel.send(event),
      error => plugin.log.warn(`Directory refresh failed: ${String(error)}`));
    channel.onMessage(message => { if (message.type === "refresh") refresh(); });
  })],
  calls: [
    askpass.callback,
    ...createEditorCalls(plugin),
    implementCall(ReadDirectoryDefaults, async () => ({ path: homedir() })),
    implementCall(SearchDirectoryReferences, ({ query }, { object, signal }) =>
      searchReferencePaths([{ root: rootOf(object), prefix: "" }], query, signal)),
    implementCall(DirectoryChildren, async ({ path }, { object, signal }) => {
      try { return await readChildren(rootOf(object), path, signal); }
      catch (error) { signal.throwIfAborted(); return fileFailure(error); }
    }),
  ],
})); }

export const directoryContext = defineResourceContext(Directory, async directory => {
  const file = await withinDirectory(directory.path, "AGENTS.md").catch(() => null);
  const context = file && await readAgentContext(file).catch(() => null);
  return context ? [context] : [];
});

export const directorySkills = defineResourceSkills(Directory, async directory => {
  const skills = await withinDirectory(directory.path, ".agents/skills").catch(() => null);
  if (!skills) return [];
  const info = await stat(skills).catch(() => null);
  return info?.isDirectory() ? [{ directory: skills }] : [];
});
