import { textChangeResult } from "../shared/text-report.ts";
import { parseWriteInput } from "../shared/write-input.ts";
import { noteCard } from "../shared/card-appearance.ts";
import { defineModule, implementAction, implementResource, implementCreation, implementTool, implementCall, PluginApiError, type ObjectReader, type ObjectExecutor, type CallResult } from "@asterism-app/sdk/runtime";
import { Note, CreateNote, NoteChanged, NoteView, NoteRead, NoteGrep, NoteEdit, NoteWrite, NoteReplace, ReadNoteText, SaveNoteText, SaveNoteCall, MAX_NOTE_LENGTH, type NoteState } from "./contract.ts";
import { buildNoteChange } from "./delta.ts";
import { foldNoteState, type FoldedNote } from "./timeline.ts";
import { grepText, textGrepToModel } from "../shared/text-search.ts";
import { FilesystemError } from "../filesystem/errors.ts";
import { replaceText, replaceToModel } from "../shared/replace.ts";
import { TextError, readText, readToModel, editText, textChange, writeToModel, editToModel } from "../shared/text.ts";

function baseStateOf(object: ObjectReader): NoteState | null {
  const resource = object.snapshot();
  if (!resource) throw new PluginApiError("unavailable", "The note is not available on this session path.");
  const parsed = Note.stateSchema.safeParse(resource.data);
  return parsed.success ? parsed.data : null;
}
function currentState(data: NoteState, object: ObjectReader): FoldedNote | null {
  return foldNoteState(data.text, object.session.snapshot(), object.ref.id);
}
function requireState(data: NoteState, object: ObjectReader): FoldedNote {
  const state = currentState(data, object);
  if (state === null) throw new TextError("note_unavailable", "This note's current content is unavailable.");
  return state;
}
function titleOf(object: ObjectReader): string {
  const resource = object.snapshot();
  if (!resource) throw new PluginApiError("unavailable", "The note is not available on this session path.");
  return resource.title;
}
function validateNoteText(text: string): void {
  if (text.length > MAX_NOTE_LENGTH) throw new TextError("note_too_large", `Note content exceeds ${MAX_NOTE_LENGTH} UTF-16 code units.`);
}
/** Single write entry for all note mutations: diffs against the current timeline state and appends a delta or snapshot. */
function saveNote(data: NoteState, object: ObjectExecutor, nextText: string): boolean {
  validateNoteText(nextText);
  const current = requireState(data, object);
  if (current.text === nextText) return false;
  const change = buildNoteChange(current.text, nextText, current.deltaChain);
  object.commit(writer => { writer.append(NoteChanged, change); });
  return true;
}
function mutationFailure(error: unknown, signal: AbortSignal, operation: string): CallResult<never> {
  if (error instanceof TextError) return error.outcome();
  if (signal.aborted) return { kind: "cancelled", message: `${operation} was cancelled before saving.` };
  throw error;
}

