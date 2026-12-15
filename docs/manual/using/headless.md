# Run Asterism headlessly

Headless mode is Asterism's non-GUI operating mode. It runs the same backend runtime—data directory, `configuration.json`, `plugins.json`, network preferences, session storage, resource discovery, prompt assembly, tool execution, and usage ledger—from the command line for scripting, automation, and testing.

## Same runtime, no interaction surface

A headless run starts `ApplicationService` with `interactive: false`. The host omits only tools that require a live user interaction surface (such as `ask_user`). Every other native capability remains active: the Agent can inspect and use linked resources, create new resources with `resource_create` (such as `Directory`, `Terminal`, `Note`, `Todo`, `SubagentPool`, or child `Agent`s), read skills, and organize its own session.

Resources that depend on a desktop rendering host—such as the built-in `Browser` surface—are unavailable in headless mode and report a normal failure if invoked.

Models and providers are configured once in Asterism's `configuration.json` (through the desktop Settings UI or by editing the file directly). Headless mode uses the exact same model configuration and connection stack as the desktop app.

## Unified plugin entries

Headless mode does not hard-code Agents, Directories, or specialized workflows into the host. Plugins declare externally invocable starting points through `defineEntry` and `implementEntry`. The same entry contract powers interactive Home views (`context.wait === false`, opening the session in the GUI) and headless execution (`context.wait === true`, running until completion and returning structured JSON output).

- Discover all loaded entries and their JSON Schemas:
  ```sh
  asterism entries [--data-dir <dir>] [--plugin <path>]...
  ```
- Run an entry by its qualified contract ID, or by plugin ID when that plugin exposes a single entry:
  ```sh
  asterism run asterism.builtin/conversation \
    --input '{"prompt":"Summarize README.md","resources":{"directories":["."]}}'
  ```
- Read JSON input from a file or stdin (`-`), or load a local plugin under test against an isolated data directory:
  ```sh
  asterism run my.plugin \
    --data-dir /tmp/asterism-test \
    --plugin /path/to/my-plugin \
    --input-file -
  ```
- Long-lived stdio protocol entries (such as ACP or MCP servers) use the exact same `asterism run <entry>` command without `--input` / `--input-file`: the entry claims raw `stdin`/`stdout` via `context.stdio.claim()`, observes live token streams via `plugin.sessions.watch`, and may claim per-session user interaction via `plugin.sessions.claimInteraction` when an interactive client is attached. Host diagnostics are routed to `stderr` so `stdout` stays clean.

## Where the CLI comes from

Both desktop installations and standalone Node bundles run the exact same compiled `dist/main/headless.js` entry point:

- **Installed desktop application (recommended on desktop machines)**: every desktop package includes `dist/main/headless.js` inside `app.asar` together with lightweight launchers in `resources/cli/`:
  - macOS / Linux: `resources/cli/asterism` (or pass `entries` / `run` directly to the installed `Asterism` binary).
  - Windows: `resources\cli\asterism.cmd` (runs the installed `Asterism.exe` under `ELECTRON_RUN_AS_NODE=1` so console stdout/stderr attach cleanly without claiming the GUI window lock).
  - Using the desktop-bundled launcher guarantees version parity with the installed GUI and avoids separate Node or native module setup.
- **Standalone pure-Node package (`@asterism-app/headless`, for Linux servers, CI, and containers)**: running `npm run package:headless` in the Asterism repository produces a publishable pure-Node package in `dist/headless/` (with `bin: { "asterism": "./dist/main/headless.js" }` and no Electron, Chromium, or React). Install or pack it (`npm pack` / `npm install --omit=dev`) in any environment with Node `>=22.22.2`.

## Data directories, single-instance locking, and plugins

- **Default `--data-dir`**: when `--data-dir` is omitted, headless mode uses the standard Asterism data directory (`dev.dearain.asterism` for installed builds, `dev.dearain.asterism.dev` for source development builds), reusing your configured models, network preferences, plugins, and workspace sessions. Pass `--data-dir <dir>` when you want an isolated directory (for example in automated tests or containers).
- **Per-data-directory exclusive lock**: both desktop Asterism and headless mode acquire an exclusive `.instance.lock` inside the target data directory. Running two instances against the same data directory fails immediately with an error instead of risking concurrent SQLite or configuration corruption; instances targeting different `--data-dir` paths run concurrently without conflict.
- **`--plugin <path>`** (repeatable): loads additional built plugin package directories for the current run without modifying `plugins.json`, useful for plugin development and automated testing.
- **Signals and exit codes**: `SIGINT` (exit `130`) and `SIGTERM` (exit `143`) abort the entry's `AbortSignal`, allowing active Agents and tools to cancel cleanly before `ApplicationService.close()` flushes storage, closes child processes, and releases the instance lock. Validation, lock, or runtime errors write diagnostics to stderr and exit with code `1`.
