# Asterism: a desktop agent environment

Updated 2026-12-29

Asterism gives you and your agents a desktop environment to work in together. Each piece of work gets a session, with agents, folders, notes, terminals, and connected services side by side on a canvas. A link makes a resource visible to a particular agent, and what an agent sees it can use. Two agents can share a note while each keeps its own conversation and sees only the tools its own task needs. The session keeps a record of each turn, and you can branch from an earlier point without losing the original path.

Current builds run on macOS (Apple Silicon), Windows (x64), and Linux (x86_64). Asterism is free and open source under the MIT license. It doesn't require an Asterism account, stores session data locally, and connects directly to the model providers you configure. English and Chinese are available today, and plugins can ship their own translations.

This article explains what Asterism is, how working in it feels, what it includes, where its boundaries are, and who it suits. Links at the end lead to the source code, the full manual, and the downloads.

## The idea in one paragraph

Asterism gives you building blocks without prescribing a workflow. You can start with one agent using a model provider you configure, without installing or launching a separate agent CLI. Choose how the agent works with you through its role, give it reusable methods through skills, and link the resources it needs. For example, link a terminal when you want to share a shell with the agent. The name refers to a recognizable pattern of stars: objects become meaningful through how a person arranges them.

## How working in Asterism feels

Suppose you're preparing a release. Start with one agent and link it to the project folder and a note with the release brief. If you want a separate review, add a second agent to the same canvas and link the materials you want it to see. The writer can then send the reviewer a draft through an agent link, and the reviewer can send feedback over a link of its own. They share the materials you give them, but each conversation follows its own task.

While agents work, the canvas shows which objects are busy, which agent needs attention, and which tool call touched which object. Tool calls expand inline in the conversation for inspection. If an approach turns out wrong, the user opens History, picks an earlier turn, and continues from there. The earlier path stays intact as another branch, and the session's cards and links return to how they were at that point.

A finished arrangement can be saved as a template, so the next similar task starts with the same agents, resources, and links already in place.

## Core concepts

### Sessions and the canvas

A session is a piece of ongoing work: its inputs, objects, relationships, and history. Objects appear as cards on a canvas and can also open as focused panels (islands) beside it for reading, editing, and conversation. Moving, folding, or hiding a card changes presentation only. Sessions can be grouped into colored folders, put to sleep, archived to a recycle bin, and archived automatically after a chosen period of sleep.

Switching to another session does not stop the work in the first one. Background agents, timers, and terminals keep running until the session sleeps, is archived, or the application exits. A sidebar indicator shows which sessions have running work, and separate notices show results, errors, and requests for attention.

### Resources, links, and visibility

Everything an agent can use is a resource with an identity and a type, for example a directory, a note, a terminal, a web search provider, an MCP host, a todo list, or another agent. A link makes a resource visible to a receiver, usually an agent, and a visible resource is a usable one. Links are directed: linking a folder to an agent gives that agent the folder's tools, and the reverse direction is a separate decision.

The reverse direction has its own meaning. Exposing an agent to a resource lets that resource deliver events to the agent or publish it somewhere. For example, exposing an agent to a timer makes the timer's message arrive as input to that agent, and exposing an agent to a Mesh channel makes it a discoverable member of that channel.

A path or URL mentioned in a message is information, and a card on the canvas is a view for the user; neither puts an object in an agent's context. Only links determine which objects are supplied to a model. The runtime accepts operations on exactly those objects, so what an agent is shown always matches what works when it acts. Choosing what each agent sees keeps it focused on its task and is how arrangements of several agents are put together. It is not a security mechanism (see the boundaries below). Each model request captures its links and configuration when it starts, so changes made mid-response apply from the next request. An Access panel lists, per receiver or per resource, exactly what is linked.

### Agents, roles, and models

An agent on the canvas is a continuing conversation with its own model context. Several agents can share a session without sharing context or links.

An agent role defines both a responsibility and a way of working. With the same model and project folder, one role might ask the agent to propose a fix and wait for feedback, while another asks it to carry the fix through testing. Role instructions guide the conversation across requests. A request to wait is a behavioral instruction, not a software lock on editing.

The default conversation role, `general`, gives brief guidance on finding resources and reporting progress. Asterism also includes roles for code review and research. Users can edit these roles, write their own, or import a shared role. Importing a role does not install tools or skills, link resources, or configure a model provider.

