import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";

export const filesystemMessages = pluginNamespace("asterism.builtin").messages("en", defineMessages({
  referenceSearchHint: { id: "filesystem.references.searchHint", defaultMessage: "Type a file name or path" },
  referenceSearchLimited: { id: "filesystem.references.searchLimited", defaultMessage: "Refine the file name or path" },
  inspectPath: { id: "tools.filesystem.inspectPath", defaultMessage: "Inspect path" },
  inspectKindDirectory: { id: "tools.filesystem.inspectPath.directory", defaultMessage: "Directory" },
  inspectKindFile: { id: "tools.filesystem.inspectPath.file", defaultMessage: "File" },
  inspectKindOther: { id: "tools.filesystem.inspectPath.other", defaultMessage: "Special entry" },
  inspectMissing: { id: "tools.filesystem.inspectPath.missing", defaultMessage: "This path does not exist" },
  inspectModified: { id: "tools.filesystem.inspectPath.modified", defaultMessage: "Modified {time}" },
  filesView: { id: "filesystem.view.files", defaultMessage: "Files" },
  changesView: { id: "filesystem.view.changes", defaultMessage: "Changes" },
  viewLabel: { id: "filesystem.view.label", defaultMessage: "Directory view" },
  noChanges: { id: "filesystem.changes.empty", defaultMessage: "No changes" },
  notRepository: { id: "filesystem.changes.notRepository", defaultMessage: "Not a Git repository" },
  directoryWatchFailed: { id: "filesystem.watch.failed", defaultMessage: "Directory watch unavailable" },
  rename: { id: "filesystem.rename", defaultMessage: "Rename" },
  renameFailed: { id: "filesystem.rename.failed", defaultMessage: "Entry could not be renamed." },
  renameInvalidName: { id: "filesystem.rename.invalidName", defaultMessage: "Enter a valid file or folder name without path separators." },
  renameExists: { id: "filesystem.rename.exists", defaultMessage: "An entry with that name already exists." },
  treeMenuTrigger: { id: "filesystem.tree.options", defaultMessage: "Options" },
  treeRenameItem: { id: "filesystem.tree.renameItem", defaultMessage: "Rename {name}" },
  treeGitAdded: { id: "filesystem.tree.git.added", defaultMessage: "Git status: added" },
  treeGitDeleted: { id: "filesystem.tree.git.deleted", defaultMessage: "Git status: deleted" },
  treeGitIgnored: { id: "filesystem.tree.git.ignored", defaultMessage: "Git status: ignored" },
  treeGitModified: { id: "filesystem.tree.git.modified", defaultMessage: "Git status: modified" },
  treeGitRenamed: { id: "filesystem.tree.git.renamed", defaultMessage: "Git status: renamed" },
  treeGitUntracked: { id: "filesystem.tree.git.untracked", defaultMessage: "Git status: untracked" },
  treeGitContains: { id: "filesystem.tree.git.contains", defaultMessage: "Contains git status items" },
  diffOpen: { id: "filesystem.diff.open", defaultMessage: "Open Diff" },
  diffFailed: { id: "filesystem.diff.failed", defaultMessage: "Diff could not be read." },
  diffEmpty: { id: "filesystem.diff.empty", defaultMessage: "No content changes" },
  diffBinary: { id: "filesystem.diff.binary", defaultMessage: "Binary file changed" },
  diffBase: { id: "filesystem.diff.base", defaultMessage: "HEAD → Working tree" },
  diffBaseStaged: { id: "filesystem.diff.baseStaged", defaultMessage: "HEAD → Staged" },
  diffBaseUnstaged: { id: "filesystem.diff.baseUnstaged", defaultMessage: "Staged → Working tree" },
  diffScopeAll: { id: "filesystem.diff.scope.all", defaultMessage: "All" },
  diffScopeStaged: { id: "filesystem.diff.scope.staged", defaultMessage: "Staged" },
  diffScopeUnstaged: { id: "filesystem.diff.scope.unstaged", defaultMessage: "Unstaged" },
  gitStage: { id: "filesystem.git.stage", defaultMessage: "Stage" },
  gitUnstage: { id: "filesystem.git.unstage", defaultMessage: "Unstage" },
  gitDiscard: { id: "filesystem.git.discard", defaultMessage: "Discard changes" },
  gitStageAll: { id: "filesystem.git.stageAll", defaultMessage: "Stage all changes" },
  gitUnstageAll: { id: "filesystem.git.unstageAll", defaultMessage: "Unstage all changes" },
  gitStageHunk: { id: "filesystem.git.stageHunk", defaultMessage: "Stage hunk" },
  gitUnstageHunk: { id: "filesystem.git.unstageHunk", defaultMessage: "Unstage hunk" },
  gitDiscardHunk: { id: "filesystem.git.discardHunk", defaultMessage: "Discard hunk" },
  gitCommitPlaceholder: { id: "filesystem.git.commitPlaceholder", defaultMessage: "Commit message (Ctrl/Cmd+Enter)" },
  gitCommitAction: { id: "filesystem.git.commit", defaultMessage: "Commit" },
  gitCommitEmptyStaged: { id: "filesystem.git.commitEmptyStaged", defaultMessage: "Stage changes to commit" },
  gitCommitRepoScopeHint: { id: "filesystem.git.commitRepoScopeHint", defaultMessage: "Commits all staged changes in the repository." },
  gitCommitted: { id: "filesystem.git.committed", defaultMessage: "Committed {hash}: {subject}" },
  gitCommitFailed: { id: "filesystem.git.commitFailed", defaultMessage: "Changes could not be committed." },
  gitActionFailed: { id: "filesystem.git.actionFailed", defaultMessage: "Git operation failed." },
  gitDiscardTitle: { id: "filesystem.git.discardTitle", defaultMessage: "Discard changes?" },
  gitDiscardDescription: { id: "filesystem.git.discardDescription", defaultMessage: "Unstaged changes in {target} will be permanently discarded. Untracked files will be deleted." },
  gitDiscardHunkDescription: { id: "filesystem.git.discardHunkDescription", defaultMessage: "This hunk in {target} will be reverted in your working tree." },
  gitFilterAll: { id: "filesystem.git.filter.all", defaultMessage: "All" },
  gitFilterStaged: { id: "filesystem.git.filter.staged", defaultMessage: "Staged" },
  gitFilterUnstaged: { id: "filesystem.git.filter.unstaged", defaultMessage: "Unstaged" },
  gitNoStagedChanges: { id: "filesystem.git.noStagedChanges", defaultMessage: "No staged changes" },
  gitNoUnstagedChanges: { id: "filesystem.git.noUnstagedChanges", defaultMessage: "No unstaged changes" },
  directoryRefresh: {
    id: "filesystem.refresh",
    defaultMessage: "Refresh",
  },
  directorySearch: {
    id: "filesystem.filter",
    defaultMessage: "Filter files",
  },
  directoryNoMatches: {
    id: "filesystem.noMatches",
    defaultMessage: "No matching files.",
  },
  directoryReadFailed: {
    id: "filesystem.readFailed",
    defaultMessage: "The directory could not be read.",
  },
  directoryStatusFailed: {
    id: "filesystem.gitStatusFailed",
    defaultMessage: "Git status could not be read.",
  },
  directoryChanges: {
    id: "filesystem.lineChanges",
    defaultMessage: "{added, plural, one {# line added} other {# lines added}}, {removed, plural, one {# line removed} other {# lines removed}}",
  },
  directoryBrowseFailed: {
    id: "filesystem.creation.browseFailed",
    defaultMessage: "The directory picker could not be opened. Try again or enter a path.",
  },
  absolutePath: {
    id: "filesystem.absolutePath",
    defaultMessage: "Absolute path",
  },
  directoryTitlePlaceholder: {
    id: "filesystem.creation.titlePlaceholder",
    defaultMessage: "Leave empty to use the folder name",
  },
  toolDirectoryList: {
    id: "tools.filesystem.list",
    defaultMessage: "List directory",
  },
  toolDirectoryMetadata: {
    id: "tools.filesystem.metadata",
    defaultMessage: "Read metadata",
  },
  toolDirectoryFind: {
    id: "tools.filesystem.find",
    defaultMessage: "Find files",
  },
  toolDirectoryGrep: {
    id: "tools.filesystem.grep",
    defaultMessage: "Search text",
  },
  toolSearchFiles: {
    id: "tools.filesystem.search.fileCount",
    defaultMessage: "{count, plural, one {#{truncated, select, true {+} other {}} file} other {#{truncated, select, true {+} other {}} files}}",
  },
  toolSearchMatches: {
    id: "tools.filesystem.search.matchCount",
    defaultMessage: "{count, plural, one {#{truncated, select, true {+} other {}} match} other {#{truncated, select, true {+} other {}} matches}}",
  },
  toolSearchFilesOmitted: {
    id: "tools.filesystem.search.filesOmitted",
    defaultMessage: "{count, plural, one {# more file is not shown.} other {# more files are not shown.}}",
  },
  toolSearchOptionFiles: {
    id: "tools.filesystem.search.options.filesOnly",
    defaultMessage: "Files only",
  },
  toolSearchOptionCount: {
    id: "tools.filesystem.search.options.countPerFile",
    defaultMessage: "Count per file",
  },
  toolSearchOptionLiteral: {
    id: "tools.filesystem.search.options.literal",
    defaultMessage: "Literal",
  },
  toolSearchOptionIgnoreCase: {
    id: "tools.filesystem.search.options.ignoreCase",
    defaultMessage: "Ignore case",
  },
  toolSearchOptionWord: {
    id: "tools.filesystem.search.options.wholeWord",
    defaultMessage: "Whole word",
  },
  toolSearchOptionHidden: {
    id: "tools.filesystem.search.options.includeHidden",
    defaultMessage: "Include hidden",
  },
  toolSearchOptionNoIgnore: {
    id: "tools.filesystem.search.options.includeIgnored",
    defaultMessage: "Include ignored",
  },
  toolSearchOptionContext: {
    id: "tools.filesystem.search.options.contextLines",
    defaultMessage: "{count, plural, one {# context line} other {# context lines}}",
  },
  toolSearchOptionLimit: {
    id: "tools.filesystem.search.options.limit",
    defaultMessage: "Limit {count}",
  },
  toolSearchLimit: {
    id: "tools.filesystem.search.resultLimit",
    defaultMessage: "{unit, select, rows {Search stopped at the matching-line limit.} other {Search stopped at the file limit.}}",
  },
  toolSearchOutputBytes: {
    id: "tools.filesystem.search.outputByteLimit",
    defaultMessage: "Search stopped when the returned results reached the 64 KiB budget.",
  },
  toolSearchRecordBytes: {
    id: "tools.filesystem.search.recordByteLimit",
    defaultMessage: "Search stopped because a process output record exceeded 1 MiB. That record could not be decoded.",
  },
  toolSearchEmptyIncomplete: {
    id: "tools.filesystem.search.emptyIncomplete",
    defaultMessage: "No results returned; the search is incomplete.",
  },
  toolSearchNoLines: {
    id: "tools.filesystem.search.noMatchingLines",
    defaultMessage: "No matching lines.",
  },
  toolSearchFiltered: {
    id: "tools.filesystem.search.filtered",
    defaultMessage: "{filters, select, hidden {Hidden entries were skipped. Set hidden to include them.} ignored {Ignore-file rules were applied. Set noIgnore to include ignored entries.} other {Hidden entries and ignore-file rules were skipped. Set hidden or noIgnore to include them.}}",
  },
  toolDirectorySee: {
    id: "tools.filesystem.see",
    defaultMessage: "View image",
  },
  toolDirectoryDelete: {
    id: "tools.filesystem.delete",
    defaultMessage: "Delete",
  },
  toolDirectoryMove: {
    id: "tools.filesystem.move",
    defaultMessage: "Move",
  },
  toolDirectoryCopy: {
    id: "tools.filesystem.copy",
    defaultMessage: "Copy",
  },
  toolEntryCount: {
    id: "tools.filesystem.list.entryCount",
    defaultMessage: "{count, plural, one {#{truncated, select, true {+} other {}} entry} other {#{truncated, select, true {+} other {}} entries}}",
  },
  toolDirectoryEmpty: {
    id: "tools.filesystem.list.empty",
    defaultMessage: "This directory is empty.",
  },
  toolDirectoryTruncated: {
    id: "tools.filesystem.list.truncated",
    defaultMessage: "Showing the first 500 entries.",
  },
  toolDirectoryShowMore: {
    id: "tools.filesystem.list.showMore",
    defaultMessage: "Show {count} more",
  },
  browse: {
    id: "filesystem.creation.browse",
    defaultMessage: "Browse…",
  },
  directory: {
    id: "filesystem.directory.kind",
    defaultMessage: "Directory",
  },
  directoryLabel: {
    id: "filesystem.directory.creationLabel",
    defaultMessage: "Directory",
  },
  gitDetachedHead: {
    id: "filesystem.git.detachedHead",
    defaultMessage: "Detached HEAD",
  },
  gitDetachedHeadWithCommit: {
    id: "filesystem.git.detachedHeadWithCommit",
    defaultMessage: "Detached HEAD ({head})",
  },
  gitWorktreeBadge: {
    id: "filesystem.git.worktreeBadge",
    defaultMessage: "Worktree",
  },
  gitWorktreeTooltip: {
    id: "filesystem.git.worktreeTooltip",
    defaultMessage: "{branch} · Worktree",
  },
}));
