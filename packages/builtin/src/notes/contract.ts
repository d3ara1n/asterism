import { z } from "zod";
import { defineAction, defineCall, defineCreation, defineImplementation, defineRecord } from "@asterism-app/sdk/contracts";
import { builtin, Read, Edit, Write, Replace, Grep, textReadSchema, textReadTargetSchema, textRowSchema, textChangeSchema, textReplaceSchema } from "@asterism-app/builtin-api/contracts";
import { stopReasonSchema } from "../filesystem/search-contract.ts";

export const MAX_NOTE_LENGTH = 100_000;
export const noteTextSchema = z.string().max(MAX_NOTE_LENGTH);
export const Note = builtin.resource("note", z.strictObject({ text: noteTextSchema }));
export type NoteState = z.infer<typeof Note.stateSchema>;
export const CreateNote = defineCreation(Note, { id: builtin.name("note.create"),
  schema: z.strictObject({
    title: z.string().trim().min(1).max(160).default("Untitled note").describe("Display title for the new note."),
    content: noteTextSchema.default("").describe("Initial editable text stored in the note. Defaults to empty."),
  }).describe("Note title and initial text."),
});
export const noteDeltaOpSchema = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.string(),
]).refine(([, del, ins]) => del > 0 || ins.length > 0, "Each note delta operation must delete or insert text.");
export const NoteChanged = defineRecord(builtin.name("note.changed"), {
  preview: "detail",
  schema: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("snapshot"), text: noteTextSchema }),
    z.strictObject({ kind: z.literal("delta"), ops: z.array(noteDeltaOpSchema).min(1) }),
  ]),
});
export const NoteView = builtin.data("note.card", z.strictObject({ text: z.string().nullable() }));
export const ReadNoteText = defineCall(builtin.name("note.editor.read"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.strictObject({ title: z.string(), text: z.string() }),
});
export const SaveNoteText = defineAction(Note, {
  id: builtin.name("note.editor.save"),
  schema: z.strictObject({ text: noteTextSchema }),
});
export const SaveNoteCall = defineCall(builtin.name("note.editor.save-text"), {
  scope: "object",
  input: z.strictObject({ text: noteTextSchema }),
  output: z.null(),
});
const targetSchema = z.null().describe("Pass null to select this note's complete current text. Notes have no internal path. Content is limited to 100,000 UTF-16 code units; edits must keep the final text within that limit.");
export const NoteRead = defineImplementation({
  ...builtin.data("note.read", textReadSchema),
  resource: Note, tool: Read,
  targetSchema: textReadTargetSchema.nullable().describe("Select this note's current text, line range and reading view. Null uses defaults. nextOffset marks the start of remaining lines. Notes have no internal path."),
  effect: "read", execution: "parallel",
});
export const NoteGrep = defineImplementation({
  ...builtin.data("note.grep", z.strictObject({
    rows: z.array(textRowSchema.extend({ match: z.boolean().describe("True for a matching line, false for surrounding context.") })),
    stopReason: stopReasonSchema,
  }).describe("Matching and context lines in the current note, with absolute line numbers and optional edit anchors. Long lines are excerpted near the first match; anchors refer to complete lines.")),
  resource: Note, tool: Grep,
  targetSchema: textReadTargetSchema.pick({ anchored: true }).nullable()
    .describe("Search this note's complete current text. Null includes edit anchors by default. Notes have no internal path or file filters."),
  effect: "read", execution: "parallel",
});
export const NoteEdit = defineImplementation({
  ...builtin.data("note.edit", textChangeSchema),
  resource: Note, tool: Edit, targetSchema, effect: "write", execution: "sequential",
});
export const NoteWrite = defineImplementation({
  ...builtin.data("note.write", textChangeSchema),
  resource: Note, tool: Write, effect: "write", execution: "sequential",
  inputGuidelines: ["No parameters. The note is limited to 100,000 UTF-16 code units."],
});
export const NoteReplace = defineImplementation({
  ...builtin.data("note.replace", textReplaceSchema),
  resource: Note, tool: Replace, targetSchema, effect: "write", execution: "sequential",
});