Alongside optional instructions, an agent role specifies a default model role, resource and delegation policies, and whether other agents may create it or delegate to it. Delegated tasks name an agent role, so a delegating agent asks for a kind of help rather than a particular model.

Model roles are a separate, lower layer: named, reusable model configurations, each a model and a thinking level, set once in settings. They are meant to be the way anything in Asterism refers to a model. Agent roles point at them, and so do application features that are not agents, such as session titles and Peek, which use a lightweight utility role. Users can add model roles of their own.

This layering keeps model choice out of daily work. When a better model arrives or a provider changes, the user reassigns a model role once, and every agent role and feature that uses it follows from the next request without being edited. A single conversation can still switch to a specific model when one task needs it.

### History as a tree

Asterism records every session in a local SQLite database, in its own format, independent of any model provider or agent framework. History is a tree rather than a list. Browsing an earlier point does not change anything. Continuing from it creates a branch and keeps the original path, and the session's objects and links are reconstructed as they were recorded at that point.

Branching changes the history path and the arrangement of the workbench. It does not roll back the outside world. Files on disk, the current text of notes, and external services keep their current state. This is deliberate: Asterism records what happened and lets work continue from any point, without claiming to undo effects it does not control.

Long conversations are maintained automatically when they approach the model's context window: context pruning trims redundant tool exchanges from what the model sees, and compaction replaces older material with a checkpoint summary or native provider checkpoint. Compaction can also be triggered manually. The recorded history keeps every original message.

### Paradigms are plugins

The agent experience described here comes from the bundled builtin plugin. It holds no private privileges in the host application. Its resources, tools, views, and settings, and even entirely different ways of organizing agents, load through the same public plugin SDK that third-party plugins use. Asterism calls these ways of organizing agents paradigms. One-to-one assistance is the main paradigm; arrangements such as router and worker, peer collaboration, or a shared blackboard are compositions of built-in resources rather than separate modes.

## Working with several agents

Asterism does not require multiple agents, and a single agent is a complete experience. When work benefits from separation, it offers several ways to arrange it:

- **Direct links between agents.** Linking one agent to another lets the first send messages to the second and investigate its saved conversation. A reply route needs its own link. This suits a known pair, such as an implementer and a reviewer, or a supervisor that follows up with a worker on the user's behalf.
- **Subagent Pools.** A pool runs bounded, delegated tasks in parallel and returns reports. The delegating agent writes a self-contained assignment; the task uses the resources linked to the pool, not the delegator's. Tasks can be steered with additional instructions, cancelled, and given execution budgets, and roles carry delegation policies that limit nesting.
- **Mesh channels.** A Mesh connects Asterism agents through a named channel, including agents in different sessions. Members can discover each other, read task descriptions, and message each other. Agents running in other programs are not Mesh members by themselves; bridging them in is a job for a plugin.
- **Rooms.** A Room gives several agents inside one session a shared discussion timeline stored on the session's history tree, waking only the exposed agents mentioned in a message.
- **Shared material.** Notes, directories, Todo Lists, and Project Boards can serve as shared surfaces where agents leave findings and track work. A Todo List is shared across sessions, records who claimed and who completed a task, and notifies exposed agents when tasks are created, completed, or reopened. A Project Board tracks structured single-session work with a goal, parallel groups, dependency order, and review/refine loops along the session timeline.

In every arrangement, agents keep separate contexts and see only what is linked to them. A report from another agent is that agent's account; checking the underlying files takes a link to them. Messages carry their source, so an agent can tell a user request from another agent's message or a resource event.

The user decides who does what, how results are handed over, and what counts as done. Built-in roles and skills offer starting points. Plugins can add capabilities or execution behavior when the available tools cannot support the desired workflow.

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
| Room | Shared discussion timeline inside one session with selective mention wakeups. |
| Project Board | Structured single-session task graph with goals, groups, dependencies, and review/refine cycles. |
| Todo List | Task lists shared across sessions, with claims, completion notes, and notifications. |
| Browser | Interactive browser surface backed by the desktop host for inspecting and working with web pages. |
| Timer and Alarm | Countdown or repeating timers and weekday clock alarms that deliver a saved message to agents, so work can start on a schedule. |
| Web | Web search and page retrieval through the search providers the user configures. |
| Session Manager | Cross-session browsing, history inspection, and lifecycle management. |
| MCP Host | Access to configured Model Context Protocol servers, including servers that require OAuth, with tool search over large catalogs. |
| Conversations and Chat | Bridges to external chat platforms, so an agent can follow, read, and reply in outside conversations as a configured bot identity. |
| Manual | The application's own documentation, searchable by agents inside Asterism. |

