# Daily-driver and coding agent roadmap

Deferred capability and design work identified when evaluating Asterism as a daily-driver personal agent and primary coding workbench. Home quick resource assembly, toggleable Canvas/Focus workspace mode, capability-gated composer drag-and-drop (Home folder attachment and Agent dual-zone attach/link-folder/insert-path drop), and the opt-in tabbed file/diff editor island setting have already landed; the remaining items are grouped below by theme and priority.

## 1. Direct tool projection and reduced discovery indirection (P0)

All resource tools (including `Directory` read/grep/edit/exec and `Terminal`) currently execute through the static meta-tools `resource_list`, `resource_inspect`, `resource_call`, and `resource_call_text`. While this keeps top-level declarations stable, it adds cold-start discovery turns and nests arguments under generic `target` and `args` schemas that weaken provider-native strict schema constraints and diverge from flat tool-calling post-training distributions.

- Explore a direct tool projection mode that preserves link-based visibility while projecting high-frequency linked tools (such as primary `Directory` operations) as flat protocol tools with strict parameter schemas, keeping `resource_call` and `resource_script` for dynamic/long-tail resources and multi-step orchestration.
- Alternatively or in parallel, inline concise summaries and common tool signatures for linked resources in the request context to avoid spending initial turns on `resource_list` and `resource_inspect`.

## 2. Policy granularity, execution approvals, and optional sandboxing (P0)

`AgentRole` access control currently filters only by resource kind (`resources` / `excludeResources`), so built-in read-only roles (`explorer`, `reviewer`, `researcher`, `advisor`) rely solely on system prompt instructions to avoid mutating linked directories. In addition, Asterism currently has no execution confirmation gate or shell sandboxing option, which increases risk once coding commands, interactive browser sessions, external chat bridges, and desktop automation are used daily.

- Extend `AgentRole` resource policy to filter by resource kind combined with tool `effect` (`read` vs `write`) or tool name, enforcing true read-only roles and enabling a first-class Plan / Build mode toggle.
- Add lightweight opt-in execution approval modes (`auto`, `confirm high-risk`, `read-only`) for shell execution, browser/desktop side effects, and external chat bridge triggers, reusing inline interactive confirmation.
- Support optional OS-level sandboxing (for example, macOS Seatbelt, Linux bubblewrap, or containers) as configurable shell profiles rather than mandatory host restrictions.

## 3. Coding workflow: checkpoints, Git review, worktrees, and LSP (P0–P1)

Asterism already provides ripgrep search, hashline edits, `DirectoryDelete`/`Move`/`Copy`, read-only Git status/diff views, and turn change summaries. Turning it into a primary coding workbench requires closing the feedback and version-control loop:

- **Turn-level file checkpoints (P0)**: add opt-in `Directory` state snapshots (using an isolated shadow Git index or content-addressed storage without touching the user's `.git` history) so rewinding or branching the session history tree can optionally restore disk state with an automatic safety backup of current changes.
- **Interactive Git diff review (P0)**: support inline line/hunk review comments sent directly to the Agent, per-hunk revert and staging, and quick commit actions in `DirectoryDiff` and turn change summaries.
- **Editor and terminal context shortcuts (P0)**: allow one-click "Add to chat" from code editor selections (preserving path and line range) and terminal output selections, plus `@git:diff` / `@git:staged` composer references.
- **Built-in `apply_patch` availability (P0)**: evaluate bundling `apply_patch` (currently in `asterism-plugins`) or enabling one-click installation for coding sessions.
- **LSP code intelligence (P1)**: integrate Language Server Protocol support to expose real-time diagnostics, go-to-definition, find-references, hover types, and workspace symbols to both models and the code editor.
- **First-class Git Worktrees (P1)**: allow creating or binding a `Directory` resource to a new Git worktree so parallel Agents and sessions can work on the same repository without colliding on working-tree files.

## 4. Workspace presets and Home assembly extensibility (P1)

- **Optional coding split presets (P1)**: side-by-side editor islands remain the default for multi-file comparison alongside Agent chat, and an opt-in tabbed file/diff editor island setting has landed in built-in Views settings. Follow-up work can add optional layout presets for quick coding arrangements.
- **Home assembly extensibility (P1)**: expose a contribution point in `@asterism-app/builtin-api` so external plugins (such as Browser Use or Memory) can register quick-assembly toggles on Home. Local folder drag-and-drop on Home has already landed.

## 5. Browser Use and Desktop Computer Use (P1–P2)

- **Interactive Browser Use resource (P1)**: add a shared Browser resource (similar to `Terminal`, building on `plans/ref-2026-11-18-electron-browser-embedding.md`) where the user and linked Agents share live tabs and authenticated sessions, with DOM/accessibility-tree inspection, screenshots, and interaction tools governed by resource links.
- **Desktop Computer Use (P2)**: add OS-level GUI observation and control (accessibility tree + screenshots + keyboard/mouse) with explicit window/display scoping, a global panic/stop hotkey, and approval gating.

## 6. Daily-driver personal agent capabilities (P1–P2)

- **Cross-session memory and global search (P1)**: add a persistent, Agent-writable/searchable memory or knowledge-base resource alongside global full-text search across sessions and branches.
- **OS integration and schedule wake-up (P1)**:
  - Pair with `plans/todo-2026-11-30-quick-window.md` for global shortcut invocation, selection/clipboard capture, and voice input (STT).
  - Send native OS desktop notifications for `ask_user` prompts and long-running task completion/failure when Asterism is unfocused.
  - Allow `Timer` and `Alarm` resources to optionally wake sleeping sessions so recurring personal automations do not silently stop unless `keep-awake` is manually enabled.
- **Rich document processing (P2)**: provide built-in or official plugin support for paginated PDF reading, Office formats (docx, xlsx, pptx), and audio transcription.

## 7. Model protocols and plugin distribution (P2)

- **Native Google Gemini protocol (P2)**: add native Gemini protocol support alongside OpenAI Responses, OpenAI Chat Completions, and Anthropic Messages to unlock native multimodal/video inputs, context caching, and thinking controls.
- **Streamlined plugin installation (P2)**: support installing and updating plugins directly from Git repositories, release tarballs, or npm packages (building on `plans/ref-2026-11-19-plugin-discovery.md`) instead of manual clone-build-load steps.
