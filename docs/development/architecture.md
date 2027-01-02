# Architecture

Asterism separates application composition, generic host mechanisms, and plugin domains. Each layer has its own responsibility and dependency boundary.

## Technology and processes

Electron hosts a React and TypeScript interface. SQLite stores structured application data, and local files store immutable content. Zod validates boundary data. The runtime translates its model contracts directly to each language protocol. Plugins and stored conversations use Asterism types, not provider messages.

The project uses npm, electron-vite for compilation, electron-builder for packages, and electron-updater for installed updates.

| Process or entry | Responsibility |
| --- | --- |
| Main | Windows, platform integration, data paths, process supervision, and shutdown |
| Preload | Restricted desktop bridge and transfer of the runtime connection |
| Preparation runtime | Storage preparation and recovery before business services start |
| Business runtime | Database, application services, execution, tools, and plugin host |
| Startup renderer | Startup and recovery UI |
| Application renderer | Deferred application composition and workbench UI |

Backend work survives page navigation. Application quit shuts down the runtime before exiting; on macOS, closing the last window alone keeps backend work running. A runtime crash requires an application restart.

The main process resolves the login-shell environment before starting the runtime; Windows retains its inherited environment. Shells, terminals, MCP servers, and plugin child processes inherit the resulting environment. Failure is logged and retains the original environment.

## Composition boundaries

The host and SDK must remain independent of Agent paradigms and import no builtin packages. Agent turns, role resolution, request composition, and conversation behavior belong to their implementing plugins. A plugin can represent an Agent as a workbench resource or choose another representation.

The built-in implementation uses the SDK and `@asterism-app/builtin-api`. External plugins use the SDK and their declared public dependencies. Public API packages do not import implementations, and the SDK imports no host implementation.

Builtin supplies ordinary one-to-one user–Agent assistance as the main paradigm, together with Agent forms and composable capabilities. It is an ordinary bundled plugin that users can disable or replace. Distribution alongside the application grants no special domain recognition, identity, validation, or lifecycle. Contributions use the same plugin mechanisms.

A capability belongs in the host when its meaning is independent of Agent paradigms and it has application-wide configuration or shared state. The host owns that configuration and state; the SDK defines domain types and capabilities; plugins own resources, tools, views, model-facing text, and capability composition. Stateless helpers remain library or plugin code. Interfaces follow current consumers rather than hypothetical feature sets.

Model calls, terminal sessions, and MCP calls are composable capabilities. Builtin can build a conversation card from model calls; another plugin can combine model calls with a terminal in one resource. Shared services do not prescribe card types or a one-to-one relationship between services and resources. Skill and instruction catalogs retain raw contributions with plugin provenance; consuming paradigms determine effective request contents.

Resource-centered composition is the common foundation across Agent paradigms. A paradigm describes a general interaction and organizational model; plugins provide implementation capabilities. Their relationship is not one-to-one. Builtin resources can realize Router–Worker coordination through assistant roles and direct Agent or Mesh communication without a new plugin or execution loop. Additional plugins supply additional capabilities, not a mandatory implementation boundary for every paradigm.

A workflow is the user-defined arrangement of responsibilities, methods, handoffs, and completion criteria, expressed through assistant roles, skills, and workbench resource and link arrangements. It can apply or combine organizational models. The harness describes primitive contracts rather than prescribing workflows. Assigning a built-in Agent to supervise another composes existing capabilities; it does not add a host-owned hierarchy or grant the supervisor additional authority. Compositions spanning implementations use explicitly supported resource, tool, or public domain contracts.

## Sessions and entry ownership

A session spans the time and space of the user's work. Its history is a tree of records. A timeline follows one path through that tree, with the active timeline ending at the execution cursor. The workbench canvas shows the spatial arrangement of resources and the directed links between them. Continuing from a different point in history reconstructs resource presence and links along that path. Each resource determines which of its own state it can restore.

The runtime can reuse frozen workbench state when a record extends its exact cursor without creating, renaming, removing, linking or unlinking resources. Other cursor positions require reconstruction from their own path. A committed snapshot consults that state only when reading resources and only at its captured position. Reuse does not suppress presence checks, record notifications or resource-specific projections. Creation identities learned from committed records identify the owning session, not membership on the current path.

