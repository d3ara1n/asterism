# Built-in resource tools

Filesystem, manual, note, shell, and terminal operations share resource dispatch while retaining domain-specific behavior. Their outcomes describe actual results and uncertain effects.

## Text operations

Directories and notes share public read, grep, edit, replace, and write contracts. Implementations supply their own targets and result data.

Text reads use absolute source line numbers. Directory and note reading targets select whether to include edit anchors, enabled by default. The shared read contract has empty operation arguments; resource implementations own content, range, and view selection. Anchored output hashes the complete line before any display shortening. A long-line excerpt identifies its actual range and full length; the anchor still refers to the full line.

Directory and note reads select a starting line and line limit, with bounded output and a continuation position. Note grep searches the current body using the same line-oriented ripgrep matching semantics as directory grep. Its results contain matching and context lines with optional edit anchors and explicit stop reasons.

Edit validates a batch against one current text value. Replace and delete ranges include both endpoints; insertion retains the anchor line. Append and prepend need no anchor. Operations use original text coordinates: range edits conflict when they consume the same original lines, and insertions conflict only when strictly inside a consumed range. Boundary insertions are allowed, and multiple insertions at the same gap follow input array order. A stale anchor or range conflict rejects the batch without writing. Suggested moved-line matches remain retry information rather than silently retargeting an edit.

Successful edits retain the actual unified diff and new anchors. Model feedback gives a summary and reusable anchors with bounded line content, rather than repeating those lines in a diff. Omission notices identify when an anchored read is needed for more content. The full diff remains available to the user.

Write creates or replaces complete text. Identical text is a no-op. Directory writes can create missing parent directories inside the root. Replace accepts an optional expected match count; when supplied, any other match count rejects the replacement without writing.

Directories also implement the shared delete, move, and copy contracts for files, symbolic links, and directories within the root. Paths resolve their parent components inside the real root without following a final symbolic link. Delete rejects non-empty directories unless target.recursive is true, and never deletes the root itself. Move and copy create missing destination parent directories inside the root, reject overwriting existing destinations unless args.overwrite is true, reject replacing a directory with a non-directory or vice versa, and allow case-only renames on case-insensitive filesystems. Directory delete, move, copy, and save emit confirmed Agent change reports for text and non-text entries; directory operations expand nested entries up to a bounded entry budget and fall back to a single directory-level unavailable report above that limit.

Filesystem text operations validate UTF-8 and their size budget. Resolve the path within the directory’s real root at operation start. Write through a same-directory temporary file and rename; replacement failure preserves the target. External concurrent writes follow actual processing order rather than revision locks.

Notes record initial text in creation data and append changes as timeline events so cursor movement restores earlier text (similarly, Project Boards fold task state from creation and change records).

## Directory search

Glob and grep are read-only resource implementations backed by packaged ripgrep. Every call searches current files; it creates no separate index.

Public search contracts own their matching parameters and result limit. Directory and manual glob and grep targets share path selection and hidden and ignore-file filtering. Grep targets additionally select file globs and content, matching-path, or per-file count views. Note targets select the anchor view for one body and have no file selection.

The manual is a separate resource with empty state and parameterless creation. It exposes list, glob, grep, and read over a virtual directory of application guides, public-package material, and directories declared by loaded plugins. The host collects those sources and exposes their current catalog through the SDK. Resource state contains neither installation paths nor captured documents. Files remain at their original locations, with installed application sources unpacked for native search. Linking and agent policy determine tool availability as for other resources.

Virtual ancestors list source directories. A source-local target resolves inside that source's real directory. Searches over virtual ancestors visit their descendant sources and share one result limit and byte budget. Globs apply within each selected physical search directory; result paths include the source prefix and can be passed directly to read. A source failure fails the search rather than presenting an incomplete search as complete. File reads use current contents; saved tool results retain their original content.

Targets resolve within the resource root. Recursive traversal does not follow symlinks; an explicitly selected link must resolve inside the root. Returned paths are root-relative with normalized separators.

Glob consumes NUL-delimited file paths. Grep consumes ripgrep’s native result formats for content, files, or per-file matching-line counts. Multiple matches on one line count as one matching line.

Hidden and ignore-file controls are independent. Positive globs follow ripgrep precedence; excluded directories prevent traversal into their children. Git internals are excluded. The invocation disables user ripgrep configuration so explicit tool arguments determine behavior.

Content results preserve line identity. Directory grep targets select whether content includes edit anchors compatible with read and edit, enabled by default. Manual reading and search return line numbers without edit anchors. Long matching lines show a window around a match; context lines show their beginning. UTF-8 byte offsets convert to text offsets without splitting characters. Invalid UTF-8 is an error, not a substituted identity.

Result limits distinguish matching lines or files from surrounding context. Byte and pipeline-record budgets report distinct stop reasons. Trim context belonging only to an unreturned next match, while retaining context for returned matches.

An incomplete empty search means no results were returned before stopping. Only a completed empty search means no match. Counts describe returned facts rather than guessed totals. Raw search order is not a stability contract; the UI can sort its view.

## Shell profiles and command execution

The host owns shell profile configuration, its settings page, executable resolution, and process execution. The SDK exposes profiles and one-shot commands to any plugin. Builtin's directory exec adapts that capability to its resource and model-facing result. A profile contains the executable, startup arguments, command arguments, and environment overrides. The command is one argument after those configured arguments.

