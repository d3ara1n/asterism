# Asterism: a desktop workbench for working with agents

Updated 2026-11-30

Asterism is a desktop application for doing real work with AI agents. Instead of a single chat thread, each piece of work gets a session: a canvas where agents and the things they work with, such as folders on disk, notes, terminals, web search, MCP tools, and chat bridges, sit side by side as cards. Directed links between those cards decide what each agent can reach. Every turn is recorded in a history tree that can be browsed and branched from any point.

Current builds run on macOS (Apple Silicon), Windows (x64), and Linux (x86_64). It is free and open source under the MIT license, needs no account, keeps its data on the local machine, and talks directly to the model providers the user configures. The interface is localizable; English and Chinese are available today, and plugins can ship their own translations.

This article explains what Asterism is, how working in it feels, what it includes, where its boundaries are, and who it suits. Links at the end lead to the source code, the full manual, and the downloads.

## The idea in one paragraph

Most AI tools are organized around a conversation: one thread, one model context, and whatever the tool decides to give that context. Asterism is organized around the work itself. A session holds the objects a task involves, and the person arranging the session decides which agent can see which object. Agents become one kind of object among others, which makes it natural to run several of them with separate contexts and responsibilities, let them hand work to each other, and still see exactly who had access to what. The name refers to a recognizable pattern of stars: objects become meaningful through how a person arranges them.

## How working in Asterism feels

A typical session starts from the home screen by choosing an agent role, such as a general assistant or a reviewer, and sending the first message; there is no model to pick. The user adds the material the task needs, for example a project folder and a note holding the brief, and draws links from those cards to the agent. The agent now has tools for reading and editing those files and that note, and nothing else. A terminal can be added and shared, so the user and the agent type into the same live shell. When a second perspective helps, a second agent joins the canvas with its own role and its own links, and the two can message each other along links the user draws.

While agents work, the canvas shows which objects are busy, which agent needs attention, and which tool call touched which object. Tool calls expand inline in the conversation for inspection. If an approach turns out wrong, the user opens History, picks an earlier turn, and continues from there. The earlier path stays intact as another branch, and the session's cards and links return to how they were at that point.

A finished arrangement can be saved as a template, so the next similar task starts with the same agents, resources, and links already in place.

## Core concepts

### Sessions and the canvas

A session is a piece of ongoing work: its inputs, objects, relationships, and history. Objects appear as cards on a canvas and can also open as focused panels (islands) beside it for reading, editing, and conversation. Moving, folding, or hiding a card changes presentation only. Sessions can be grouped into colored folders, put to sleep, archived to a recycle bin, and archived automatically after a chosen period of sleep.

Switching to another session does not stop the work in the first one. Background agents, timers, and terminals keep running until the session sleeps, is archived, or the application exits. A sidebar indicator shows which sessions have running work, and separate notices show results, errors, and requests for attention.

### Resources, links, and access

Everything an agent can use is a resource with an identity and a type, for example a directory, a note, a terminal, a web search provider, an MCP host, a todo list, or another agent. A link makes a resource available to a receiver, usually an agent. Links are directed: linking a folder to an agent gives that agent the folder's tools, and the reverse direction is a separate decision.

The reverse direction has its own meaning. Exposing an agent to a resource lets that resource deliver events to the agent or publish it somewhere. For example, exposing an agent to a timer makes the timer's message arrive as input to that agent, and exposing an agent to a Mesh channel makes it a discoverable member of that channel.

A path or URL mentioned in a message is information, not access. A visible card is not access either. Only links determine which objects are supplied to a model and which operations the runtime accepts. Each model request captures its links and configuration when it starts, so changes made mid-response apply from the next request. An Access panel lists, per receiver or per resource, exactly what is linked.

### Agents, roles, and models

An agent on the canvas is a continuing conversation with its own model context. Several agents can share a session without sharing context or access.

What the user picks for an agent is its agent role: a predefined identity for a kind of work. An agent role carries optional role instructions, the model role it uses by default, its resource and delegation policies, and whether other agents may create it or delegate to it. Asterism ships agent roles for common responsibilities such as code review and research, alongside a plain default with no role prompt, and users can edit these and add their own. Delegated tasks also name an agent role, so a delegating agent asks for a kind of help rather than a particular model.

Model roles are a separate, lower layer: named, reusable model configurations, each a model and a thinking level, set once in settings. They are meant to be the way anything in Asterism refers to a model. Agent roles point at them, and so do application features that are not agents, such as session titles and Peek, which use a lightweight utility role. Users can add model roles of their own.

