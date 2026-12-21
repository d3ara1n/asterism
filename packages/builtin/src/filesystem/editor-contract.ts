import { z } from "zod";
import { defineCall } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const ReadDirectoryFile = defineCall(builtin.name("directory.file.read"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1) }),
  output: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("text"), text: z.string() }),
    z.strictObject({ kind: z.literal("image"), mediaType: z.string(), size: z.number().nonnegative() }),
    z.strictObject({ kind: z.literal("unsupported"), reason: z.enum(["format", "size"]), size: z.number().nonnegative() }),
    z.strictObject({ kind: z.literal("directory") }),
  ]),
});
export const ReadDirectoryGitBase = defineCall(builtin.name("directory.file.git-base"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1), scope: z.enum(["head", "index"]).optional() }),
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
  input: z.strictObject({
    message: z.string().trim().min(1).max(20_000),
    amend: z.boolean().optional(),
    stageAll: z.boolean().optional(),
  }),
  output: z.strictObject({ hash: z.string().min(1), subject: z.string() }),
});
export const ReadLastCommitMessage = defineCall(builtin.name("directory.git.last-commit-message"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.strictObject({ message: z.string().nullable() }),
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
export const CreateDirectoryEntry = defineCall(builtin.name("directory.entry.create"), {
  scope: "object",
  input: z.strictObject({
    parentPath: z.string().max(4096),
    name: z.string().trim().min(1).max(1024),
    kind: z.enum(["file", "directory"]),
  }),
  output: z.strictObject({ path: z.string().min(1), kind: z.enum(["file", "directory"]) }),
});
export const DeleteDirectoryEntry = defineCall(builtin.name("directory.entry.delete"), {
  scope: "object",
  input: z.strictObject({ path: z.string().min(1).max(4096) }),
  output: z.strictObject({ path: z.string().min(1) }),
});
export const SearchDirectoryPaths = defineCall(builtin.name("directory.paths.search"), {
  scope: "object",
  input: z.strictObject({ query: z.string().trim().min(1).max(512), limit: z.number().int().min(1).max(500).optional() }),
  output: z.strictObject({ paths: z.array(z.string()), limited: z.boolean() }),
});

const gitWorktreeEntrySchema = z.strictObject({
  path: z.string(),
  head: z.string().nullable(),
  branch: z.string().nullable(),
  detached: z.boolean(),
  bare: z.boolean(),
  locked: z.boolean(),
  prunable: z.boolean(),
  isMain: z.boolean(),
  isCurrent: z.boolean(),
  mountedResourceId: z.string().nullable(),
});
const gitBranchEntrySchema = z.strictObject({
  name: z.string(),
  current: z.boolean(),
  head: z.string(),
  upstream: z.string().nullable(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
});
export const ReadDirectoryGitDetails = defineCall(builtin.name("directory.git.details"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.strictObject({
    repoRoot: z.string(),
    currentWorktree: z.string(),
    currentBranch: z.string().nullable(),
    head: z.string().nullable(),
    linkedWorktree: z.boolean(),
    ahead: z.number().int().nonnegative(),
    behind: z.number().int().nonnegative(),
    upstream: z.string().nullable(),
    worktrees: z.array(gitWorktreeEntrySchema),
    branches: z.array(gitBranchEntrySchema),
  }).nullable(),
});
export type DirectoryGitDetailsOutput = NonNullable<z.infer<typeof ReadDirectoryGitDetails.output>>;

export const CheckoutDirectoryBranch = defineCall(builtin.name("directory.git.checkout"), {
  scope: "object",
  input: z.strictObject({
    branch: z.string().trim().min(1).max(256),
    create: z.boolean().optional(),
    startPoint: z.string().trim().min(1).max(256).optional(),
  }),
  output: z.strictObject({ branch: z.string() }),
});
export const CreateDirectoryWorktree = defineCall(builtin.name("directory.git.worktree.create"), {
  scope: "object",
  input: z.strictObject({
    branch: z.string().trim().min(1).max(256).optional(),
    path: z.string().trim().min(1).max(4096).optional(),
    baseRef: z.string().trim().min(1).max(256).optional(),
    detach: z.boolean().optional(),
    mount: z.boolean().optional(),
  }),
  output: z.strictObject({
    path: z.string(),
    branch: z.string().nullable(),
    title: z.string(),
    mountedResourceId: z.string().nullable(),
  }),
});
export const MountDirectoryWorktree = defineCall(builtin.name("directory.git.worktree.mount"), {
  scope: "object",
  input: z.strictObject({
    path: z.string().trim().min(1).max(4096),
    title: z.string().trim().min(1).max(160).optional(),
  }),
  output: z.strictObject({ resourceId: z.string(), alreadyMounted: z.boolean() }),
});
export const RemoveDirectoryWorktree = defineCall(builtin.name("directory.git.worktree.remove"), {
  scope: "object",
  input: z.strictObject({
    path: z.string().trim().min(1).max(4096),
    force: z.boolean().optional(),
    deleteBranch: z.boolean().optional(),
  }),
  output: z.strictObject({
    path: z.string(),
    branchDeleted: z.boolean(),
    branchError: z.string().optional(),
  }),
});
export const PruneDirectoryWorktrees = defineCall(builtin.name("directory.git.worktree.prune"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.null(),
});

/** Describe a selected host path and identify regular files available for delivery. */
export const ResolveDirectoryLocation = defineCall(builtin.name("directory.location.resolve"), {
  scope: "object",
  input: z.strictObject({ path: z.string() }),
  output: z.strictObject({ path: z.string(), directory: z.boolean(), filename: z.string().optional() }),
});