Other parts of the application include:

- **Skills.** Reusable method packages (`SKILL.md` with supporting files) discovered from `~/.agents/skills`, plugins, and linked resources such as project directories. Agents see a catalog of names and descriptions and read a skill when it is relevant.
- **Context files.** `~/.agents/AGENTS.md` and an `AGENTS.md` in any linked directory are added to agent context, the same convention used by many coding agents.
- **Templates.** Saved starting arrangements of agents, resources, links, and layout.
- **Structured questions.** Agents can ask the user single-choice, multiple-choice, or free-text questions and wait for the answer without holding a provider request open.
- **Peek.** Ask questions about any agent's conversation without adding them to that conversation.
- **Sharing.** Export a selected part of a conversation as a long image or as Markdown, with optional details such as model and timing.
- **Usage statistics.** A local record of every model request with tokens, timings, outcomes, and estimated cost, broken down by folder, session, model, provider, and purpose. It never stores conversation content. Provider account balances and quotas are shown where the provider exposes them.
- **Scripted tool calls.** Agents can compose many tool calls in one JavaScript script that runs in an isolated QuickJS runtime, with loops, conditions, and concurrency. The script reaches the same linked resources as ordinary calls.
- **Headless CLI.** Run the same core runtime and plugin commands from the command line without opening a window, either attached to a running desktop instance or standalone on Node.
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
- The desktop app checks a static update index on GitHub and downloads available updates from GitHub Releases. You choose when to restart and install.
- The Plugins view reads a public catalog. Opening npm package details can send the package name to public npm services, even if the package was installed from another registry.
- Basic error reporting to Sentry is on by default for fresh installations and can be declined on first launch or turned off in Settings → About. Reports include the app version, generic error types, filtered app stacks, and known crash reasons. Sentry can see the connection's IP address. Native crash dumps are a separate opt-in and can contain sensitive memory contents such as conversations or API keys.

## Boundaries and what Asterism does not do

These limits are worth knowing before choosing it. Some are design choices that define the product; others describe the current release.

- **Links are not a sandbox.** Links decide what an agent sees, to keep its context on the task; they are not a permission system. Shells, terminals, plugins, and MCP servers still run as the current operating-system user. An agent with a terminal or a directory's shell can do whatever that user can do from a shell.
- **Branching does not roll back the world.** Continuing from an earlier point restores the session's arrangement, not files, note text, or external services. Isolated alternatives need separate folders or Git worktrees.
- **Single user, local only.** There is no multiplayer collaboration, cloud sync, or hosted web version. Mesh connects agents inside Asterism; connecting other agent programs or other machines would require a plugin.
- **No built-in workflow engine.** Roles and links organize responsibility; they do not enforce execution order or dependencies. Runtime-enforced graphs or state machines would be plugin territory.
- **One working environment, not per-model workarounds.** Asterism does not split work into rigid modes to restrain models or maintain hidden fallback paths that adapt the runtime to weaker tool use. Protocol differences belong in explicit connection settings; capability differences are handled by choosing a model suited to the work.
- **Bring your own models.** Using Asterism requires a configured model provider, and provider charges apply.
- **Not an IDE.** Directories have file editing, search, diffs, and shell access, and Asterism works well for coding with agents, but it has no language server, debugger, or inline code completion.
- **Desktop and CLI, no mobile app.** Installers exist for the platforms listed above, and a headless CLI runs against the same data directory and runtime; there is no mobile app.
- **Unnotarized macOS builds.** macOS releases currently use a self-signed certificate instead of Apple notarization, so the first launch may require clearing the quarantine attribute.
- **Plugin listings are not security reviews.** The built-in marketplace helps you discover plugins. They install from npm or a local directory and activate after a restart.

## Who it suits

Asterism fits people who already work with AI agents and want more control over how that work is arranged:

- People who want each agent to see exactly the files, notes, and tools its task needs, and to see that arrangement at a glance.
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

- **Compared with chat assistants**, Asterism replaces the single thread with a workspace. Several agents with separate contexts sit next to real files, terminals, and services, and the user decides what each agent sees instead of configuring one app-wide set.
- **Compared with coding agents in an editor or terminal**, Asterism is not tied to one repository or to code. A session can combine several folders, notes, chats, and agents. Each agent's context is drawn as links rather than set by the folder it was launched in, and history is a branching tree owned by the application.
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