This layering keeps model choice out of daily work. When a better model arrives or a provider changes, the user reassigns a model role once, and every agent role and feature that uses it follows from the next request without being edited. A single conversation can still switch to a specific model when one task needs it.

### History as a tree

Asterism records every session in a local SQLite database, in its own format, independent of any model provider or agent framework. History is a tree rather than a list. Browsing an earlier point does not change anything. Continuing from it creates a branch and keeps the original path, and the session's objects and links are reconstructed as they were recorded at that point.

Branching changes the history path and the arrangement of the workbench. It does not roll back the outside world. Files on disk, the current text of notes, and external services keep their current state. This is deliberate: Asterism records what happened and lets work continue from any point, without claiming to undo effects it does not control.

Long conversations are compacted automatically when they approach the model's context window, and compaction can also be triggered manually. Compaction replaces older material with a summary in what the model sees. The recorded history keeps every original message.

### Paradigms are plugins

The agent experience described here comes from the bundled builtin plugin. It holds no private privileges in the host application. Its resources, tools, views, and settings, and even entirely different ways of organizing agents, load through the same public plugin SDK that third-party plugins use. Asterism calls these ways of organizing agents paradigms. One-to-one assistance is the main paradigm; arrangements such as router and worker, peer collaboration, or a shared blackboard are compositions of built-in resources rather than separate modes.

## Working with several agents

Asterism does not require multiple agents, and a single agent is a complete experience. When work benefits from separation, it offers several ways to arrange it:

- **Direct links between agents.** Linking one agent to another lets the first send messages to the second and investigate its saved conversation. A reply route needs its own link. This suits a known pair, such as an implementer and a reviewer, or a supervisor that follows up with a worker on the user's behalf.
- **Subagent Pools.** A pool runs bounded, delegated tasks in parallel and returns reports. The delegating agent writes a self-contained assignment; the task uses the resources linked to the pool, not the delegator's. Tasks can be steered with additional instructions, cancelled, and given execution budgets, and roles carry delegation policies that limit nesting.
- **Mesh channels.** A Mesh connects Asterism agents through a named channel, including agents in different sessions. Members can discover each other, read task descriptions, and message each other. Agents running in other programs are not Mesh members by themselves; bridging them in is a job for a plugin.
- **Shared material.** Notes, directories, and Todo Lists can serve as a shared surface where agents leave findings and claim tasks. A Todo List is shared across sessions, records who claimed and who completed a task, and notifies exposed agents when tasks are created, completed, or reopened.

In every arrangement, agents keep separate contexts and only reach what is linked to them. A report from another agent is treated as that agent's account, not as access to the underlying files. Messages carry their source, so an agent can tell a user request from another agent's message or a resource event.

Workflows themselves come from the user. Asterism provides the primitives (agents, roles, skills, resources, links); the user decides who does what, how results are handed over, and what counts as done, through role instructions, skills, and task instructions.

## Built-in capabilities

The bundled plugin provides a broad set of resources, and plugins can add more. Some of the main ones:

| Resource | What it does |
| --- | --- |
| Agent | A continuing conversation with its own role, model, context, and links. Can itself be linked to other agents or published to a Mesh. |
| Directory | Real files on disk, with search, verified editing, a Git changes view, and shell commands that start in that folder. |
| Note | Shared Markdown text that lives inside the session, for briefs, checklists, and agreements. |
| Terminal | A live interactive shell (PTY) shared between the user and linked agents. |
| Subagent Pool | Bounded parallel delegation with reports, steering, cancellation, and budgets. |
| Mesh | Channels connecting agents within and across sessions. |
| Todo List | Task lists shared across sessions, with claims, completion notes, and notifications. |
| Timer and Alarm | Countdown or repeating timers and weekday clock alarms that deliver a saved message to agents, so work can start on a schedule. |
| Web | Web search and page retrieval through the search providers the user configures. |
| MCP Host | Access to configured Model Context Protocol servers, including servers that require OAuth, with tool search over large catalogs. |
| Conversations and Chat | Bridges to external chat platforms, so an agent can follow, read, and reply in outside conversations as a configured bot identity. |
| Manual | The application's own documentation, searchable by agents inside Asterism. |

Other parts of the application include:

