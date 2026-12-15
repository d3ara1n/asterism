# Run Asterism headlessly

Headless mode runs Asterism's pure-Node core runtime (`@asterism-app/runtime`) through the standalone CLI host (`@asterism-app/headless`) without Electron or a GUI surface. It shares the same data directory, `configuration.json`, `plugins.json`, network preferences, session storage, resource discovery, prompt assembly, tool execution, and usage ledger as desktop Asterism.

## Same core runtime, unified interaction capability and intent

Desktop Asterism and headless mode both boot the same pure-Node runtime (`bootRuntime`) and inject only their surface-specific adapters:

- **Host interaction capability (`registerInteraction`)**: a desktop host registers a workspace-wide interaction provider (`scope: { kind: "workspace" }`), while interactive protocol commands (such as ACP servers) register session-scoped providers (`scope: { kind: "session", sessionId }`). A plain headless run registers no interaction provider by default. When the last provider covering a session closes or disconnects, pending `requiresInteraction` tool calls (such as `ask_user`) in that session are cancelled automatically.
- **Execution interaction intent (`interactive`)**: `asterism.builtin/conversation.run` defaults to `interactive: false` so automated runs stay unattended even when attached to a live desktop instance. Pass `"interactive": true` to opt into an active desktop or protocol interaction provider. Every other native capability (`Directory`, `Terminal`, `Note`, `Todo`, `SubagentPool`, child `Agent`s, `Manual`, skills, and `resource_create`) remains active.
- **Desktop-only surfaces**: resources that depend on Chromium rendering—such as the built-in `Browser` surface—are unavailable in pure-Node headless runs and report a normal failure if invoked.

Models and providers are configured once in Asterism's `configuration.json` (through the desktop Settings UI or by editing the file directly).

## Session entries vs. headless commands

Asterism separates **session assembly** from **headless execution**:

- **Session entries (`defineEntry` / `implementEntry`)** assemble and initialize a session topology (for example `asterism.builtin/conversation`). They are reused by GUI Home views, headless commands, and protocol adapters.
- **Headless commands (`defineHeadlessCommand` / `implementHeadlessCommand`)** declare CLI-executable operations with clear completion boundaries in two explicit forms:
  - `kind: "task"`: structured JSON-in / JSON-out operations that return when their work completes. A task can use a session entry or run without a session.
  - `kind: "stdio"`: long-lived or streaming stdio protocol servers (such as ACP or MCP servers) that natively receive raw `stdin`, `stdout`, and `stderr` without JSON envelopes. Host diagnostics are routed to `stderr` so `stdout` stays clean.

With a prompt or `parts`, `asterism.builtin/conversation.run` submits the initial message to the new session's Agent, waits for the execution boundary to complete, and returns its assistant text. Omitting both `prompt` and `parts` opens the workspace without running the Agent.

### CLI commands

- Discover registered session entries and headless commands with their JSON Schemas:
  ```sh
  asterism entries  [--data-dir <dir>] [--plugin <path>]... [--no-user-skills] [--no-attach]
  asterism commands [--data-dir <dir>] [--plugin <path>]... [--no-user-skills] [--no-attach]
  ```
- Run a built-in Agent conversation to completion (directory paths must be absolute or start with `~/`):
  ```sh
  asterism run asterism.builtin/conversation.run \
    --input '{"prompt":"Summarize README.md","resources":{"directories":["/path/to/project"]}}'
  ```
- Assemble an idle built-in workspace without sending an initial message:
  ```sh
  asterism run asterism.builtin/conversation.run \
    --input '{"resources":{"directories":["/path/to/project"]}}'
  ```
- Run a local plugin command against an isolated data directory without loading global `~/.agents/skills`:
  ```sh
  asterism run my.plugin/task \
    --data-dir /tmp/asterism-test \
    --no-user-skills \
    --plugin /path/to/my-plugin \
    --input-file -
  ```
- Run a native stdio protocol command (disallows `--input-file -`, owns raw `stdin`/`stdout`):
  ```sh
  asterism run my.acp/serve
  ```

## Attach-or-Boot with a running desktop instance

When a desktop Asterism instance is already running against the target `--data-dir`, it exposes a localhost-only IPC endpoint (a `0600` Unix domain socket or Windows named pipe anchored by `.runtime-endpoint.json` in `dataDir`).

- **Automatic attachment**: `asterism` detects the live endpoint and attaches over local IPC instead of contending on `.instance.lock`. Listing entries/commands, running JSON tasks, and streaming `stdio` protocol sessions all run directly inside the live desktop workspace through the same `HeadlessTransport` contract as cold-boot runs.
- **Cold boot fallback**: when no instance is running for the target `--data-dir` (or when `--no-attach` is passed), `asterism` acquires the exclusive `.instance.lock` and boots the runtime in-process, flushing storage and releasing the lock on exit.
- **Cold-boot-only flags**: `--plugin <path>` and `--no-user-skills` cannot mutate an already running instance's startup catalog; when a live instance is detected, pass an isolated `--data-dir` instead.

## Where the CLI comes from

Both desktop installations and standalone Node bundles run the same pure-Node `@asterism-app/headless` build (`packages/headless/dist/headless.js`), built independently from Electron and React:

- **Installed desktop application (recommended on desktop machines)**: every desktop package ships dedicated CLI launchers in `resources/cli/`:
  - macOS / Linux: `resources/cli/asterism`
  - Windows: `resources\cli\asterism.cmd`
  - Both launchers invoke the bundled Electron binary directly under `ELECTRON_RUN_AS_NODE=1` without starting Chromium or spawning an intermediate GUI process.
- **Standalone pure-Node package (`@asterism-app/headless`, for Linux servers, CI, and containers)**: running `npm run package:headless` in the Asterism repository produces a portable pure-Node package in `dist/headless/` (`bin: { "asterism": "./dist/headless.js" }`) with zero Electron, Chromium, or React dependencies. Install or pack it in any environment with Node `>=22.22.2`.

## Signals and exit codes

`SIGINT` (exit `130`) and `SIGTERM` (exit `143`) abort the active command's `AbortSignal` (or forward cancellation over local IPC when attached), allowing active Agents and tools to cancel cleanly before cleanup completes. Validation, lock, attachment, or runtime errors write diagnostics to `stderr` and exit with code `1`.
