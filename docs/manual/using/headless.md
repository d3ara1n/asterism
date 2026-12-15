# Run Asterism headlessly

Headless mode runs Asterism's backend runtime without opening a desktop window. It executes the same plugin loading, session storage, resource discovery, prompt assembly, tool execution, and usage ledger as the desktop application, driven from the command line.

## Same runtime, no interaction surface

A headless run starts `ApplicationService` with `interactive: false`. The host omits only tools that require a live user interaction surface (such as `ask_user`). Every other native capability remains active: the Agent can inspect and use linked resources, create new resources with `resource_create` (such as `Directory`, `Terminal`, `Note`, `Todo`, `SubagentPool`, or child `Agent`s), read skills, and organize its own session.

Resources that depend on a desktop rendering host—such as the built-in `Browser` surface—are unavailable in headless mode and report a normal failure if invoked.

Because Asterism does not impose an operating-system sandbox inside the runtime, isolate untrusted or benchmark workloads with an OS container (such as Docker, Modal, or Daytona) and a dedicated `--data-dir` rather than disabling Asterism capabilities.

## Unified plugin entries

Headless mode does not hard-code Agents, Directories, or benchmark workflows into the host. Plugins declare externally invocable starting points through `defineEntry` and `implementEntry`. The same entry contract powers interactive Home views (`context.wait === false`, opening the session in the GUI) and headless execution (`context.wait === true`, running until completion and returning structured JSON output).

- Discover all loaded entries and their JSON Schemas:
  ```sh
  asterism entries [--data-dir <dir>] [--plugin <path>]... [--no-user-skills]
  ```
- Run an entry by its qualified contract ID, or by plugin ID when that plugin exposes a single entry:
  ```sh
  asterism run asterism.builtin/conversation \
    --data-dir /path/to/data \
    --input '{"prompt":"Summarize README.md","resources":{"directories":["."]}}'
  ```
- Read JSON input from a file or stdin (`-`), and optionally stream NDJSON lifecycle events (`open`, `event`, `result`):
  ```sh
  asterism run asterism.harbor \
    --data-dir /tmp/trial \
    --plugin /path/to/plugins/harbor \
    --input-file - \
    --stream \
    --no-user-skills
  ```

## Where the CLI comes from

Both desktop installations and standalone container bundles run the exact same compiled `dist/main/headless.js` entry point:

- **Installed desktop application**: every desktop package includes `dist/main/headless.js` inside `app.asar` together with lightweight launchers in `resources/cli/`:
  - macOS / Linux: `resources/cli/asterism` (or pass `entries` / `run` directly to the installed `Asterism` binary).
  - Windows: `resources\cli\asterism.cmd` (runs the installed `Asterism.exe` under `ELECTRON_RUN_AS_NODE=1` so console stdout/stderr attach cleanly without claiming the GUI single-instance lock).
- **Portable pure-Node bundle (for Linux containers and CI)**: running `npm run package:headless` in the Asterism repository produces `dist/headless/` containing only pure-Node chunks and runtime dependencies (no Electron, Chromium, or React). Inside a container with Node 22+, run `npm install --omit=dev` in that directory and execute `node dist/main/headless.js ...`.

## Data directories, plugins, and cancellation

- **`--data-dir <dir>`**: selects the workspace database, `configuration.json`, telemetry ledger, and `plugins.json`. When omitted, headless mode creates an ephemeral temporary directory and removes it on exit.
- **`--plugin <path>`** (repeatable): loads completed plugin package directories for the current run without modifying `plugins.json`. A plugin does not need to be added in the desktop GUI first.
- **`--no-user-skills`**: skips `~/.agents/skills` for reproducible isolated runs.
- **Signals and exit codes**: `SIGINT` (exit `130`) and `SIGTERM` (exit `143`) abort the entry's `AbortSignal`, allowing active Agents and tools to cancel cleanly before `ApplicationService.close()` flushes storage and shuts down child processes. Validation or runtime errors write diagnostics to stderr and exit with code `1`.