Object views can offer shortcuts to session history. The host resolves a requested record to its parent in the session tree, since adjacent entries in a filtered view can skip other resources' records. These shortcuts share the history panel's availability checks, confirmation, disposal notices, and cursor selection. The plugin supplies the action's wording and manages its local state, such as restoring a message to the composer.

The host owns session identity, titles, history, resources, static resource templates, automatic sleep, archival after sleep, and recycle-bin retention independently of conversations. Its shared deadline service owns process-local absolute wakeups. Plugins own durable schedule state and missed-occurrence behavior.

Home hosts plugin-declared entry interfaces. The plugin owns its controls, business validation, preparation, and session assembly, including the initial title. Backend plugin operations perform that assembly through generic host capabilities. The host retains contract validation, authorization, persistence, and lifetime enforcement.

Session preparation finishes before persistent initialization. A synchronous transaction creates the session, prepared resources, initial records, and retry receipt together. Retry identities belong to the contributing plugin. Attachments retain explicit content authority through preparation and become persistent only through their saved references.

Home displays the sole available entry directly. With several entries, the user chooses one in General settings. An unavailable selection requires a new choice rather than silent replacement. Without an entry, Home explains that a paradigm plugin is required and retains access to templates. Template instantiation uses resource declarations independently of the selected entry.

Automatic naming belongs to the paradigm that defines its triggers and material. Builtin uses Agent-turn triggers and its utility role, then updates the host-owned title through generic capabilities. The host needs no automatic-naming strategy registry.

## Settings ownership

Settings navigation lists host pages, then plugin-declared configuration pages grouped by contributor; Roles, for example, belongs to builtin. Plugins may contribute several pages or none.

The Plugins page holds plugin management. Each management entry separates this run's startup outcome from the next-start selection, so disabling or removing a running plugin shows both facts until restart. A plugin's detail island can open the configuration pages that plugin contributes; settings navigation has no separate plugin list beside its page entries.

## Application networking

Network preferences belong to the host and apply at startup. System proxy mode follows operating-system proxy resolution, including automatic proxy rules. Direct mode bypasses proxies. Custom mode supplies one HTTP, HTTPS, or SOCKS5 endpoint and Chromium bypass rules. Loopback destinations retain Chromium's default direct routing. Proxy credentials are not part of this configuration.

The main process applies the same preferences to application networking, renderer requests, and the updater's separate download session. Runtime fetch requests use a process-wide Undici dispatcher; the main process resolves each destination through Chromium, including destinations reached by redirects. Runtime routing uses the first resolved proxy and reports connection failures. It does not replay requests through alternate proxies or share Chromium's failed-proxy cache.

Model execution, provider discovery and probes, builtin web and usage providers, and HTTP MCP consume this shared runtime transport. Node fetch retains ownership of request bodies, response streams, cancellation, and redirect semantics. Plugins using the default fetch transport participate automatically. Independently configured clients, raw sockets, terminals, and external MCP processes retain their own networking behavior. Application proxy settings do not change the inherited shell environment or provide operating-system traffic interception.

Saving preferences preserves the active process configuration until restart, so in-flight work keeps its transport. Proxy resolution and connection pools end with the task runtime.

## Startup and loading

Startup follows dependency order:

1. Acquire the application lock, initialize logging, and start data preparation.
2. Create the window when host-storage status determines whether saved preferences are usable or recovery UI is required.
3. Finish preparation, resolve the login environment, and start the business runtime.
4. Load packages, open storage, perform startup collection, assemble plugins, and attach resources from active sessions.
5. Report runtime readiness, establish the renderer’s direct connection, prepare frontend plugins, and mount Home.

Data preparation advances by actual work, independently of ordinary startup deadlines. The preparation process sends its result after committing and releasing resources. Main confirms process exit before continuing; an intentional exit does not overwrite an already received result.

The startup coordinator owns stage, failure, and cancellation state. Consumers subscribe before reading current state. Refreshing the page can therefore retrieve an existing failure.

Network services started by plugin tasks can continue after Home appears. Their connectivity is not a prerequisite for the whole application becoming ready.

Deadline values and process supervision belong to the coordinator implementation. A timeout ends its owning startup scope and surfaces failure rather than repeatedly extending a deadline on progress.

