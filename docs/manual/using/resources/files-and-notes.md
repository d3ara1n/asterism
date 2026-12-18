# Work with directories and notes

Directory and Note resources both hold working material, but they serve different purposes. A Directory connects the workbench to files on the machine. A Note keeps editable text inside the session. Choose according to where the material should live and who needs to use it, rather than treating both as interchangeable text attachments.

## Directory: work on the actual files

A Directory is useful for a project, evidence collection, or deliverable that should remain usable outside Asterism. Its operations reach the actual filesystem. Two Directory resources pointing at the same location reach the same files, even when their cards appear in different sessions. A separate card or history branch is not a separate working copy; use separate filesystem copies or Git worktrees when the work needs isolation.

The root gives file operations their scope and commands their initial working directory. It does not confine local programs to that directory or change the operating-system user's capabilities. A narrower root can make a task easier to understand without making a shell into a sandbox.

Sharing a Directory lets participants work on the same current files; it does not copy those files into every Agent's context or establish an editing order. An Agent may still need to read material changed by another participant. Decide who owns overlapping edits when parallel work touches the same output.

### Authenticate a command

For a direct interactive Directory command on macOS or Linux, `sudo -A` can ask for a password in the desktop app even though the shell has no terminal. The prompt appears above the calling Agent's composer and Steps. Review the displayed shell command before answering: it is the original command, not necessarily the individual operation inside a script. Use the password field rather than sending a chat message. Collapsing the prompt keeps the request pending; cancelling it declines that request. Stopping execution cannot undo completed work.

The system decides whether authentication is needed. Ordinary `sudo` in a script may still require a terminal. If the system does not let Asterism verify the requesting process, no password prompt is offered. This can happen on Linux when information about privileged processes is restricted. The password form is not available through Web access or standalone headless execution.

Windows uses the system's own UAC prompts, not this password form. Availability and execution behavior depend on Windows and the user's Sudo for Windows configuration. Asterism does not enable it or change its mode.

### Start without a prepared project folder

An Agent can inspect a local path and list its immediate contents before a Directory is linked. This is useful when the project location is known but the working material has not yet been organized into session resources. The inspection describes the filesystem at that moment; it does not reserve a project name.

Opening an existing directory and starting a new project are different intentions. Opening binds the resource to a folder already on disk. Starting a new project creates one new folder inside an existing parent and binds it to a Directory. An occupied name is an error, so a new project does not silently reuse existing work. Adding or dropping a folder through the workbench opens the existing folder.

A new project folder belongs to the actual filesystem, not to session history. Removing its Directory resource does not delete the folder. If folder creation succeeds but the resource cannot be committed afterward, the folder can remain on disk without a corresponding card.

### A browser view is not a complete filesystem search

The file tree loads folders lazily as they are expanded. Searching in the Files view runs ripgrep across the entire directory—including unopened folders—without expanding the tree, while respecting ignore rules and stopping at a bounded result cap. It matches file paths only, not file contents; use filesystem search tools when you need content search or exhaustive results.

The open Directory browser watches for changes, but that view is not a background monitor for Agents. A browser refresh and an Agent learning about a change are different events. A refreshed file tree also does not replace an editor's unsaved draft.

### Internal previews and system applications serve different purposes

A Directory location refers to an actual file or folder. Its ability to open in a system application does not depend on whether Asterism can preview its contents. An unsupported preview format therefore does not make the file inaccessible; use the source's system-opening action when another application is better suited to it. Opening the containing folder locates a file in the system file manager, while a folder target opens that folder itself.

A Directory or Note reference can point to specific lines. A link ending in `#17` moves the cursor to the start of line 17, and `#14-34` selects from the start of line 14 through the end of line 34, ready to copy. For a Directory, if the file is already open, navigation uses the current draft, including unsaved edits; for a Note, the reference opens the Note editor island directly at that line or range. Both editors also provide **Copy as reference** to capture a line or selection link. An invalid or out-of-range line does not prevent the file or Note from opening. System applications and the file manager receive only the filesystem path for Directory entries.

System actions act on the current saved filesystem content. They neither export the editor's unsaved draft nor automatically save it. A virtual source, such as the Manual, can offer an internal view without offering system-file actions, even when its implementation stores material on disk.

### Git views and repository actions

The Changes view inspects working-tree and index differences across three scopes: **All** (`HEAD → Working tree`), **Staged** (`HEAD → Staged`), and **Unstaged** (`Staged → Working tree`). From the changes list or an open diff, you can stage, unstage, or discard individual files and hunks, and commit staged changes, stage and commit all changes, or amend the latest commit directly. When a Directory points to a subdirectory inside a larger Git repository, commit and amend actions still act on the repository as a whole (all staged changes, or all repository changes when staging and committing). Directory cards also display a compact Git footer showing the active branch (or detached `HEAD` commit) and a **Worktree** badge when the folder is a linked Git worktree, helping you distinguish parallel worktrees at a glance; inspecting a Directory shares this lightweight Git identity with Agents as well. Clicking the Git footer opens branch and worktree controls to switch branches, create or open linked worktrees as session Directory resources, or remove unused worktrees—safely unmounting any active session Directory resource pointing into a removed worktree, while refusing to remove dirty worktrees or check out a branch already active in another worktree. File listings do not wait for Git, so the browser remains usable if Git is missing or its status cannot be read.

## Note: keep shared session material

A Note suits an agreed brief, working checklist, or short piece of shared reasoning that belongs with the session rather than in a project directory. Link the note to each participant that needs it. Mentioning a note in an assignment does not make it visible, and editing it is not an automatic notification to every reader.

A Note's text follows the session timeline. Its initial text belongs to creation, and each saved edit or write records an incremental change on the active path. Rewinding or switching branches reconstructs the note's text for that point in history without losing edits on other branches. Saving a Note editor whose draft differs from the active branch—including after rewinding—records the difference onto the current branch.

## Distinguish the editor draft from saved material

File and Note editors hold a draft until it is saved. Agents operate on saved material, not on text you have only typed into an editor. Conversely, another participant can change saved material while your editor is open. For a File or Note editor with no unsaved edits, external updates sync into the buffer automatically; if you have unsaved edits, the editor preserves your draft and shows a banner so you can reload the latest text or dismiss the notice and keep editing. A File editor also displays a notice if the underlying file is deleted on disk. A later save replaces the current text rather than merging those changes.

This explains why the card, an open editor, and a previous Agent response can disagree without referring to the same version. Before saving over shared work, reconcile the draft with changes made elsewhere. Use the saved resource for current work and the recorded result for what was observed at that time.

Directory file references remain addresses into current files, not frozen attachments. If the file changes before another operation consumes the reference, that operation sees the later bytes. Preserve a stable copy when the work calls for fixed evidence rather than a live source.
