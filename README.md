<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon/asterism-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/icon/asterism.svg">
    <img src="assets/icon/asterism.svg" alt="Asterism icon" width="80" height="80">
  </picture>
</p>

<h1 align="center">Asterism</h1>

<p align="center">
  A desktop environment for you and your agents.
</p>

<p align="center">
  <a href="https://asterism.dearain.dev">Website</a>
  ·
  <a href="https://github.com/d3ara1n/asterism/releases">Releases</a>
  ·
  <a href="packages/sdk">Plugin SDK</a>
  ·
  <a href="docs/manual/README.md">Manual</a>
  ·
  <a href="LICENSE">MIT License</a>
</p>

<p align="center">
  <img src="assets/overview.webp" alt="Asterism shows a canvas of linked resources beside a Designer agent comparing warm and cool album artwork." width="900">
</p>

Asterism is a desktop agent environment. Create an agent directly on the canvas and link it to the folders, notes, terminals, and services it needs. A terminal is a resource you can share with an agent when the work calls for it; you don't need one to launch an agent.

Start with one agent. When it helps to split the work, add another to the same session. They can work from the same materials and hand off tasks, while each keeps its own conversation and resource links. You can inspect what happened and branch from an earlier turn without losing the original path.

## How it works

- **Objects on one canvas** — A session keeps a piece of ongoing work together. Agents, files, notes, terminals, and external services live side by side as cards with focused island views for editing, inspection, and conversation.
- **Visible means usable** — Directed links decide which resources each agent sees and which agents can talk to each other. What an agent sees, it can use, and nothing else enters its context. Linking only what a task needs keeps an agent focused and lets several agents be composed into one arrangement. Each request captures its links and configuration at request start.
- **You define the workflow** — Even with one agent, you can choose how you work together. Use an agent role to set habits like proposing a plan before editing, and a skill for a method you want to reuse on particular tasks. Start with a built-in role, import one, or write your own.
- **Branching history tree** — Asterism records session history in SQLite independently of any provider or agent framework. Browse past turns or continue from an earlier point to create a branch while preserving the original path.
- **Paradigms are plugins** — The bundled `asterism.builtin` plugin holds no private host privileges. Resources, tools, workbench views, model presets, and new agent paradigms all load through the same public SDK.

## Built-in capabilities

The official bundled plugin (`@asterism-app/builtin`) ships a complete resource set for single-agent and multi-agent work:

| Category | Resources & features |
| --- | --- |
| **Agents & coordination** | Reusable **Agent** configurations and roles (separate from model connections), multiple independent agents per session, direct agent messaging, cross-session **Mesh** channels, and bounded **Subagent Pools** with task steering and cancellation. |
| **Files & notes** | Real local **Directories** (file tree, search, read, hashline-verified edits, diffs, shell execution) and shared session **Notes**. |
| **Terminals** | Live interactive PTY **Terminals** shared between you and linked agents. |
| **Tasks & schedules** | Cross-session **Todo Lists**, countdown **Timers**, and repeating **Alarms**. |
| **Web & external tools** | **Web** search and page fetch across configured providers, and **MCP Host** for browsing, searching, and calling configured MCP servers (including OAuth). |
| **External messaging** | **Conversations** and **Chat** bridges for Telegram, Discord, Slack, and QQ. |
| **Knowledge & usage** | Built-in searchable **Manual** resource for models, reusable **Skill** packages, and a local SQLite **Usage** dashboard tracking tokens, timings, and estimated costs. |

## Install