Main aggregates its own diagnostics, renderer failures, and child-process output through one asynchronous file logger under the application log directory. Records include startup identity, process, severity, and English diagnostics. Files rotate daily and by size; managed archives expire after fifteen days as rotation creates new files. Logging is independent of business storage, and file logging failures report directly to stderr. Normal application exit waits for child output and queued file writes; this does not guarantee delivery after forced termination or durability across power loss.

Utility-process fatal-error reports supplied by Electron are saved verbatim in a separate diagnostics directory under the application data root. Main writes each report before its supervision handler terminates the child and logs the source, process, failure location, and report path. Report files use owner-only permissions and remain outside log rotation until explicitly removed. They may contain sensitive runtime and environment data; capture does not upload them. A report-write failure is logged without interrupting process failure handling. This preserves reports delivered by Electron, not every possible process termination.

Fatal interface initialization and rendering errors report their JavaScript and component stacks through the trusted desktop bridge into the same log. Reporting these failures is independent of the business runtime connection.

## Plugin build artifacts and native tools

Each application startup discovers the configured packages, validates their prebuilt native ESM `dist/artifact.json` descriptors and dependency graph, and writes `startup.json` during preparation without compiling plugin source at runtime. Storage preparation and the task runtime consume this same captured selection; the runtime imports its captured entries without rediscovering packages. Every renderer, including a recreated window, uses the runtime's captured loaded plugin composition. Plugin management edits describe the next startup and do not change the active renderer composition.

Bundled packages use the ordinary package list, artifact validation, and enablement mechanisms. A plugin can provide its own public export or declare separate public API libraries. Package-name ownership is unique across both mechanisms, and the enabled provider supplies the shared module instance in each environment.

Shared renderer modules, including React, Motion, Radix (`radix-ui`), and the host-styled UI kit (`@asterism-app/sdk/ui`), have one host instance bound through the renderer import map so application-wide state such as context, motion configuration, focus rings, and the overlay layer stack stays single; the standalone builder (`@asterism-app/plugin-build`) consumes that shared host specifier list when bundling renderer entries and rejects private imports of `@asterism-app/ui/*`. Both the built-in plugin and external plugins consume `@asterism-app/sdk/ui` and author local styles with plugin-scoped CSS Modules against host CSS custom properties through the exact same pipeline. The host remains the sole Tailwind v4 stylesheet producer in the document.

Startup captures descriptor paths and public bindings once per launch; a later startup re-discovers installed packages and updated selection candidates and refreshes `startup.json`. Build artifacts contain neither running instances nor service state.

Native helpers such as ripgrep and PTY binaries ship for the target platform outside asar. Runtime execution uses packaged binaries rather than downloading or finding an arbitrary system replacement. Packaging must retain target-specific optional dependencies.

Runtime dependencies with native binaries or package-relative assets stay external to backend plugin bundles and resolve from their physical installed package paths in `node_modules`.

## Storage ownership

Application identity and data layout are centralized. Development and installed runs use separate Electron data directories. Update channels share the installed directory.

| Data | Owner |
| --- | --- |
| Global model, provider, and other paradigm-neutral shared configuration | Host configuration services |
| Roles, Agent configurations, and other paradigm-specific configuration | Owning plugin through generic plugin storage facilities |
| Appearance, language, notifications, Dynamic Island preferences, web server, crash reports, update and network preferences, window cache | Main process |
| Credentials and credential-command expressions | Saved with their owning entry: host configuration or plugin storage |
| Session tree, current data, templates, view state, content roots | Runtime SQLite database |
| Immutable bytes | Runtime content store |
| Usage ledger | Independent SQLite database, migrated with host storage and outside recovery points |
| Plugin-private data | Plugin directory and optional host-managed facilities |
| Recovery points | Data preparation service |
| Chromium data | Electron session storage |

Global configuration survives replacement of the session database. Host connection credentials and MCP OAuth state are saved in configuration; plugin secrets are saved in plugin storage. Literal credentials and credential-command expressions remain with their owning entries. These files and their recovery points can contain sensitive data; they are not sanitized configuration exports.

OAuth is a way to obtain credentials, not a model protocol or an inference endpoint. A model connection selects a registered OAuth adapter independently of its request URL. The model account editor handles transient attempts and commits the resulting credential only when the connection is saved. The adapter interprets the credential stored with that connection, including registration, identity, and renewal rules; the editor handles status and actions without reading OAuth credentials. API keys remain host-interpreted credentials.

