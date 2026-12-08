import { z } from "zod";
import { defineCall } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const ReadDirectoryFile = defineCall(builtin.name("directory.file.read"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1) }),
  output: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("text"), text: z.string() }),
    z.strictObject({ kind: z.literal("image"), mediaType: z.string(), base64: z.string() }),
    z.strictObject({ kind: z.literal("unsupported"), reason: z.enum(["format", "size"]), size: z.number().nonnegative() }),
    z.strictObject({ kind: z.literal("directory") }),
  ]),
});
export const ReadDirectoryGitBase = defineCall(builtin.name("directory.file.git-base"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1) }),
  output: z.strictObject({ text: z.string().nullable() }),
});
export const diffScopeSchema = z.enum(["all", "staged", "unstaged"]);
export const ReadDirectoryDiff = defineCall(builtin.name("directory.file.diff"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1), scope: diffScopeSchema.optional() }),
  output: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("patch"), patch: z.string() }),
    z.strictObject({ kind: z.literal("binary") }),
    z.strictObject({ kind: z.literal("empty") }),
  ]),
});
const gitPathsInput = z.strictObject({ paths: z.array(z.string().min(1)).max(500).optional() });
export const StageDirectoryChanges = defineCall(builtin.name("directory.git.stage"), {
  scope: "object",
  input: gitPathsInput,
  output: z.null(),
});
export const UnstageDirectoryChanges = defineCall(builtin.name("directory.git.unstage"), {
  scope: "object",
  input: gitPathsInput,
  output: z.null(),
});
export const DiscardDirectoryChanges = defineCall(builtin.name("directory.git.discard"), {
  scope: "object",
  input: gitPathsInput,
  output: z.null(),
});
export const ApplyDirectoryHunk = defineCall(builtin.name("directory.git.apply-hunk"), {
  scope: "object",
  input: z.strictObject({
    path: z.string().min(1),
    scope: z.enum(["staged", "unstaged"]),
    action: z.enum(["stage", "unstage", "discard"]),
    hunkIndex: z.number().int().nonnegative(),
  }),
  output: z.null(),
});
export const CommitDirectoryChanges = defineCall(builtin.name("directory.git.commit"), {
  scope: "object",
  input: z.strictObject({ message: z.string().trim().min(1).max(20_000) }),
  output: z.strictObject({ hash: z.string().min(1), subject: z.string() }),
});
export const SaveDirectoryText = defineCall(builtin.name("directory.editor.save"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1), text: z.string() }),
  output: z.null(),
});
export const RenameDirectoryEntry = defineCall(builtin.name("directory.entry.rename"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1), name: z.string().min(1) }),
  output: z.strictObject({ path: z.string().min(1) }),
});

/** Describe a selected host path and identify regular files available for delivery. */
export const ResolveDirectoryLocation = defineCall(builtin.name("directory.location.resolve"), {
  scope: "object",
  input: z.strictObject({ path: z.string() }),
  output: z.strictObject({ path: z.string(), directory: z.boolean(), filename: z.string().optional() }),
});
