import { z } from "zod";
import { defineImplementation, defineCreation, defineCall, defineChannel, contentRefSchema, fileRefSchema } from "@asterism-app/sdk/contracts";
import { builtin, List, Metadata, Read, Edit, Write, Save, Replace, Delete, Move, Copy, See, textReadSchema, textReadTargetSchema, textChangeSchema, textReplaceSchema } from "@asterism-app/builtin-api/contracts";

export const Directory = builtin.resource("directory", z.object({ path: z.string() }));
export const CreateDirectory = defineCreation(Directory, { id: builtin.name("directory.create"),
  schema: z.strictObject({
    path: z.string().min(1).max(4096).describe("Absolute directory path or current-user home shorthand (~ or ~/path)."),
    mode: z.enum(["existing", "new"]).default("existing").describe("existing opens an existing directory. new creates only the target directory; its parent must exist and any existing target is an error. Defaults to existing."),
    title: z.string().trim().min(1).max(160).optional().describe("Display name; defaults to the directory name."),
  }).describe("Open an existing directory or create a new project directory and bind it to a Directory resource."),
});
export const ReadDirectoryDefaults = defineCall(builtin.name("directory.defaults"), {
  scope: "plugin", input: z.strictObject({}), output: z.strictObject({ path: z.string() }),
});
export const DirectoryView = builtin.data("directory.card", z.strictObject({ path: z.string() }));
export const DirectoryList = defineImplementation({
  ...builtin.data("directory.list", z.strictObject({
    path: z.string().describe("The listed directory path relative to the resource root; '.' denotes the root."),
    entries: z.array(z.strictObject({
      name: z.string().describe("Entry name within the listed directory."),
      type: z.enum(["directory", "file", "other"]).describe("The entry type; symbolic links and other special entries are reported as other."),
      ref: fileRefSchema.optional().describe("FileRef for this regular file. Listing does not read file bytes."),
    })).describe("Up to 500 direct entries."),
    truncated: z.boolean().describe("True when the directory contains more than 500 entries and the listing is incomplete."),
  }).describe("A directory listing with its relative path, entry types and truncation status.")),
  resource: Directory, tool: List,
  targetSchema: z.union([
    z.null().describe("Select the directory resource root."),
    z.strictObject({
      path: z.string().min(1).max(4096).describe("Directory path relative to the resource root; absolute paths and paths resolving outside the root are rejected."),
    }),
  ]).describe("Null selects the resource root; path selects a subdirectory. Symbolic links must resolve inside the resource root."),
  effect: "read", execution: "parallel",
});

export const DirectoryMetadata = defineImplementation({
  ...builtin.data("directory.metadata", z.strictObject({
    path: z.string().describe("The queried path relative to the resource root; '.' denotes the root."),
    type: z.enum(["file", "directory", "other"]).describe("The resolved target type. Symbolic links report their target's type."),
    size: z.number().int().nonnegative().nullable().describe("Size in bytes for a regular file; null for directories and other entry types."),
    modifiedAt: z.iso.datetime().describe("Last modification time as a UTC ISO 8601 string."),
  }).describe("Filesystem metadata with the same fields and meanings on every platform.")),
  resource: Directory, tool: Metadata,
  targetSchema: z.strictObject({
    path: z.string().min(1).max(4096).describe("File or directory path relative to the resource root; '.' selects the root. Absolute paths and paths resolving outside the root are rejected. Symbolic links are followed within the root; missing targets and broken links return path_not_found."),
  }).describe("Select one filesystem entry by path; '.' selects the resource root."),
  effect: "read", execution: "parallel",
});

export const filePath = z.string().min(1).max(4096).describe("File path relative to the linked directory root. Absolute paths and targets escaping the root through .. or symlinks are rejected.");
const fileTarget = z.strictObject({ path: filePath })
  .describe("Select one existing UTF-8 text file by path. Content operations are limited to 8 MiB.");