Share browser actions and the loopback listener across OAuth consumers, not the service-specific state machines or credential schemas. Providers that use the browser authorization-code flow can share PKCE request construction and the form-encoded token request; plugins consume the same host loopback listener and authorization-code helper and the renderer SDK's shared browser-action UI when OAuth capability is present. MCP delegates discovery and token handling to its SDK, retains the registered callback port, and resumes the server connection after authorization. A browser return acknowledges receipt, not a verified grant.

SQLite has one runtime writer, WAL, and foreign keys. Session deletion cascades its history, cursor selections, current data, views, and content roots. Templates own separate content roots. Folder deletion clears the membership of its sessions and templates.

Message attachments and tool-produced media are backed by the same immutable content store. A message record retains the staged bytes independently of any model request. Image optimization belongs to the [producer](content.md#image-material-for-agents), before staging. A local copy of a non-native attachment gives filesystem tools an ordinary path without exposing the store’s internal layout. Such copies are reconstructible plugin cache data, not owners of original content; they do not belong in the original message or in backups.

Application metadata and historical records share synchronous transactions. Filesystem effects do not participate in a cross-medium transaction. Current local writes use processing order and last-write-wins semantics, without revision-based conflict protocols.

## Data preparation

Design the current model for current needs. If a change leaves the persisted format unchanged, it needs no migration. If a distributed format must change, update the current readers and writers together with a versioned conversion. Compatibility belongs in preparation, not in old fields, fallback branches, or helpers kept in business code. Preparation loads migration entries and hands off only current storage declarations to runtime. Readers consume the prepared format and still validate domain data.

During internal development, incompatible data can be rebuilt within explicitly authorized cleanup scope. The first distribution to users, including sharing a prerelease with friends, establishes the continuous migration obligation. Internal maintainer test releases alone do not establish it.

A version identifies a supported storage format, not an intermediate development state. Until distribution, a step can be revised to compose several independent conversions. Keep each conversion focused on its own data and respect operations that require a dedicated step. After distribution, preserve the step and extend the chain for further format changes.

A development workspace that already reached the target version will not rerun an amended step. If that workspace needs an adjustment, handle it separately with explicit authorization. Its intermediate state does not become a supported migration source.

A migration step is a one-time conversion for each store, not a reusable business abstraction. Use literal SQL, field names, and defaults from the versions that step connects. Model or validate only what the conversion needs. A released step must not change when the current schema, defaults, or business helpers change. Keep the upgrade path working for supported starting versions and verify it with old-format fixtures.

Version the workspace database structure, plugin-private formats, and plugin-owned groups for records and current data independently. A change to a plugin payload is not a change to the workspace schema. Missing files remain absent until their owner creates them. For an unregistered workspace group, matching existing data starts at version 1; an empty group starts at its declared version before the first write. Each workspace group persists its canonical contract set alongside its version. Preparation and startup reject missing registered groups, removed contracts, contracts moved from another registered group, same-version membership changes, and version upgrades that try to add a contract with existing data; introducing a brand-new contract with no saved rows requires advancing the group version.

Migrations form consecutive n-to-n+1 steps. Validate the entire path before conversion. JSON commits with atomic file replacement; SQLite commits changes, membership and version together in one transaction. Record migrations select rows by contract and stamped plugin provenance, preserving record IDs, history positions and content references. Convert the encoding without inventing facts that were not recorded. A payload step may transform each record independently or group the selected records by a key within each session when conversion needs related records. A grouped step receives one group in processing order and returns one payload per record in that order.

A record contract rename is a separate step within the same group, not a removal and addition. Preparation traces the declared names back through rename steps to identify the contracts at each version. This lets it find unregistered history under the original names, validate registered membership and apply payload steps using the names at their input version. The registry stores only current membership. Retained rename declarations reserve historical names to their group during preparation. A rename cannot merge existing histories. It changes only the contract ID on matching records; runtime receives only the current names.

Current-data groups use the same preparation and version checks, but replace owned contract entries per scope rather than rewriting records. Resource-state groups extend the same preparation model to one owned resource kind together with any owned current-data contracts that migrate with it, atomically converting creation state alongside those current-data entries across sessions and templates. Session and object data and their reusable template copies share the format version. Changes to rows, retained-content roots, and the group version commit together; neither the template engine nor the plugin runtime interprets past formats.

Prepare host storage before plugin storage. Host failure opens recovery UI without starting business services. A plugin storage failure disables that plugin for the startup and reports the reason; unrelated plugins continue. This prevents a downgraded package from writing an older payload format into a migrated group, even if the package no longer declares that group.

Before migration, save a complete recovery point of persistent application data with database connections closed. Caches and logs are excluded. Sealed immutable content can share bytes through hard links; unsupported filesystems use copies. Completion metadata is written last. Migrations within one preparation invocation share that point. Cross-invocation reuse is limited to matching transitions when the first migration is host-owned, preserving blocked-host retries without consuming retention slots. A plugin-first invocation always takes a fresh full snapshot because a previous plugin failure could have allowed startup and intervening writes. Repeated plugin-first attempts therefore consume slots in the existing seven-point retention window.

Restoring or starting fresh first preserves current data in another recovery point. Interrupted operations can resume. Restoration pauses required host or plugin migration before recording or applying changes until an explicit retry, avoiding a recovery loop. A paused plugin migration is a preparation failure, not a plugin-local failure. The pause marker survives plugin inspection; if no migration is required, startup succeeds and clears it. Retention and recovery paths belong to the storage implementation.

Recovery points cover application data, including locally stored credentials and credential-command expressions. External files and service effects are outside that guarantee.

## Direct runtime transport

Main transfers a MessagePort between the renderer and runtime. Business requests and updates use that direct connection; main retains startup, supervision, and shutdown traffic. Both processes ship in the same application build and share the current control-message schema without a separate protocol version.

Closing the workbench destroys its renderer and disconnects its transport. On macOS or with a system tray the application keeps running. Reopening creates a new workbench connected to current runtime state. Without a tray on Windows or Linux, closing the workbench requests application quit. Unsaved workbench edits require confirmation before unloading.

On macOS and Windows an enabled Dynamic Island owns a separate frameless window and runtime port. Each page binds IPC to its own main frame and application URL. The island reuses renderer bootstrap and plugin imports but mounts only its desktop surface. The main process places a fixed transparent stage inside the primary display's work area. Horizontal drags use screen coordinates because the stage itself moves. Only release commits a center as a fraction of the work area width. At an edge the stage stops moving and passes the remaining displacement to the renderer. The renderer constrains the animated surface to fit without rewriting the anchor as the surface changes size. Outside the visible surface and its popovers the window passes clicks through and receives forwarded mouse movement. Mouse drags stay with their original recipient until release. The hidden page observes work without displaying an empty window. Disabling the feature releases the page; closing the workbench does not. Desktop reminders belong to the main process independently of either page and OS notification delivery. The island store persists enablement, pins and horizontal position. Stowing belongs to the island page rather than the selected resource, so it survives an empty selection but not page destruction. Each desktop page has its own preference IPC handlers and renderer cache. The main process applies individual preference writes and publishes the accepted key and value to both pages in processing order.

Quit, restart, and update installation publish an exiting state from the initial request through confirmation and runtime cleanup. The renderer disables its controls through the normal availability state and prevents other interaction without an overlay or native window disabling. Native confirmation dialogs remain interactive; cancellation or failure restores interaction. The window stays visible rather than fading or hiding. Intentional shutdown is separate from backend failure and does not display an unavailable-service warning. Main waits for the runtime's actual process exit without a forced shutdown deadline, and repeated quit requests cannot bypass unfinished cleanup. A stuck cleanup therefore requires external intervention rather than automatic termination. An actual cleanup failure is visible and aborts the current quit, restart, or update installation. Once the runtime has exited, a later explicit operation can proceed without repeating its cleanup; there is no automatic retry.

Commands validate at their owning boundary. Trusted runtime push frames use structured cloning and do not undergo redundant per-frame schema validation.

A connection multiplexes commands, configuration, content transfer, events, calls, and object channels. Disconnection cancels its subscriptions and communication work, releases transfer state, and releases only that connection's session watches. Pending watch admission checks that its connection is still active. Other connections retain their watches, and backend business work continues independently of renderer observation.

All connections watching a session receive its snapshots, history changes and progress patches in order. Opening the session establishes a shared progress baseline for every watcher, not just the requesting page. Sleep and archival release watches. On wake or restore, a still-mounted viewer reestablishes its original observation mode and waits for a fresh baseline.

Other pages receive catalog notifications instead of snapshots and history changes, and no progress patches. When a workbench is present, the notification carries only current resource identities, kinds and titles. This keeps sidebar previews and Dynamic Island membership current without delivering unrelated records or projections. Commit, lifecycle and saved-resource notifications remain global.

The Directory view revalidates live filesystem and Git state from filesystem events and explicit refresh, not periodic queries. Mounted Directory tree/Changes views, diff panels, and file editors share one ref-counted object channel per Directory resource through a watch hub; native subscriptions belong to that shared channel rather than to the resource or session. Explicit refresh keeps working subscriptions, restores missing ones, or opens a new object channel if the old one has ended. A failed watch does not turn into a polling job.

Requests are sent once and are not automatically replayed. Requests have no transport deadline, and main does not probe runtime liveness. The runtime becomes unavailable only when its process exits or reports a fatal error.

When Web access is enabled, main hosts an optional HTTP and WebSocket gateway over the same runtime transport. It serves the renderer document (with its injected import map) and plugin ESM/CSS artifacts over HTTP, and bridges each browser WebSocket to a dedicated runtime connection port using binary wire frames. Revoking a browser session or signing out closes matching active sockets immediately. The gateway speaks plain HTTP without built-in TLS; deployments behind a reverse proxy must terminate TLS externally and preserve both `Host` (for same-origin validation) and `X-Forwarded-Proto` (so session cookies carry the `Secure` attribute over HTTPS).

The gateway serves [file downloads](content.md#browser-downloads) on the workbench listener, always as attachments. Executable directory HTML uses a different origin. The gateway handles mount and unmount messages on the owning socket rather than sending them to the task process. Each explicit mount binds a fresh HTTP port on the configured Web Access interface. The host name comes from the browser-facing workbench origin, not the bind address. Mounts are available over direct HTTP with a DNS or IPv4 host, not an HTTPS proxy or IPv6 literal.

Each mount serves only GET and HEAD for supported static files under a random path prefix. The preview resolves real paths, including directory indexes, within the mounted root. Relative assets stay under the prefix. The workbench frame policy allows the preview path on the same host across ports; each preview limits embedding to the workbench origin. Its document policy allows local scripts, styles and resources but not external connections, nested frames, workers or form submission. A separate port isolates DOM and origin storage, not cookies. When authentication is enabled, every preview request must match the owning Web login. An unmount, owner disconnect or server stop closes the listener and in-flight connections. A separate tab does not extend this lifetime. This service does not supply the desktop offline widget sandbox.

## Current state and streaming

Frontend subscribers establish the stream before requesting current state. Initial state and later changes arrive through the same ordered connection. Resource changes carry current projections; structural changes and cursor moves carry the reconstructed workbench.

Session views share a fixed observation at each read position. Opening a session transfers the complete record metadata tree and captured pending bodies; finalized bodies are read by identity as consumers request them. Metadata supports ancestry, provenance, and navigation without loading historical payloads. Concurrent frontend reads share finalized bodies, and unused bodies can be collected when their readers release them.

Within one frontend session baseline, observations share append positions and a movable timeline index. Each observation keeps its own metadata array, cursor and pending bodies: the session upper bound can extend past the cursor, and a completion can change a record at the same position. A query selects positions synchronously, then reads the corresponding entries from the captured array. Switching branches or replacing the baseline cannot redirect an outstanding read. Agent observers query their own sources and explicit feedback anchors; full paths remain available to readers that need cross-resource checkpoint positions.

Retained frontend interaction state owns drafts and presentation intent, not mounted session observations. Capabilities kept by that state bind only the object identity and their transport services; their closures do not retain view contexts, session controllers, or captured record snapshots. Retention owns disposal callbacks as well as values. Disposers are defined outside mounted hooks so their shared closure contexts cannot keep those observations alive.

Conversation and Room views share one bounded bidirectional residency window over session records: it expands on scroll, evicts distant chunks between high and low watermarks, and jumps directly to a target neighborhood on reference locate. Agent reads count only the reading Agent’s conversation records, retain session metadata anchors across the selected range for feedback and checkpoint boundaries without loading unrelated record bodies, and keep display values and aggregate turn measurements rather than both raw history and decoded presentation. Provider continuation and request-context diagnostics remain in historical records, outside the retained conversation projection, while the Steps view reads an independent logical timeline query decoupled from viewport residency. Tool inputs and results needed by renderers remain display data whose residency follows the active reading window.

Backend and frontend history readers use the same scope, range, identity, provenance, and paging semantics. Backend reads are synchronous within the runtime; frontend body reads are asynchronous and expose loading and failure separately from empty results. Pending observations belong to their captured snapshot and never share a finalized body's cache entry. Reconstructible backend indexes can be released when a session is neither observed nor active, independently of resource attachment and external processes. OS desktop notifications are driven from the main process: plugin translation catalogs sync once when the runtime becomes ready, and the main process evaluates runtime notice events against window focus and notification preferences so background or unfocused sessions still surface localized notifications and route clicks back to the target session.

Storage and memory readers share the same range validation, filtering and paging rules. Runtime reads select positions once within the captured view and load only bodies absent from that observation's cache. Exact IDs restrict membership, not order; range anchors always refer to the unfiltered scope. Committed indexes participate alongside a read-local transaction tail, so rollback cannot leave provisional positions in the index.

Paradigms own their history selection and projection flows; local and remote execution of those flows differ only in how bodies are obtained. A session's record owner applies appended and completed records, captures observations, and shares cached bodies. Views own reading windows and presentation continuity.

Commands return when their action completes, independently of the view update. Each UI entry owns pending state. Input submission identity supports exact retry without duplicating accepted input.

Streaming deltas align by response and block identity. Progress materialization is batched within the response lifetime, and terminal transitions flush outstanding progress. Persistent records arrive before removal of their live counterparts; readers retain the last live observation while the corresponding saved range is loading. Input drafts are display-only; execution uses validated complete inputs.

## Releases and updates

Installed builds discover versions through one anonymous read of the [desktop update index](releasing.md#publish-the-desktop-update-index) on `raw.githubusercontent.com`. Release enumeration belongs to publication, so the size of a check is independent of release history and discovery does not consume the client's GitHub REST API quota. Stable users consider only the stable tag; users who include previews consider the higher of both tags. Neither path downgrades. The selected GitHub Release supplies the platform update manifest, installer and edition.

Checks and downloads use the preference captured at their start. Installation requires an explicit action, normal resource-exit confirmation, and completed runtime shutdown. Main owns the restarting state through cleanup and installer handoff; cancellation restores the ready state, and failures remain visible.

macOS builds use a fixed self-signed identity supplied through CI secrets.

## Trust boundaries

The renderer uses restricted desktop capabilities and direct validated business commands. Main accepts trusted-window main-frame requests. Navigation, browser permissions, and external link opening follow explicit allowlists.

Published Markdown skips raw HTML. Only the preset's authoring vocabulary is available to component syntax; Comark filters the resulting document before rendering. Formulas are typeset locally as MathML and Pele draws Mermaid diagrams without external links or images. Remote images do not broaden script or connection policy.

Resource links define model context and the matching operation scope, not a permission system or an operating system sandbox. Shells, terminals, MCP servers, and trusted plugins run with the current user’s capabilities. Asterism does not implement a general permission model. Auditability comes from attributable records rather than a separate audit layer: history, the usage ledger, and plugin-owned logs take their identity, such as the session, request, tool call, and declaring plugin, from the request context instead of from content a plugin supplies. A new capability becomes auditable by recording its facts through these records.

Credentials are stored in host configuration with owner-only file permissions. External credential managers for user-entered credentials are reached through user-configured commands. Raw credentials remain separate from history and diagnostics.

Unlike local desktop operations, Web access is a network-facing surface with explicit HTTP/WebSocket defenses. It unconditionally enforces `Origin` and `Sec-Fetch-Site` same-origin checks on WebSocket upgrades and state-changing HTTP endpoints even when password authentication is disabled, and sends clickjacking-prevention headers (`frame-ancestors 'none'` and `X-Frame-Options: DENY`). When an access password is configured, it is stored as a `scrypt` hash, login attempts are rate-limited per client address, and authenticated browsers receive persistent `HttpOnly; SameSite=Strict` cookie sessions (`Secure` when served over HTTPS or `X-Forwarded-Proto: https`) whose revocation immediately terminates active WebSockets.