- **Skills.** Reusable method packages (`SKILL.md` with supporting files) discovered from `~/.agents/skills` and from plugins. Agents see a catalog of names and descriptions and read a skill when it is relevant.
- **Context files.** `~/.agents/AGENTS.md` and an `AGENTS.md` in any linked directory are added to agent context, the same convention used by many coding agents.
- **Templates.** Saved starting arrangements of agents, resources, links, and layout.
- **Structured questions.** Agents can ask the user single-choice, multiple-choice, or free-text questions and wait for the answer without holding a provider request open.
- **Peek.** Ask questions about any agent's conversation without adding them to that conversation.
- **Sharing.** Export a selected part of a conversation as a long image or as Markdown, with optional details such as model and timing.
- **Usage statistics.** A local record of every model request with tokens, timings, outcomes, and estimated cost, broken down by folder, session, model, provider, and purpose. It never stores conversation content. Provider account balances and quotas are shown where the provider exposes them.
- **Scripted tool calls.** Agents can compose many tool calls in one JavaScript script that runs in an isolated QuickJS runtime, with loops, conditions, and concurrency. The script uses the same access checks as ordinary calls.
- **Attachments.** Files dropped into the composer go to the model natively when the model supports that media type; otherwise the agent receives a local path it can open through a linked directory.
- **Command palette.** `Command+K` on macOS or `Alt+K` on Windows and Linux opens application and plugin commands from anywhere.

## Models and providers

Asterism has no model of its own and no subscription. The user connects model providers directly, over the common API protocols that official services, relays, and gateways share.

Most connections take a minute to set up. Built-in presets cover many official providers, subscription plans, and regional endpoints; choosing one fills in the connection and locks the fields that should not change. Any other compatible endpoint can be added as a custom connection. The provider's model list can be imported, and each model's parameters, such as its context window, capabilities, and prices, can be filled in from models.dev. Imported values arrive as an editable draft, and a connection test confirms that a model responds before real work depends on it.

Endpoints do not always behave like the API they imitate, which is common with relays. In Asterism such a difference is fixed in settings instead of waiting for the application to support that endpoint. Every model's parameters stay editable, and a connection can enable compatibility settings that adapt how requests are shaped for that endpoint, for example how thinking is requested or which fields are sent. Asterism sends what is configured rather than guessing behavior from model names, and a rejected request is shown as an error instead of being silently retried another way, so a mismatch is visible and has one place to fix it.

The result is that one model can be reached through an official API, a subscription, or a relay, each configured to match how that service actually behaves, and then referred to everywhere through model roles.

API keys are stored in an owner-only local configuration file and OAuth tokens in operating-system protected storage. A credential can also be a shell command, such as a password-manager lookup, whose output stays in memory and is never saved. Prices are kept per connection, so the same model reached through two services shows separate costs in usage statistics.

## Data, privacy, and network

- Sessions, history, usage records, and settings stay on the local machine. There is no Asterism account, cloud workspace, or server.
- Model requests go straight from the application to the configured providers. Whatever an agent reads is sent to that provider as part of the request.
- Web search, MCP servers, and chat platforms connect only when configured.
- Checking for updates queries GitHub Releases; installers download on request.
- Crash and error reporting through Sentry is off by default. When enabled, it sends sanitized JavaScript error stacks (without user messages or local variables) and native crash dumps.

## Boundaries and what Asterism does not do

These limits are worth knowing before choosing it. Some are design choices that define the product; others describe the current release.

- **Links are not a sandbox.** Links control what is supplied to a model and which operations Asterism's runtime accepts. Shells, terminals, plugins, and MCP servers still run as the current operating-system user. An agent with a terminal or a directory's shell can do whatever that user can do from a shell.
- **Branching does not roll back the world.** Continuing from an earlier point restores the session's arrangement, not files, note text, or external services. Isolated alternatives need separate folders or Git worktrees.
- **Single user, local only.** There is no multiplayer collaboration, cloud sync, or hosted web version. Mesh connects agents inside Asterism; connecting other agent programs or other machines would require a plugin.
- **No built-in workflow engine.** Roles and links organize responsibility; they do not enforce execution order or dependencies. Runtime-enforced graphs or state machines would be plugin territory.
- **Bring your own models.** Using Asterism requires a configured model provider, and provider charges apply.
- **Not an IDE.** Directories have file editing, search, diffs, and shell access, and Asterism works well for coding with agents, but it has no language server, debugger, or inline code completion.
- **Desktop only.** There is no mobile version, and builds exist only for the platforms listed above.
- **Unnotarized macOS builds.** macOS releases currently use a self-signed certificate instead of Apple notarization, so the first launch may require clearing the quarantine attribute.
- **No plugin marketplace service.** Plugins currently install from npm or a local directory and activate after a restart.