export const directoryReadTargetSchema = textReadTargetSchema.extend({
  path: filePath,
}).describe("Select one UTF-8 text file, its line range, and reading view, using path, offset, limit, and anchored. Non-text and binary files (including images) are rejected; nextOffset marks the start of remaining lines.");
export const DirectoryRead = defineImplementation({
  ...builtin.data("directory.read", textReadSchema.extend({ path: filePath })
    .describe("Complete selected file lines with absolute line numbers, optional hashes, final-newline state and the next unread line.")),
  resource: Directory, tool: Read,
  targetSchema: directoryReadTargetSchema,
  effect: "read", execution: "parallel",
});
export const DirectoryEdit = defineImplementation({
  ...builtin.data("directory.edit", textChangeSchema.extend({ path: filePath })
    .describe("The actual committed file diff and fresh edit anchors. The full resulting file is limited to 8 MiB.")),
  resource: Directory, tool: Edit, targetSchema: fileTarget, effect: "write", execution: "sequential",
});
export const DirectoryWrite = defineImplementation({
  ...builtin.data("directory.write", textChangeSchema.extend({
    path: filePath,
    created: z.boolean().describe("True when this call created the target file; false when it already existed."),
  }).describe("The written file's actual diff and creation status, with an empty anchors array. Full content is limited to 8 MiB.")),
  resource: Directory, tool: Write, effect: "write", execution: "sequential",
  inputGuidelines: ["Start with path <relative path> on its own line, unquoted even with spaces. Paths have at most 4096 characters and resolve within the linked root, including through symbolic links.",
    "Missing parents are created. Existing targets must be UTF-8 text files. The file size limit is 8 MiB."],
});
export const DirectorySave = defineImplementation({
  ...builtin.data("directory.save", z.strictObject({ path: filePath, size: z.number().int().nonnegative(), ref: fileRefSchema })
    .describe("The saved path, byte count, and a FileRef provided by this directory.")),
  resource: Directory, tool: Save,
  targetSchema: z.strictObject({ path: filePath }).describe("Destination file. Missing parent directories are created; an existing file is replaced after the source is fully read."),
  effect: "write", execution: "sequential",
});
export const DirectoryReplace = defineImplementation({
  ...builtin.data("directory.replace", textReplaceSchema.extend({ path: filePath })
    .describe("Match count, actual committed file diff, and fresh anchors. The full resulting file is limited to 8 MiB.")),
  resource: Directory, tool: Replace, targetSchema: fileTarget, effect: "write", execution: "sequential",
});
const entryPath = z.string().min(1).max(4096).describe("File, directory, or symbolic link path relative to the linked directory root. Absolute paths and targets escaping the root through .. or parent symlinks are rejected.");
export const directoryEntryKindSchema = z.enum(["file", "directory", "symlink", "other"]);
export type DirectoryEntryKind = z.infer<typeof directoryEntryKindSchema>;

export const DirectoryDelete = defineImplementation({
  ...builtin.data("directory.delete", z.strictObject({
    path: entryPath.describe("Deleted entry path relative to the resource root."),
    type: directoryEntryKindSchema.describe("The deleted entry type."),
  }).describe("The deleted relative path and its entry type.")),
  resource: Directory, tool: Delete,
  targetSchema: z.strictObject({
    path: entryPath,
    recursive: z.boolean().optional().describe("Delete a non-empty directory and its descendants when true; defaults to false, which removes files, symbolic links, and empty directories only. Symbolic links are removed as links without following them."),
  }).describe("Select one entry to delete within the directory resource. The resource root itself cannot be deleted."),
  effect: "write", execution: "sequential",
});