Explicit unavailable profiles fail. Automatic selection searches configured profiles in platform preference order. Listing profiles reports the host platform and resolves availability without starting shells or exposing environment secrets. Shared shell configuration belongs to shell capability discovery. Directory inspection describes the directory's identity, path, and existence; an interactive terminal exposes its own configured profile and actual shell instance state.

Directory exec uses the resource as its initial working directory. Commands can change directories or address other system resources under the current user’s privileges. That directory is not a shell sandbox.

Each exec creates a separate noninteractive process with closed stdin and piped output. Operation-scoped execution reads current shell settings. The shell service can synchronously capture a cloned configuration without discovering executables or starting a process; Directory exec uses this through its contribution capture hook at the model-request boundary. Captured handles retain the same plugin run registration, availability checks, host shutdown signal and caller cancellation as operation-scoped execution. The startup-inherited environment is already established; executable discovery and external files remain ordinary execution-time OS inputs.

Foreground exit and invocation settlement are distinct. Ordinary foreground exit leaves background jobs running while output collection settles. Cancellation and timeout remain active through output settlement. An explicit stop targets the owned POSIX process group even after the leader exits, closes collection and drains accepted output callbacks. Stop does not await that callback queue itself, because an output callback failure can initiate stop.

An optional timeout ends the running command, not its already completed effects. Cancellation and shutdown use the platform process termination mechanism and wait for process and output settlement. Windows uses parent-based taskkill tree termination; descendant termination after the parent has disappeared is not guaranteed. Detached processes fall outside that ownership.

Output combines stdout and stderr in receipt order, decodes incrementally, and removes terminal control sequences. A bounded tail remains in memory and history. Exceeding the budget streams full processed output to a temporary log with backpressure.

The result records actual termination, exit status, timing, and truncation information. A temporary log is not immutable content and has no long-term retention guarantee.

Zero exit is success; an ordinary nonzero or signal exit is failure. Cancellation before starting is cancelled. Interruption after starting with uncertain effects is unknown. Stopping does not undo side effects.

### Directory authentication

Direct interactive calls from a Builtin Agent on macOS and Linux can supply `SUDO_ASKPASS` through the desktop Helper. Directory exec associates a random token with the target resource, calling Agent and detached shell's Unix session leader. Registration starts at spawn and ends at foreground exit or stop, before output settlement. A surviving descendant cannot extend that lifetime. No shell source rewriting, terminal emulation or authentication cache is involved.

The callback requires a matching live execution, the same Unix process session and a direct parent identified as `/usr/bin/sudo` with effective UID zero. Missing parent metadata fails closed. Each prompt is a separate wait, cancelled by callback disconnect or execution end. The Agent's local desktop channel receives the original shell command and a prompt ID, never the execution token. A reply resolves only the current prompt for that Agent. Passwords travel back to the Helper on its own connection, not through conversation input, tool results or shell output collection. The system owns password checks, retries and any cached authorization.

## Interactive terminals

The SDK exposes interactive terminal sessions backed by the host's PTY, screen, process supervision, and readiness integration. Plugins decide how to represent and use them. Builtin's terminal resource persists its title, initial directory, and profile selection. Its PTY, screen, variables, and jobs belong to the current application run.

A newly created terminal starts automatically. Reconstructed terminals after restart or cursor movement remain inactive until explicitly opened or first used for input. Card hiding and session navigation preserve a running instance; closing the terminal ends the instance but retains the resource.

Resource removal stops new discovery; captured requests retain the instance until their holds are released. Disposal and shutdown end owned processes. Cleanup waits for termination according to the terminal's platform process strategy.

Terminal existence alone does not occupy the timeline. Model input, read, see, and wait calls use ordinary tool history and scope.

## Terminal state and observation

User and model input enter the same PTY in backend acceptance order. Input delivery does not establish command completion.

Prompt integration distinguishes idle, running, unknown, and terminal lifecycle states. Idle means the shell returned to a prompt, not that every background job finished or the last command succeeded. Unsupported integration reports uncertainty.

Injected integration authenticates its markers with an instance nonce and leaves user shell startup files unchanged. Platform scripts and shell-specific login handling belong to the terminal module.

The current screen is a region of the live active terminal buffer, so screen reads and buffer reads use the same row coordinates. A buffer read reports where the screen starts in the same observation, regardless of where a viewer has scrolled. Row positions are useful for paging through content that stays in place, but have no identity across reads: clearing, scrollback eviction, resize reflow, and alternate-screen applications can change what a range refers to. The shell keeps its buffers, not a read position for each caller.

Raw reads address the original output stream rather than the parsed grid. Raw ranges describe retained data and truncation explicitly, preserving character boundaries.

See renders a captured backend screen snapshot into immutable image content through the frontend rendering service. It is independent of whether a terminal card is mounted; unavailable rendering fails explicitly.

Wait ends when prompt readiness is observed, cancellation occurs, or an explicitly supplied timeout expires. Omitting the timeout creates no deadline. Ending a wait leaves the terminal running.

## Terminal transport

The backend headless terminal owns parsing and automatic protocol replies. A newly attached view receives a screen reset on the output parsing chain, then ordered incremental frames.

View acknowledgments apply backpressure to PTY output. Hidden views release or acknowledge their frames. Visible views propose dimensions; the backend publishes the accepted dimensions to all views.
