import { defineModule, implementResource, implementCreation, implementTool, implementCall, PluginApiError, type ObjectReader } from "@asterism-app/sdk/runtime";
import { CreateManual, Manual, ManualView, ManualList, ManualRead, ManualFind, ManualGrep, ManualChildren, ReadManualFile, SearchManualReferences } from "./contract.ts";
import { manualCard } from "../shared/card-appearance.ts";
import type { ManualSource } from "@asterism-app/sdk/runtime";
import { listManual, readManual, findManual, grepManual } from "./files.ts";
import { searchReferencePaths } from "../filesystem/reference-search.ts";
import { findToModel, grepToModel } from "../filesystem/search-presentation.ts";
import { listToModel } from "../filesystem/list-entries.ts";
import { readToModel } from "../shared/text.ts";
import { openManualImage, readManualChildren, readManualFile } from "./browser.ts";
import { fileFailure } from "../filesystem/file-io.ts";

function requireManual(object: ObjectReader) {
  if (object.ref.kind !== Manual.kind || !object.snapshot())
    throw new PluginApiError("unavailable", "The manual is not available on this session path.");
}

export function createManualModule(sources: () => readonly ManualSource[], applicationName: string) {
  return defineModule(() => ({
    resources: [implementResource(Manual, ManualView, {
      card: manualCard,
      async *openFile(_data, locator, { signal }) {
        const parsed = ReadManualFile.input.safeParse(locator);
        if (!parsed.success) throw new PluginApiError("invalid_argument", "A manual image locator requires a source-qualified path.");
        try { yield* openManualImage(sources(), parsed.data.path, signal); }
        catch (error) { signal.throwIfAborted(); fileFailure(error); }
      },
      template: { current: [] },
      creation: implementCreation(CreateManual, { create: () => ({ title: `${applicationName} manual`, data: {} }) }),
      project: () => ({}),
      inspect: async () => ({
        description: `The ${applicationName} manual: application guides, public package examples, and documentation exposed by loaded plugins. Paths identify sources; root searches cover all sources.`,
        sources: sources().map(source => source.path),
      }),
    })],
    calls: [
      implementCall(SearchManualReferences, ({ query }, { object, signal }) => {
        requireManual(object);
        return searchReferencePaths(sources().map(source => ({ root: source.directory, prefix: source.path })), query, signal);
      }),
      implementCall(ManualChildren, async ({ path }, { object, signal }) => {
        requireManual(object);
        try { return await readManualChildren(sources(), path, signal); }
        catch (error) { signal.throwIfAborted(); return fileFailure(error); }
      }),
      implementCall(ReadManualFile, async ({ path }, { object, signal }) => {
        requireManual(object);
        try { return await readManualFile(sources(), path, signal); }
        catch (error) { signal.throwIfAborted(); return fileFailure(error); }
      }),
    ],
    tools: [
      implementTool(ManualList, {
        call: (_data, target, _args, { signal }) => listManual(sources(), target, signal), toModel: listToModel,
      }),
      implementTool(ManualRead, {
        call: (_data, target, _args, { signal }) => readManual(sources(), target, signal),
        toModel: data => `${data.path}\n${readToModel(data)}`,
      }),
      implementTool(ManualFind, {
        call: (_data, target, args, { signal }) => findManual(sources(), target, args, signal), toModel: findToModel,
      }),
      implementTool(ManualGrep, {
        call: (_data, target, args, { signal }) => grepManual(sources(), target, args, signal), toModel: grepToModel,
      }),
    ],
  }));
}