export const DirectoryMove = defineImplementation({
  ...builtin.data("directory.move", z.strictObject({
    from: entryPath.describe("Original source path relative to the resource root."),
    to: entryPath.describe("Final destination path relative to the resource root."),
    type: directoryEntryKindSchema.describe("The moved entry type."),
    overwrote: z.boolean().describe("True when an existing destination entry was replaced."),
  }).describe("The moved entry's original and final paths, entry type, and whether an existing destination was replaced.")),
  resource: Directory, tool: Move,
  targetSchema: z.strictObject({
    from: entryPath.describe("Existing source entry path relative to the linked directory root. The resource root itself cannot be moved."),
    to: entryPath.describe("Destination path relative to the linked directory root. Missing parent directories inside the root are created automatically."),
  }).describe("Select the source and destination paths within the directory resource. Symbolic links are moved as links without following them."),
  effect: "write", execution: "sequential",
});

export const DirectoryCopy = defineImplementation({
  ...builtin.data("directory.copy", z.strictObject({
    from: entryPath.describe("Source path relative to the resource root."),
    to: entryPath.describe("Created or replaced destination path relative to the resource root."),
    type: directoryEntryKindSchema.describe("The copied entry type."),
    overwrote: z.boolean().describe("True when an existing destination entry was replaced."),
  }).describe("The copied entry's source and destination paths, entry type, and whether an existing destination was replaced.")),
  resource: Directory, tool: Copy,
  targetSchema: z.strictObject({
    from: entryPath.describe("Existing source entry path relative to the linked directory root. The resource root itself cannot be copied."),
    to: entryPath.describe("Destination path relative to the linked directory root. Missing parent directories inside the root are created automatically."),
  }).describe("Select the source and destination paths within the directory resource. Directories are copied recursively; symbolic links are copied as links without following them."),
  effect: "write", execution: "sequential",
});

export const DirectorySee = defineImplementation({
  ...builtin.data("directory.see", z.strictObject({
    path: filePath, mediaType: z.string().describe("The returned image's MIME type."),
    size: z.number().int().nonnegative().describe("Image size in bytes."),
    image: contentRefSchema.describe("Immutable content captured when the image was viewed."),
  }).describe("The viewed image, attached to the result for the model.")),
  resource: Directory, tool: See,
  targetSchema: z.strictObject({ path: filePath }).describe("Select one PNG, JPEG, GIF or WebP image by path. The source can be up to 32 MiB. The result must fit 8 MiB after optimization. Animations keep their original encoding."),
  effect: "read", execution: "parallel",
});

/** Card browsing reads one directory level at a time; `path` is relative to the resource root with '.' for the root. */
export const treeChildrenInput = z.strictObject({ path: z.string().min(1).max(4096) });
export const treeChildrenOutput = z.strictObject({
  entries: z.array(z.strictObject({ name: z.string(), directory: z.boolean() })),
});
export const DirectoryChildren = defineCall(builtin.name("directory.children"), {
  scope: "object", input: treeChildrenInput, output: treeChildrenOutput,
});
export type GitChangeStatus = "added" | "deleted" | "modified" | "renamed" | "untracked";
export type GitChange = {
  path: string;
  oldPath?: string;
  status: GitChangeStatus;
  staged?: Exclude<GitChangeStatus, "untracked"> | null;
  unstaged?: GitChangeStatus | null;
};
/** Paths are relative to the resource root; untracked directory summaries end in '/'. */
export type GitSummary = {
  files: GitChange[];
  added: number;
  removed: number;
  /** Current branch name, or null when HEAD is detached. */
  branch?: string | null;
  /** Short HEAD commit hash, or null on an unborn branch. */
  head?: string | null;
  /** True when the checkout is a linked Git worktree rather than the primary worktree. */
  linkedWorktree?: boolean;
  scoped?: boolean;
};

/** A view owns file invalidations and a Git snapshot independently of directory listing reads. */
export type DirectoryWatchEvent =
  | { type: "filesChanged"; parents: string[] }
  | { type: "watchError" }
  | { type: "watchReady" }
  | { type: "gitReading" }
  | { type: "gitStatus"; summary: GitSummary | null }
  | { type: "gitError" };
export const DirectoryWatch = defineChannel<{ type: "refresh" }, DirectoryWatchEvent>(builtin.name("directory.watch"));
