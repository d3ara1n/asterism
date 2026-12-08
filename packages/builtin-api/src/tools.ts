import { z } from "zod";
import { defineTool, fileRefSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "./identity.ts";
import { editOperationSchema } from "./text.ts";

/**
 * Public resource tools: declarations specify only parameters and semantics; each resource implementation declares what target selects and what results contain.
 * Third-party resources can implement the same declaration, letting models operate on different resources through the same tool name.
 */
export const List = defineTool({
  id: builtin.name("tool.list"),
  name: "list",
  description: "List the entries in a container to discover its contents and entry types.",
  guidelines: [
    "target selects a container according to the resource implementation's schema. args is an empty object.",
    "The result describes immediate entries and includes a truncation indicator.",
  ],
  argsSchema: z.strictObject({}).describe("Empty parameter object."),
});

export const Metadata = defineTool({
  id: builtin.name("tool.metadata"),
  name: "metadata",
  description: "Read metadata for the selected target.",
  guidelines: [
    "target selects an entry according to the resource implementation's schema. args is an empty object.",
    "The resource implementation defines the metadata fields and their meaning.",
  ],
  argsSchema: z.strictObject({}).describe("Empty parameter object."),
});

export const Read = defineTool({
  id: builtin.name("tool.read"),
  name: "read",
  description: "Read UTF-8 text content as numbered lines. Where supported, lines carry per-line content hashes by default (LINE#HASH│content) for hashline-verified editing.",
  guidelines: [
    "target selects the content, range, and reading view according to the resource implementation's schema.",
    "The result reports positions and a continuation point where the implementation supports ranges.",
  ],
  argsSchema: z.strictObject({}).describe("Empty parameter object. Content selection, range, and reading view belong to target."),
});

export const Edit = defineTool({
  id: builtin.name("tool.edit"),
  name: "edit",
  description: "Edit selected lines in existing text using hashline operations. LINE#HASH anchors come from the latest read, grep, edit, or replace result.",
  guidelines: [
    "args.edits can group several changes to the same target in one call. Every operation uses coordinates from the same pre-edit text. Copy anchor and end line numbers and hashes from the latest anchored tool output.",
    "A successful edit returns updated anchors for subsequent edits. Pre-edit anchors below an insertion or deletion may be stale even if the line content did not change.",
    "The batch commits only if all anchors and ranges validate. Replace/delete ranges cannot share original lines. Insertions can share range boundaries but cannot fall inside a replaced or deleted range. Insertions at the same gap follow array order.",
  ],
  argsSchema: z.strictObject({
    edits: z.array(editOperationSchema).min(1).max(500).describe("One to 500 operations on the same pre-edit text."),
  }).describe("A complete batch of line-based edit operations. The target is selected separately."),
});

export const Write = defineTool({
  id: builtin.name("tool.write"),
  name: "write",
  description: "Write complete text to a target.",
  guidelines: [
    "Use write only for new targets or complete rewrites.",
    "args.content is the complete desired text, including line endings and final newline.",
    "target selects the destination according to the resource implementation's schema, which states whether missing targets are created.",
    "An existing target is overwritten. Success returns a brief confirmation and change statistics.",
  ],
  argsSchema: z.strictObject({
    content: z.string().describe("The complete new UTF-8 text. Empty content clears the target."),
  }).describe("Full replacement text. The implementation specifies its content size limit."),
});
export const Save = defineTool({
  id: builtin.name("tool.save"), name: "save",
  description: "Save the bytes of a referenced file to a target.",
  guidelines: ["The resource implementation defines destination paths and replacement behavior."],
  argsSchema: z.strictObject({ ref: fileRefSchema }).describe("The source file reference. The target selects the destination."),
});

export const Replace = defineTool({
  id: builtin.name("tool.replace"),
  name: "replace",
  description: "Replace occurrences of text or a regular expression in an existing target.",
  guidelines: [
    "target selects existing editable text. Matching covers the entire content, including line breaks, and does not verify edit anchors.",
    "Literal mode matches find as text and inserts replace verbatim. Regex mode uses JavaScript regular expressions and replacement syntax.",
    "All non-overlapping matches are replaced. flags applies in both modes; global matching is always enabled.",
    "When expectedMatches is supplied, the total match count must equal expectedMatches or the operation is rejected without changing the target. Omitting expectedMatches replaces all matches.",
    "No matches returns an error without changing the target. Matches that produce identical content succeed without writing.",
    "The receipt reports the match count and updated anchors for subsequent edits.",
  ],
  argsSchema: z.strictObject({
    find: z.string().min(1).describe("Non-empty text to find, or a JavaScript regular expression source when regex is true."),
    replace: z.string().describe("Replacement text; empty text deletes matches. Regex mode supports $$, $&, $1 through $99, $<name>, $` and $'. Literal mode preserves these sequences."),
    regex: z.boolean().optional().describe("Interpret find as a JavaScript (ECMAScript) regular expression source, without / delimiters. Supports lookaround, pattern backreferences, and named capture groups. Matching covers the entire target; flags controls matching options. Defaults to false (literal text)."),
    flags: z.string().regex(/^[gimsuv]*$/).optional().describe("Matching flags: i ignores case, m gives line anchors, s lets dot match line breaks, and u or v enables Unicode matching. g is implicit. Defaults to no additional flags."),
    expectedMatches: z.number().int().positive().optional().describe("Optional expected total match count. When supplied, any other match count rejects the replacement without modifying the target."),
  }).describe("Search pattern, replacement text, and optional matching mode, flags, and match-count check."),
});
export type ReplaceArgs = z.infer<typeof Replace.argsSchema>;

export const Delete = defineTool({
  id: builtin.name("tool.delete"),
  name: "delete",
  description: "Delete a selected entry from a resource.",
  guidelines: [
    "target selects the entry and deletion scope according to the resource implementation's schema. args is an empty object.",
    "The resource implementation defines supported entry types, recursive handling, and error behavior.",
  ],
  argsSchema: z.strictObject({}).describe("Empty parameter object. Selection belongs to target."),
});

const transferArgsSchema = z.strictObject({
  overwrite: z.boolean().optional().describe("Replace an existing destination when true; defaults to false."),
});

export const Move = defineTool({
  id: builtin.name("tool.move"),
  name: "move",
  description: "Move or rename a selected source to a destination within a resource.",
  guidelines: [
    "target selects the source and destination according to the resource implementation's schema.",
    "args.overwrite controls whether an existing destination may be replaced; defaults to false.",
    "The resource implementation defines destination creation, conflict handling, and supported entry types.",
  ],
  argsSchema: transferArgsSchema.describe("Move options. Source and destination selection belong to target."),
});
export type MoveArgs = z.infer<typeof Move.argsSchema>;

export const Copy = defineTool({
  id: builtin.name("tool.copy"),
  name: "copy",
  description: "Copy a selected source to a destination within a resource.",
  guidelines: [
    "target selects the source and destination according to the resource implementation's schema.",
    "args.overwrite controls whether an existing destination may be replaced; defaults to false.",
    "The resource implementation defines destination creation, conflict handling, and supported entry types.",
  ],
  argsSchema: transferArgsSchema.describe("Copy options. Source and destination selection belong to target."),
});
export type CopyArgs = z.infer<typeof Copy.argsSchema>;

export const See = defineTool({
  id: builtin.name("tool.see"),
  name: "see",
  description: "Inspect an image target by attaching it as a file part in the tool result.",
  guidelines: [
    "target selects the image according to the resource implementation's schema. args is an empty object.",
    "The result attaches visual content as a model file part (available through files(result) in resource_script) rather than text lines.",
  ],
  argsSchema: z.strictObject({}).describe("Empty parameter object."),
});

export const Wait = defineTool({
  id: builtin.name("tool.wait"),
  name: "wait",
  description: "Wait until a resource reaches its resting state, with an optional timeout.",
  guidelines: [
    "The resource implementation defines its resting state. A resource already at rest returns immediately.",
    "Normally omit timeout and wait for completion or cancellation. Specify it only when the task has an explicit time limit.",
    "Timeout or cancellation ends only the wait; the resource continues its own work. The result reports the observed state.",
  ],
  argsSchema: z.strictObject({
    timeout: z.number().positive().max(2147483).optional().describe("Optional maximum wait in seconds; omitted means no timeout."),
  }).describe("Wait with an optional time limit."),
});
