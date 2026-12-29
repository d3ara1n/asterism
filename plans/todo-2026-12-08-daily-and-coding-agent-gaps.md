# Daily-driver and coding agent roadmap

Deferred capability and design work identified when evaluating Asterism as a daily-driver personal agent and primary coding workbench. Home quick resource assembly (automatically surfacing parameterless `defineAgentCreation` entries from both built-in and external plugins alongside local folder drag-and-drop), collapsible Canvas alongside horizontal islands with a unified titlebar island navigation bar, capability-gated composer drag-and-drop (Home folder attachment and Agent dual-zone attach/link-folder/insert-path drop), paradigm-agnostic editor/file-tree "Copy as reference" with Composer paste-to-chip, Directory Git staging/unstaging/discard/commit with per-hunk diff actions, branch/worktree management popover, lazy full-directory search, and live editor sync, the timeline-backed `Board` collaboration resource with the built-in `swarm` orchestration skill, the `SessionManager` cross-session history/search resource, in-workbench resource reference fragment navigation (including `Board`, `TodoList`, `SubagentPool`, `Room`, and chat history targets), and cross-platform OS desktop notifications for `ResourceNoticeRaised` while unfocused have already landed; the remaining items are grouped below by theme and priority.

## 1. Direct tool projection (P0)

All resource tools (including `Directory` read/grep/edit/exec and `Terminal`) currently execute through the static meta-tools `resource_list`, `resource_inspect`, `resource_call`, and `resource_call_text`. While this keeps top-level declarations stable, it adds cold-start discovery turns and nests arguments under generic `target` and `args` schemas that weaken provider-native strict schema constraints and diverge from flat tool-calling post-training distributions.

- Tracked in [todo-2026-11-20-model-tool-call-projection.md](todo-2026-11-20-model-tool-call-projection.md): project eligible linked resource tools as flat protocol tools with strict parameter schemas while preserving link-based visibility and keeping `resource_call` / `resource_script` for dynamic/long-tail resources and multi-step orchestration. Request-context inlining is superseded by that projection approach.

## 2. Execution approvals and optional sandboxing (P0)

Tool `effect` (`read` vs `write`) role enforcement and plugin-extensible execution modes are tracked in [todo-2026-12-09-orchestrator-mode-extensibility.md](todo-2026-12-09-orchestrator-mode-extensibility.md). Remaining execution-safety items as coding commands, interactive browser sessions, external chat bridges, and desktop automation see daily use:

- Add lightweight opt-in execution approval modes (`auto`, `confirm high-risk`, `read-only`) for shell execution, browser/desktop side effects, and external chat bridge triggers, reusing inline interactive confirmation.
- Support optional OS-level sandboxing (for example, macOS Seatbelt, Linux bubblewrap, or containers) as configurable shell profiles rather than mandatory host restrictions.

## 3. Coding workflow: checkpoints, worktrees, and LSP (P0–P1)

Asterism already provides ripgrep search, hashline edits, `DirectoryDelete`/`Move`/`Copy`, Directory Git staging/unstaging/discard/commit (including amend and stage-and-commit) with per-hunk diff actions, interactive branch/worktree GUI listing/mounting/creation/cleanup, lazy full-directory file search, editor/file-tree "Copy as reference" (with Composer paste-to-chip), live external-change editor sync, and turn change summaries. `apply_patch` overlaps with built-in `read`/`edit` and intentionally remains an optional companion plugin in `asterism-plugins` rather than a built-in tool. Remaining work for the primary coding workbench:

- **Turn-level file checkpoints (P0)**: add opt-in `Directory` state snapshots (using an isolated shadow Git index or content-addressed storage without touching the user's `.git` history) so rewinding or branching the session history tree can optionally restore disk state with an automatic safety backup of current changes.
- **LSP code intelligence (P1)**: integrate Language Server Protocol support to expose real-time diagnostics, go-to-definition, find-references, hover types, and workspace symbols to both models and the code editor.

## 4. Workspace layout presets (P1)

- **Optional coding layout presets (P1)**: side-by-side islands with unified titlebar island navigation remain the single window abstraction for multi-file editing alongside Agent chat. Follow-up work can add optional layout presets or host-level island pinning/grouping if needed for large multi-file workflows.

## 5. Browser Use and Desktop Computer Use (P2)

- **Browser tabs**: assess whether switching between several tabs in a single Browser is needed beyond opening separate single-page resources with a shared profile. See [Browser surface and SDK capabilities](todo-2026-12-10-browser-surface-and-sdk-capabilities.md).
- **Desktop Computer Use (P2)**: add OS-level GUI observation and control (accessibility tree + screenshots + keyboard/mouse) with explicit window/display scoping, a global panic/stop hotkey, and approval gating.

## 6. Daily-driver personal agent capabilities (P1–P2)

- **Cross-session memory (P1)**: cross-session record inspection and JSON text search across active, sleeping, and archived sessions now ship via `SessionManager` and host `sessionManagement`; remaining work covers a persistent, Agent-writable semantic memory or knowledge-base resource.
- **OS integration (P1)**: consider global shortcut invocation, selection/clipboard capture, and voice input (STT) alongside the [desktop Dynamic Island](archived/epic-2026-12-23-dynamic-island.md). These are separate proposals, not island requirements. Sleeping sessions intentionally pause `Timer` and `Alarm` resources so unattended sessions do not keep waking up; ongoing schedules opt in via `keep-awake`.
- **Rich document processing (P2)**: provide built-in or official plugin support for paginated PDF reading, Office formats (docx, xlsx, pptx), and audio transcription.

## 7. Model protocols and plugin distribution (P2)

- **Native Google Gemini protocol (P2)**: add native Gemini protocol support alongside OpenAI Responses, OpenAI Chat Completions, and Anthropic Messages to unlock native multimodal/video inputs, context caching, and thinking controls.
- **Streamlined plugin installation (P2)**: consider direct installation and updates from Git repositories or release tarballs alongside the existing npm and local directory options. See [plugin discovery research](archived/ref-2026-11-19-plugin-discovery.md).