## Who it suits

Asterism fits people who already work with AI agents and want more control over how that work is arranged:

- People who want to decide exactly which files, notes, and tools each agent can reach, and to see that arrangement at a glance.
- People running more than one agent at once, such as an implementer and a reviewer, a coordinator with parallel researchers, or agents that keep working in the background across several sessions.
- People who want history they can inspect and branch, kept locally in a format that does not depend on a provider.
- People who use several model providers or relays and want to switch freely, assign different models to different responsibilities, and see where tokens and money go.
- People whose relays, gateways, or regional endpoints do not behave exactly like the official APIs, and who want to fix that in settings rather than wait for the tool to support them.
- People mixing research, writing, file maintenance, and coding, rather than only editing code in an IDE.
- People who want to bring outside chat conversations or scheduled triggers into agent work.
- Developers who want to extend an agent workbench with their own resources, tools, views, or agent paradigms through a public SDK.

It suits less well:

- Someone looking for a hosted chat app with no setup and no API keys.
- Teams that need shared workspaces, cloud sync, or multi-user permissions.
- Anyone who needs untrusted agents contained by an operating-system sandbox.
- Developers who mainly want AI inside their editor, with inline completion and language tooling.
- People who need guaranteed, scheduled automation pipelines with enforced dependencies.
- Users on platforms without a current build, such as Intel Macs, Linux on ARM, or mobile devices.

## How it differs from familiar kinds of tools

- **Compared with chat assistants**, Asterism replaces the single thread with a workspace. Several agents with separate contexts sit next to real files, terminals, and services, and the user decides access per agent instead of per app.
- **Compared with coding agents in an editor or terminal**, Asterism is not tied to one repository or to code. A session can combine several folders, notes, chats, and agents. Access is drawn as links rather than configured as global permissions, and history is a branching tree owned by the application.
- **Compared with agent frameworks and libraries**, Asterism is an application, not code to write. Multi-agent arrangements are built by placing agents and drawing links, while the plugin SDK remains available for capabilities that need code.
- **Compared with workflow automation tools**, Asterism organizes collaboration rather than enforcing pipelines. Timers, alarms, chat bridges, and todo notifications can trigger agents, but there is no node graph that guarantees execution order.

## Getting started

1. Download the installer for the platform from the latest release.
2. Open Settings, add a model provider connection and check that it works, then assign a model to the `default` model role.
3. On first launch, the template list contains **Tutorial**. Starting a session from it opens a guided tour led by an agent that walks through the core mechanics on a small, realistic task: saving shared material, linking a resource in the right direction, branching from history, letting a resource trigger an agent, and saving a template. It stays inside the workbench and does not touch files on disk.
4. After the tour, start a session for a real task: one agent, the folder or note the task needs, and links from that material to the agent.

Inside the application, any agent linked to the Manual resource can answer questions about Asterism from its documentation.

## Extending Asterism

Plugins can add resources, tools, views, settings, provider presets, documentation, and new agent paradigms. They use `@asterism-app/sdk` for host contracts and `@asterism-app/builtin-api` to integrate with the built-in agents, and `@asterism-app/plugin-build` produces loadable artifacts. Plugins install from npm or a local build directory and run as trusted local code. The bundled builtin plugin is built on the same public boundary.

## Further reading

- Source code and README: https://github.com/d3ara1n/asterism
- Downloads and release notes: https://github.com/d3ara1n/asterism/releases
- Manual overview: https://github.com/d3ara1n/asterism/blob/main/docs/manual/README.md
- Core concepts: https://github.com/d3ara1n/asterism/blob/main/docs/manual/concepts.md
- Agent paradigms: https://github.com/d3ara1n/asterism/blob/main/docs/manual/paradigms.md
- Getting started: https://github.com/d3ara1n/asterism/blob/main/docs/manual/using/getting-started.md
- Sessions and history: https://github.com/d3ara1n/asterism/blob/main/docs/manual/using/sessions-and-history.md
- Models and agents: https://github.com/d3ara1n/asterism/blob/main/docs/manual/using/models-and-agents.md
- User-defined workflows: https://github.com/d3ara1n/asterism/blob/main/docs/manual/using/workflows.md
- Resource guides: https://github.com/d3ara1n/asterism/tree/main/docs/manual/using/resources
- Plugin SDK: https://github.com/d3ara1n/asterism/tree/main/packages/sdk
- Website: https://asterism.dearain.dev