/** Notes store their creation text in ResourceCreated and append progressive delta/snapshot records along the timeline. */
export default defineModule(plugin => ({
  resources: [implementResource(Note, NoteView, {
    guidelines: [
      "Linked Agents share the saved text on the current session timeline. Edits change that text without notifying readers. Unsaved editor drafts are separate.",
    ],
    card: noteCard,
    records: [NoteChanged],
    template: {
      current: [],
      capture: (data, object) => {
        try {
          return { text: requireState(data, object).text };
        } catch (error) {
          if (error instanceof TextError) throw new PluginApiError("unavailable", error.message, error.code);
          throw error;
        }
      },
    },
    creation: implementCreation(CreateNote, {
      create({ title, content }) {
        return { title, data: { text: content } };
      },
    }),
    project: (data, object) => ({ text: currentState(data, object)?.text ?? null }),
    async inspect(data, object) {
      const state = currentState(data, object);
      return { type: Note.kind, title: titleOf(object), available: state !== null,
        length: state?.text.length ?? null, maxLength: MAX_NOTE_LENGTH,
        reference: "Append #<line> or #<start>-<end> to resource:<resource_id>/ to open the editor at one-based lines." };
    },
    actions: [
      implementAction(SaveNoteText, {
        async execute({ text }, object, signal) {
          signal.throwIfAborted();
          const base = baseStateOf(object);
          if (!base) throw new PluginApiError("unavailable", "This note's current content is unavailable.");
          try { saveNote(base, object, text); }
          catch (error) {
            if (error instanceof TextError) throw new PluginApiError("rejected", error.message, error.code);
            throw error;
          }
        },
      }),
    ],
  })],
  calls: [
    implementCall(ReadNoteText, async (_input, { object }) => {
      const note = plugin.object(object.ref.sessionId, Note, object.ref.id);
      const base = baseStateOf(note);
      if (!base) throw new PluginApiError("unavailable", "This note's current content is unavailable.");
      const state = currentState(base, note);
      if (state === null) throw new PluginApiError("unavailable", "This note's current content is unavailable.");
      return { title: titleOf(note), text: state.text };
    }),
    implementCall(SaveNoteCall, async ({ text }, { object, signal }) => {
      await plugin.session(object.ref.sessionId).invoke(SaveNoteText, object.ref, { text }, { signal });
      return null;
    }),
  ],
  tools: [
    implementTool(NoteRead, {
      async call(data, target, _args, { object, signal }) {
        try {
          signal.throwIfAborted();
          return { kind: "succeeded", data: readText(requireState(data, object).text, target?.anchored !== false, {
            offset: target?.offset, limit: target?.limit ?? 1000, maxBytes: 64 * 1024,
          }) };
        } catch (error) { if (error instanceof TextError) return error.outcome(); throw error; }
      },
      toModel: readToModel,
    }),
    implementTool(NoteGrep, {
      async call(data, target, args, { object, signal }) {
        try {
          signal.throwIfAborted();
          return { kind: "succeeded", data: await grepText(requireState(data, object).text, args, target?.anchored !== false, signal) };
        } catch (error) {
          if (signal.aborted) return { kind: "cancelled", message: "Note search was cancelled." };
          if (error instanceof TextError) return error.outcome();
          if (error instanceof FilesystemError) return error.outcome;
          throw error;
        }
      },
      toModel: textGrepToModel,
    }),
    implementTool(NoteEdit, {
      async call(data, _target, args, { object, signal }) {
        try {
          signal.throwIfAborted();
          const before = requireState(data, object).text;
          const edited = editText(before, args.edits);
          validateNoteText(edited.text);
          const result = textChangeResult(textChange(before, edited.text, titleOf(object), edited.touchedLines), "", before, edited.text);
          signal.throwIfAborted();
          saveNote(data, object, edited.text);
          return result;
        } catch (error) { return mutationFailure(error, signal, "Note editing"); }
      },
      toModel: editToModel,
    }),
    implementTool(NoteReplace, {
      async call(data, _target, args, { object, signal }) {
        try {
          signal.throwIfAborted();
          const before = requireState(data, object).text;
          const replaced = replaceText(before, args);
          validateNoteText(replaced.text);
          const result = textChangeResult({ matches: replaced.matches, ...textChange(before, replaced.text, titleOf(object), "diff") },
            "", before, replaced.text);
          signal.throwIfAborted();
          if (result.data.changed) saveNote(data, object, replaced.text);
          return result;
        } catch (error) { return mutationFailure(error, signal, "Note replacement"); }
      },
      toModel: replaceToModel,
    }),
    implementTool(NoteWrite, {
      async call(data, text, { object, signal }) {
        const input = parseWriteInput(text);
        if (!input || input.path !== undefined || input.id !== undefined) return { kind: "rejected", error: {
          code: "invalid_arguments", message: "Note input must start with a -- line ending in LF or CRLF.",
        } };
        const { content } = input;
        try {
          signal.throwIfAborted();
          validateNoteText(content);
          const before = requireState(data, object).text;
          const result = textChangeResult(textChange(before, content, titleOf(object)), "", before, content);
          signal.throwIfAborted();
          if (result.data.changed) saveNote(data, object, content);
          return result;
        } catch (error) { return mutationFailure(error, signal, "Note writing"); }
      },
      toModel: writeToModel,
    }),
  ],
}));
