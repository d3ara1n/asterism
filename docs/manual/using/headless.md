# Run Asterism headlessly

Headless mode runs Asterism without Electron or a graphical window. It uses the same data directory, model and provider configuration, plugin list, network preferences, session history, resource discovery, tool execution, and usage ledger as the desktop application.

## How headless execution differs from desktop

Desktop and headless runs share the same core runtime and differ only in what surface capabilities are available:

- **User interaction:** Desktop supplies interactive prompts (such as `ask_user`) for the workspace; plain headless runs do not, so automated tasks stay unattended by default. An interactive protocol command can supply prompts for its own session, and closing that provider cancels any pending prompts waiting on it. For built-in conversation runs, opting in explicitly enables interaction when a desktop or protocol provider is active.
- **Desktop-only surfaces:** Resources that require Chromium rendering—such as the built-in `Browser`—are unavailable in pure-Node headless runs and report a normal failure when invoked. Other resources, skills, and tools remain available.

Configure models and providers once in desktop Settings (or in the shared configuration file in the data directory).

## Session entries vs. headless commands

Asterism separates assembling a session from running a CLI operation:

- **Session entries** assemble and initialize a session's starting arrangement (such as the built-in conversation entry). Home views, headless commands, and protocol adapters reuse them.
- **Headless commands** are CLI-executable operations in two forms:
  - **Task commands** take structured JSON input, run until completion, and return structured JSON output. They may create a session through an entry or run without one.
  - **Stdio commands** are long-lived streaming protocol servers (such as ACP or MCP servers) that own raw `stdin` and `stdout` without JSON envelopes. Host diagnostics go to `stderr` so protocol output stays clean.

For `asterism.builtin/conversation.run`, supplying a prompt or input parts starts a turn and returns that turn’s reply, without waiting for later follow-ups. The command reports a conflict rather than queueing behind an already busy Agent. Omitting both creates the workspace without running the Agent.

### Common CLI usage

Run `asterism --help`, `asterism entries`, or `asterism commands` to discover registered entries, commands, flags, and current input/output schemas. Passing `--plugin` or `--no-user-skills` lets you test a local plugin or run without global user skills; pass an isolated `--data-dir` when you want state kept separate from your main workspace.

## Running alongside an open desktop app

When desktop Asterism is already open for the target data directory, the CLI attaches to that running instance over a local, owner-only endpoint instead of contending on the database lock. Both attached and cold-boot runs share the same command behavior; passing `--no-attach` forces a cold boot when no instance is running.

Because `--plugin` and `--no-user-skills` change which plugins and skills load at startup, they cannot alter an already running desktop instance. Point those flags at an isolated `--data-dir` instead.

## Where the CLI comes from

- **Desktop installations** bundle the `asterism` launcher (`resources/cli/asterism` on macOS and Linux, `resources\cli\asterism.cmd` on Windows), which runs the CLI without opening a window.
- **Standalone Node package** (`@asterism-app/headless`, built via `npm run package:headless`) is for Linux servers, CI, and containers where no desktop build is installed. It has no Electron, Chromium, or React dependencies.

## Signals and exit codes

`SIGINT` (exit `130`) and `SIGTERM` (exit `143`) cancel the active command cleanly before exiting. Validation, lock, attachment, and runtime errors write diagnostics to `stderr` and exit with code `1`.