Download the latest stable installer from [GitHub Releases](https://github.com/d3ara1n/asterism/releases):

- **macOS (Apple Silicon)**: [`Asterism-mac-arm64.dmg`](https://github.com/d3ara1n/asterism/releases/latest/download/Asterism-mac-arm64.dmg)
- **Windows (x64)**: [`Asterism-win-x64.exe`](https://github.com/d3ara1n/asterism/releases/latest/download/Asterism-win-x64.exe)
- **Linux (x86_64)**: [`Asterism-linux-x86_64.AppImage`](https://github.com/d3ara1n/asterism/releases/latest/download/Asterism-linux-x86_64.AppImage)

On macOS, drag `Asterism.app` into `/Applications`. Release builds use a fixed self-signed certificate rather than Apple notarization. If Gatekeeper quarantine blocks opening a download whose source you trust:

```bash
xattr -dr com.apple.quarantine /Applications/Asterism.app
```

After launching, configure a model provider in **Settings** (Anthropic, OpenAI, or compatible relays), start a session from **Home**, add resources, and link them to the agents that need them.

## Data, network, and boundaries

- **Local storage** — Sessions, SQLite history, the usage ledger, and application settings live on your machine. No Asterism account or cloud workspace is required.
- **Configured services** — Model requests go directly to the providers you configure. Optional integrations (Web search, MCP servers, external chat platforms) connect only when configured.
- **Updates** — The desktop app checks for updates and downloads them from GitHub Releases in the background. Open the titlebar update indicator to read what changed and choose when to restart.
- **Error reporting** — On a fresh installation, basic reporting is on by default and can be declined at first launch or turned off in **Settings → About**. Reports sent to Sentry include the app version, generic error types, filtered app stack frames, and known crash reasons, not conversation or workspace contents, credentials, or memory dumps. Sentry can see the connection's IP address. **Native crash dumps** are a separate opt-in in **Settings → About**. They help diagnose crashes that stacks cannot explain and may contain sensitive data from memory, such as conversations or API keys. Turning off error reporting stops new uploads of both kinds.
- **Feedback** — In **Settings → About**, choose **Write feedback** to report a bug or suggest an improvement. Only your message and any contact email you choose to provide for follow-up are sent to Sentry. No screenshots, logs, or conversation content are attached. Sending feedback does not require or enable crash reporting.
- **Execution boundaries** — Links shape what a model sees, and the runtime keeps tool calls consistent with that view. They are not a permission system or an operating-system sandbox. Shells, terminals, plugins, and MCP servers run with the current OS user's permissions. Branching history switches active session state without rolling back external files on disk.

## Plugins & packages

Asterism publishes its plugin authoring packages under `@asterism-app`:

| Package | Path | Purpose |
| --- | --- | --- |
| `@asterism-app/sdk` | [`packages/sdk`](packages/sdk) | Public contracts, host capabilities, guides, and examples for plugins |
| `@asterism-app/builtin-api` | [`packages/builtin-api`](packages/builtin-api) | Public domain contracts and extensions for the built-in agent paradigm |
| `@asterism-app/plugin-build` | [`packages/plugin-build`](packages/plugin-build) | Standalone artifact builder (`asterism-plugin-build`) for plugin packages |
| `@asterism-app/builtin` | [`packages/builtin`](packages/builtin) | Bundled official plugin *(private workspace)* |
| `@asterism-app/ui` | [`packages/ui`](packages/ui) | Shared UI primitives and workbench components *(private workspace)* |

## Develop locally

Use Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` and npm `^12.2.3` for lockfile v4. The [shared CI setup](.github/actions/setup-node/action.yml) pins the exact versions used for checks, builds, and publishing.

```bash
npm install
npm run dev
```

Useful scripts:

| Command | Description |
| --- | --- |
| `npm run dev` | Build the bundled plugin and start Electron + Vite in development mode |
| `npm run check` | Run TypeScript typechecks, unit tests, and i18n checks |
| `npm run test:plugins` | Run process-backed plugin build and loading integration tests |
| `npm run build` | Build plugins and desktop application bundles |
| `npm run package` | Package unpacked desktop distributables locally without publishing |

Development and installed runs use separate application data directories. Real sessions, snapshots, and credentials stay outside the repository.

## Documentation

- [`docs/manual/`](docs/manual/README.md) — English conceptual manual for users and plugin authors (also exposed inside the app via the built-in **Manual** resource)
- [`docs/development/`](docs/development/README.md) — Internal architecture, runtime, storage, and release documentation
- [`website/`](website/README.md) — Static Astro landing page deployed to [asterism.dearain.dev](https://asterism.dearain.dev)

## How Asterism is made

**Direction:** [Dearain](https://github.com/d3ara1n)<br>
**Design & engineering:** AI agents

Asterism is built through human-directed agentic programming. Dearain sets the vision, decides what to work on next, and evaluates the results. AI agents explore alternatives, design the interface and architecture, write code, and test and refine the software.

Dearain's Git identity and GitHub account represent the project's director. In the [commit history](https://github.com/d3ara1n/asterism/commits/main/), `Co-Authored-By` identifies the model and `Agent-Harness` names the software that ran the agent.

Today, Dearain and the agents use Asterism itself to develop Asterism.

## License

[MIT](LICENSE)
