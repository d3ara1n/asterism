# Agent runtime and model execution

The builtin Agent engine owns conversation projection and the execution loop. It controls request iteration and turn boundaries through operations supplied by the container.

Host language model services perform individual generation requests and tool batches from explicit messages and executable tools. Session-bound execution separately captures an access owner's environment and binds the shared resource dispatcher. Multiple conversations can use one access owner without sharing message state or a model-request singleton. The caller supplies each response's conversation position; the model service treats it as opaque correlation.

## Sessions, conversations, and model context

A session can contain several workbench Agents. Its active timeline is the path through the history tree to the execution cursor. Selecting the records for one Agent or one Reactor run on that path gives its **conversation**. Asterism represents these records as input messages, response blocks, tool exchanges, and context maintenance events. A message from another Agent belongs to the receiving Agent's conversation once recorded there.

The builtin Agent engine prepares requests, maintains context, binds the requesting conversation for tools, records model events, accounts for usage and drives retries. Each container supplies the timeline, resource environment, turn policy and feedback. An Agent owns a continuing conversation and drafts. A Reactor owns independent, session-backed runs. A Subagent Pool coordinates delegated tasks with private in-memory conversations, budgets, steering, audit and report delivery.

> **Terminology note.** In informal discussions of history, *session* often stands for the active timeline. In other agent software and in discussions of a single Agent's work, *session* often means what Asterism calls a *conversation*.

For each request, the built-in Agent projects the conversation into model input and supplies the current system instructions and tool declarations. Together they form the **model context**. The target protocol determines how to encode them. For example, OpenAI Responses can carry system instructions in a developer message at the start of `input` or in the separate `instructions` field.

The same conversation can yield different contexts. Compaction can substitute a summary for earlier exchanges, and changing the target model can change which native continuation data the protocol can replay. Both projections preserve the recorded messages and blocks.

## Messages and attribution

An Agent input is a message with ordered text, stored-file, or file-reference parts and one of three sender kinds: user, Agent, or resource event. Resource plugins format event facts as readable text. All three sources share admission, persistent drafts, history records, and execution; sender kind does not select a scheduling path.

Input record provenance identifies the receiving resource. Sender attribution separately identifies a user, a communicating Agent, or an emitting resource. Agent and event senders retain a resource reference and the sender name captured with the input. Trusted plugin code supplies this attribution; direct send derives it from its bound caller. Source attribution does not grant resource access or establish a reply route.

Direct send, Chat, Conversations, Timer, Alarm, Todo List and Room share delivery of Agent messages and resource events. The sender chooses recipients; delivery selects the recipient's action. An Agent receives steering input. A Reactor accepts only those two non-user sources and schedules each input independently. Mesh messages, Project Board notifications and Subagent Pool report delivery do not target Reactors.

Model projection wraps Agent and event messages in escaped source envelopes while preserving user text. UI reads the original body and structured sender. Work requests, compaction, and history investigation use the same source semantics. Provider message roles are an encoding detail: the adapter can encode all three input sources as user-role messages without changing their domain attribution.

Stored-file parts supply immutable bytes to a model request. File-reference parts project as address data and retain their original resource source across communication routes. Sending, accepting, rendering, or editing a reference does not resolve it. A tool that consumes a reference requests bytes from the source independently of Agent message delivery.

SDK events are typed transient notifications. A plugin callback may translate one into an Agent event message, resolve recipients, and submit it. Event publication and resource links do not themselves submit messages or start an Agent loop.

## Turns and input scheduling

A turn groups the inputs an agent handles together. A request is one model response and its tool batch. Blocks are output units, not turn boundaries.

### Reactor runs

The Reactor commits each new input with its run ID as the [record group](timeline.md#record-identity-and-provenance) before enqueueing it. Its live controller starts runs in FIFO order up to the configured concurrency. Each slot belongs to one noninteractive turn through cleanup. Lowering the limit does not preempt active runs. Cancelling queued work removes it without starting a request; cancelling active work signals only that run.

Each run has its own timeline, link observations, maintenance and live feedback. Requests capture the Reactor's configuration and links at ordinary request boundaries. The engine can continue after tool calls but takes no steering and starts no second turn. The final output is a local account, not an implicit send. `update_steps` remains a recorded tool call without an Agent steps HUD.

The run's input, observed link changes, response blocks, tool operations with reports, pruning decisions, full checkpoints (including native continuations) and end record share the group. The live queue is not reconstructed from these facts. An input with neither live work nor a recorded ending appears interrupted, including work still queued at shutdown. Reopening the session or navigating history never restarts it. A new submission is a new decision to act, since even an interrupted run may have caused external effects.

### Continuing Agent turns

The first input in a turn carries `startsTurn`; subsequent inputs in the batch and steering inputs do not. Stop, failure, and explicit continuation retain the turn. A new idle submission or the next batch consumed at a turn boundary begins another turn.

Input submission is an Agent action. Retries retain the submission identity and complete input. An already accepted identity is ignored; preparation may still run before admission detects that duplicate.

Agent creation establishes an empty resource and configuration independently of message submission. Builtin's Home entry composes creation, optional initial resource assembly and links, initial workbench layout, and optional first-message acceptance in one transaction. It runs the same registered input preparers before committing the session, resources, links, and message together; failed preparation leaves no empty session. When an initial message is provided, the initial title is derived from the accepted input and the session opens on the focused Agent island with the canvas hidden; when opened without an initial message, the session lands on the canvas directly with no islands open. This atomic assembly introduces no separate first-message lifecycle or notification.

Idle input commits before execution. A submission requiring idle execution is rejected if the Agent is busy. Other inputs accepted while running enter the persistent Agent drafts collection. Drafts retain full parts, sender, and mode, but are not model context until delivered.

Direct and Mesh sends and resource notifications to an Agent use steering. Only user messages offer follow-up delivery in the composer and draft box. Plugin submissions specify delivery mode independently of sender attribution.

Boundary consumption follows these rules:

- After a response and its tool batch, consume steering inputs in draft order before capturing the next request.
- At a normal or error turn boundary, take all pending steering inputs and only the first follow-up in draft order. Preserve their relative order in the new turn. Each remaining follow-up waits for a separate turn.
- Cancellation leaves drafts and modes intact.
- Deliver messages and remove their drafts in one transaction, including content ownership transfer.
- A history commit failure stops execution rather than starting a request with unrecorded input.

Restoring drafts on startup does not send them. The Agent owns scheduling and runs one consuming loop at a time; host activity tracking also covers cleanup after a loop stops consuming.

The workbench Agent has no request count or execution time limit; a turn continues while responses request tools or steering arrives. Agent configuration budgets apply only to subagent runs.

### Request retries

Builtin retries model requests only before tool execution and for model-origin failures, except responses that ended because of output length (`length`) or content filtering (`content-filter`). Transport failures, HTTP rejections regardless of status, provider stream errors, malformed upstream payloads, premature EOF, empty responses, and other incomplete responses qualify for retry because intermediaries can rewrite statuses or drop connections unexpectedly. Local preparation, configuration, software failures, explicit cancellation, and tool execution do not trigger replay. Consecutive retries have a finite budget and cancellable backoff that honors valid provider delay headers. Subagent request and duration budgets also bound recovery.

Each retry is a new request projected from the current history and captures its own environment. Completed usable blocks remain input; incomplete blocks do not. Recovery does not fabricate a user message or continue an unfinished JSON argument. Provider restrictions on the resulting conversation remain visible as upstream errors. The Agent's live activity represents requesting, generating, tool execution, and waiting to retry.

## Failure summaries and diagnostic details

An execution failure carries a standalone English `message` that identifies the failure and optional `details` that preserve the original exception and response evidence. The error producer or adapter owns this separation. Existing meaningful error messages remain summaries; errors without a message receive a hardcoded summary of their error type at the boundary that translates them. Serialized objects, validation issue trees, response bodies, and stacks belong in diagnostics rather than being used to fill a missing summary.

Third-party exceptions can already embed received values and validation issues in their message. The owning adapter supplies a failure summary and keeps diagnostic text in `details.message` after removing sensitive values. Zod validation failures follow the same separation at execution boundaries. This is semantic error translation, not truncation, first-line extraction, or localization of diagnostics. Error codes, origins, retry eligibility, and original diagnostic data retain their independent meanings.

Execution diagnostics, response termination metadata, and Agent feedback propagate the producer's summary alongside its details. Conversation notices display that message directly; they do not infer an error type, substitute a generic title, or copy raw details into the message. The error-details view and copy action use the producer’s recorded diagnostic text and response evidence. These rules apply to newly produced failures; completed historical records remain immutable.

## Observation boundaries

Input preparation is independent of loop startup. Idle input, steering, follow-ups, and Home's first input all pass through the same action preparers. Preparation can replace or reject an attempt and is distinct from committed acceptance.

The Agent publishes input acceptance only after the new submission and its deduplication identity commit. The notification contains the final prepared input and whether it was queued. Home publishes after the outer session-creation transaction, not from its nested input write. Duplicate submissions and failed acceptance publish nothing.

For a continuing Agent, actual delivery is the append of an Agent input message record. Session record observers see idle delivery during acceptance and queued delivery at a request or turn boundary. A Reactor instead records the input at acceptance even when it must wait. Event subscriptions and record observers are separate mechanisms; receipt notification is not a prerequisite for observing an already committed record.

Turn-end notifications are emitted after the runtime decides whether another turn will run. They include the outcome, turn-opening input identity, ending history position, and a settled flag. For a continuing loop, the position is captured before the next input batch is appended. For a stopped loop, runtime running state is cleared before publication. Steering and tool continuation do not end a turn.

Failures, cancellation, and failure to start execution also report their outcomes. A notification describes an execution boundary rather than sealing the historical turn; explicit continuation can resume the same input and later report another ending. Settled means this loop has stopped consuming, independently of remaining host task cleanup. Subsequent submissions may start another loop before a subscriber handles the notification.

These are transient builtin domain events with the Agent as source. Plugins subscribe through the ordinary SDK event mechanism without introducing another observer registry. Notification handlers do not participate in scheduling. Operation-record completion and resource status retain their separate meanings.

## Request environment

At each request boundary, capture the message path, agent configuration, model target, credentials, resource links, and execution tool and resource policies. The response and its tool batch use that environment through completion.

Changes recorded during a response affect the next request. Captured access does not freeze external file contents.

Tool caller identity separates the resource supplying access (reference and title), the paradigm's role name and its optional opaque execution binding. The builtin paradigm binds each work request to an Agent and its captured timeline through completion of the tool batch, including nested script calls. Concurrent contained Agents can share both a pool and a role without sharing a conversation. The host passes the binding through without inspecting the Agent or using the binding to change resource visibility.

The [builtin Agent service](../../packages/builtin-api/docs/agents.md#read-the-calling-agents-conversation) resolves that binding to a request-scoped conversation view. The SDK session facade remains the interface for workspace state and resource operations. Interaction availability is a separate execution capability.

Resource type policy is enforced centrally by the resource dispatcher. Listing remains resource state discovery. Inspection returns the same state and tool definitions, adding a notice only when the current role is denied. Calls on a denied type return a rejected result before entering the resource tool implementation. Denial feedback names the captured role so a later request under a different role can interpret earlier feedback correctly. Resource policy leaves linked context and top-level tool behavior unchanged.

Each session-bound request acquires shared lifetime holds for its captured directed resource relationships. Independent requests through the same receiver contribute independent holds. Unlink and removal events immediately change history and future discovery. Existing holders keep using the captured instances until their response, tool batch, and cleanup finish. Hold release follows actual completion, including cancellation cleanup.

Request holds do not lock the timeline. The ordinary Agent protects its turn with an object-bound busy task because it writes conversation records. External runtime work can retain resource capabilities without taking that busy scope. Removing the access owner cancels its managed execution; removing an offered resource preserves other owners' captured requests through completion.

The Agent stores selection and activity state, not a second message history. System instructions are rebuilt from the current environment and are not persisted as conversation:

- Infrastructure descriptions explain primitives, inputs, outputs, and request boundaries.
- Agent instructions define its selected role and work requirements.
- Builtin adds `~/.agents/AGENTS.md` and linked-directory `AGENTS.md` files as file context.
- The skill catalog supplies names and descriptions for selective reading.

Host-authored harness text describes primitives and their contracts. The selected Agent role, skills, and task instructions express the user's workflow. The builtin plugin ships roles and skills with detailed procedures while leaving the underlying operations available to other workflows. User instructions retain their meaning, including negative requirements.

A builtin role contributes one configured instruction text to the assembled prompt. It can describe several ways to work, such as discussing a proposal and implementing an agreed change. The model interprets which guidance applies from the conversation. Builtin neither selects a different passage nor changes the available tools when the user asks for a plan. Keep facts that vary with the request, such as the tools available on a linked project, in the environment and tool contracts rather than copying them into portable roles.

When a workflow exposes a gap, separate the missing operation from the policy for using it. For example, `update_steps` publishes an ordered progress list. When to plan and whether to wait for the user belong in the chosen instructions, not in the tool description. If a workflow needs an enforced transition, the plugin implementing that behavior must provide it at runtime. A prompt or a displayed list cannot enforce it.

Context selection guides model behavior toward the user's intended work. Omitting a skill from a prompt does not make its files inaccessible, and hiding a tool does not establish an operating system sandbox. Resource identity and captured access still govern the shared resource dispatcher. Shells, terminals, and MCP operate with the configured user's access; prompt preparation does not attempt to police equivalent operations through those capabilities.

User interaction availability is modeled uniformly as registered interaction providers scoped to either the workspace or a single session. The desktop host registers a workspace-wide provider; interactive headless protocols register session-scoped providers. Execution combines host capability with per-request execution intent (forwarded to child Agents on delegation): tools that require user interaction are exposed only when both hold, while resource creation, resource tools, skills, and prompt assembly remain unchanged. When the last provider covering a session closes, in-flight interaction-requiring tool calls in that session are cancelled automatically.

## Headless runtime and desktop CLI

The desktop utility process and the standalone Node CLI share one core runtime. Host adapters supply networking, web surfaces, workspace interaction, and renderer support. A host with a renderer resolves plugin dependencies in both realms and receives the renderer import map; the CLI resolves runtime dependencies alone. Both expose manuals to plugins and share session activation, including restoration of sleeping resources. Observers can watch a session independently of the surface that opened it.

- **Single-writer lock and attach-or-boot**: Desktop and cold-boot headless runs resolve the same OS-native data root (keeping packaged and development data separate) and contend on one instance lock. A live desktop runtime exposes an owner-only local IPC endpoint authenticated with a per-run token; the CLI attaches automatically when an instance is running and boots in-process otherwise, using the same transport boundary in both modes.
- **Session entries vs. headless commands**: Session entries strictly assemble a session topology (reused by Home views, headless commands, and protocol adapters). CLI-executable operations register separately as headless commands in two forms: structured JSON tasks, and native stdio protocol servers that own raw stdin/stdout while host diagnostics go to stderr.
- **Session activation and live progress**: Plugins inspect sleeping or archived sessions without waking them, explicitly activate sleeping sessions, observe throttled live streaming progress, and answer or cancel pending interaction prompts through public domain contracts.
- **Packaging boundary**: The headless CLI builds independently of Electron and UI dependencies. Desktop installations launch the same build through the bundled Node-mode executable; the standalone headless package ships as a self-contained Node bundle without Electron, Chromium, or React.

Builtin owns structured prompt blocks and their projection. It loads the optional user-level `AGENTS.md` before linked resource context contributed through `@asterism-app/builtin-api`, without creating a resource or changing request capabilities. The host model service accepts neutral source/text blocks; session-bound execution binds captured resource access around it while the requesting paradigm assembles its own prompt and linked resource context. Builtin's ordered request preparers can filter skills and edit blocks before projection. Captured blocks provide identity and origin for diagnostics; their text delimiters do not establish an additional instruction hierarchy.

## Skills

The host skill catalog collects unflattened sources from the user's `~/.agents/skills` directory, global plugin declarations (directory-backed or virtual providers), and peer resource-skill providers registered against any resource contract independently of the resource's owner plugin (for example, Builtin's `.agents/skills` provider for Directory). Filesystem packages declare metadata in `SKILL.md` frontmatter; the host preserves all parsed frontmatter keys without stripping unknown fields so paradigms and plugins can interpret additional metadata without SDK changes. Virtual providers supply the same metadata without requiring a directory on disk and may publish targeted refresh notifications. Instruction contributions are fixed text registered during plugin setup. The host stamps provenance (contributing plugin and, for resource skills, the resource instance) and removes plugin contributions with their owner's lifetime.

Discovery runs at startup, explicit refresh, or single-source notification. Resource-contributed sources choose whether to cache until refresh (default for directories) or read live (default for virtual providers), with per-provider failures isolated as source issues. Global skills reflect host-persisted enablement from Settings (retaining disabled entries across deletions or disabled plugins); resource-contributed skills are always enabled while their resource is linked. The host exposes raw sources (including disabled entries for browsing and preview) and same-source duplicate diagnostics, answers resource-scoped queries, and routes reads through the owning provider without knowing which paradigm consumes them. Builtin caches one flattened global catalog per host snapshot and overlays linked-resource skills on top, replacing lower-priority entries whole (linked resources above user sources above plugin sources above builtin), excluding disabled winners, resolving conflicts deterministically, and sorting by name.

Each request passes the full effective catalog (global plus linked resources) to preparers, then omits manual-only skills (`disable-model-invocation`) when projecting the catalog into the model prompt. `skill_read` resolves against the caller's captured links and full current effective catalog without blocking manual-only skills. Prompt preparers and manual-only flags control prompt visibility; they do not restrict skill reading. Relative paths remain within the skill package (including resolved symlinks for filesystem-backed packages). Reading returns ordinary tool output; it neither executes scripts nor establishes resource links.

`skill_refresh` rebuilds discovery and reports counts and issues. Later reads use the refreshed catalog, and subsequent model requests present the updated list. File reads expose actual filesystem failures.

## Execution state

Agent state combines its current-path records with the in-memory loop and interruption positions:

| State | Meaning |
| --- | --- |
| Empty | No input on this path |
| Running | The loop is consuming work, including model calls, tools, questions, or compaction |
| Completed | The latest response after input has every ordinal through its successful generation termination, all complete, no tool calls, and normalized stop |
| Incomplete | Input exists but that completion condition is unmet |

Transient failures without output can retain an interruption position and expose continuation. Restart clears that transient state and derives what remains from recorded facts.

Resource busy state and sidebar notifications are separate mechanisms. Neither substitutes for Agent execution state.

Request occupancy prevents history cursor movement but does not itself mark the access owner busy. Resource-owned tasks and actions determine busy state. Model progress reaches the caller's observer; an optional workbench output sink displays only the events the caller sends to it.

## Tools and captured access

Top-level tools register statically during assembly. The host reserves resource discovery, dispatch, and script orchestration; linked resource tools are discovered through the request's captured links, support relations, and policy rather than added to the protocol tool list. Resource changes do not mutate declarations during a response.

Inspection and dispatch use the same captured capability view. `resource_call` routes a structured input by resource ID and tool name, then validates `args` and `target` against the selected contracts. Each is a JSON object or null, as allowed by its schema. `resource_call_text` takes the routing identity from the first line and passes the remaining text unchanged, including whitespace and an empty body. Both routes check access and tool support before entering the implementation and use the same scheduler. Inspection exposes the input kind so callers can choose the route without probing.

Model-facing timeout and duration inputs owned by Asterism use seconds. Timeouts for waits, commands, and scripts are optional, with no implicit deadline when omitted. Execution boundaries convert them to milliseconds for runtime timers. Observed timing and elapsed-duration statistics retain millisecond precision; epoch timestamps remain distinct from duration inputs. External tool contracts retain their declared units.

Link notifications carry resource identity. Listing returns resource-owned state alongside identity. Default inspection brings together the resource implementation's optional `guidelines`, live state, visible one-hop links, and the full tool catalog available in the captured capability view. Resource guidelines explain behavior across operations alongside the facts needed to apply it. They are static per kind and delivered on demand, so discovery never depends on seeing an earlier attachment or on injecting instructions into each request.

The host assembles these fields without interpreting resource-specific state. Inspection filters current incoming and outgoing links to the caller's captured scope plus `"self"`. The `state` view retains state and links; `schema` supplies call and result schemas without state or links. Neither specialized view includes resource or tool guidelines.

Plugin tool policy filters plugin top-level and resource-tool names. It does not turn the reserved host discovery entries into grants of access.

Tools can declare that execution requires user interaction. Noninteractive environments exclude those tools from declarations and resource inspection and reject calls before entering their implementations. Dual-mode tools receive the environment's interaction capability. Result rendering is independent: a data-producing tool can execute without mounting its view.

Overrides follow configured plugin order. The distribution initially places builtin first in the ordinary package list. Top-level names and resource-tool names resolve independently. A later tool declaration replaces its whole definition; a later implementation replaces the same resource-type/tool pair. Referencing a replaced contract does not reactivate it.

Invalid duplicate identities within a plugin fail assembly. Historical results retain the actual implementation identity selected for that call.

## Tool batches and outcomes

Only a normally completed response with complete inputs starts tools. Drafts are display and history data, not executable inputs. Previews may parse incomplete structured JSON tolerantly or show freeform text as received without promoting either to a complete input.

The host publishes complete tool inputs before starting the batch, then validates, binds invocation context, executes, and delivers outcomes to the caller's record consumer. The consuming paradigm can begin operation records for these inputs and complete them with the outcomes. One request-scoped scheduler accepts direct calls and script child calls. Sequential operations execute in submission order relative to other sequential operations; parallel operations can overlap both parallel and sequential operations. Dependencies require waiting before submitting the dependent call. Independent requests retain independent scheduling scopes. The host waits for the batch to finish before returning the request result. Completion order does not change historical positions or model result pairing.

Progress publishes validated current output without writing history. A final outcome records actual implementation, timing, display data, and model projection. The six outcomes are success, rejection, failure, cancellation, partial result, and unknown effect.

Omitted failure data can retain the last valid progress; explicit null clears it. Late publication after completion has no effect. Unknown writes do not imply rollback.

`toModel` runs at termination. Adapters consume that saved projection, not GUI data. File outputs transfer through content ownership and are delivered for successful or partial outcomes.

Temporary conversations can retain tool attachments in an independent content scope and supply that reader to later requests. Timeline writers and temporary owners acquire their own references before the request handoff closes. Concurrent requests through one access owner have independent handoff holds.

Tool outcomes feed the Agent’s next request; a failed or cancelled tool does not itself terminate the Agent loop. Cancelling the whole Agent propagates through its current work.

## Resource script execution

`resource_script`, Directory `exec`, and the built-in `write` implementations separate parameters from a freeform body with a mandatory `--` line, even when the header is empty. This boundary preserves leading whitespace, line endings, and any further delimiter lines in the body. The executable tools share a parser for the optional timeout in seconds. The write implementations share a parser and each enforces its own selection rule. Directory requires a path, Todo List requires a task ID, and Note takes no parameters. An empty write body represents empty content. Resource routing consumes only its own address line. Other freeform tools define their own syntax.

Resource orchestration evaluates an async JavaScript body in a fresh QuickJS WebAssembly runtime on a worker thread. A local resource handle binds the resource ID and the method name selects the tool, so the method takes only `{ target, args }` for a structured tool or the text body for a freeform tool. Script bindings for other top-level tools also take their declared input, without provider wrappers. The bridge uses the ordinary dispatcher for access checks, scheduling, and result projection. Resource instances and session capabilities stay in the host. Runtime memory is bounded, and cancellation interrupts computation independently of the worker's event loop.

Scripts are noninteractive execution surfaces. Tools requiring user interaction remain available to direct interactive model calls; script bindings omit them, and resource dispatch rejects them before implementation entry. Inspection exposes their interaction requirement. Tools supporting both modes receive the script's noninteractive context while retaining the captured request's other capabilities.

Script calls expose a dedicated completion result: `kind`, encoded `data`, and the applicable `error` or `message`. The host selects these fields explicitly, so invocation metadata and future additions to internal outcomes remain outside the script API. The ordinary dispatcher still computes the model projection once at completion. The worker receives its text separately and associates it with the public result in a private weak map; synchronous `text(result)` retrieves that saved text without executing the tool or rerunning its projection. Returning or logging the result itself serializes only public fields.

The association follows object identity: copies and JSON round-trips are ordinary data, and `text` reports a type error for them. Mutating public data does not change the completed projection, and file parts are outside the text helper's output. The association lasts only for that script; direct tool outcomes retain their saved projections in history.

Explicit script logs capture JSON snapshots at emission time and enter the host's progress snapshots in arrival order. Root and nested undefined values become the string marker `[undefined]`; unsupported root values and serialization exceptions become a log diagnostic so probing a result does not itself terminate the script. Exceptions while evaluating an argument occur before the logger runs and retain ordinary JavaScript semantics. Return-value serialization remains strict. Logs already received by the host survive script failure, timeout, or cancellation.

Child calls retain identity, timing, terminal outcome, and diagnostic summaries in the outer result. Their arguments and outputs remain temporary unless explicitly logged or returned. Progress replaces the current complete snapshot of call summaries and logs; the final snapshot preserves actual outcomes after outstanding calls have been cancelled and settled. Worker, runtime, listeners, and execution timers belong to the script scope. External resources retain their own lifetimes, and completed effects survive script termination.

The model projection separates the return value (`result`), explicit `logs`, and non-successful child diagnostics (`errors`). It derives the diagnostics from the final call summaries, even when the script ignored a child outcome or ended before awaiting the call. Child status does not replace script status: the outer tool outcome reports the script's own failure or cancellation separately. The persisted data shape remains independent of this projection.

## Questions and communication

`ask_user` waits after model response completion, without keeping the provider request open. User waiting has no default deadline. View unmount, operating-system sleep, and navigation do not answer or cancel it.

Answers validate against the original question identities, types, options, and required fields. Optional skips are explicit. Recommendations do not create a default answer. Cancellation returns a cancelled tool outcome, while stopping the Agent cancels the enclosing work.

Closing a question view differs from cancelling the question. Submitted answers become the saved outcome; drafts stay out of history. Runtime restart need not recover waiting promises.

Direct `send` to an Agent or Reactor invokes input admission with host-bound sender identity. Acceptance is distinct from completion. An Agent's `wait` tool waits for that Agent to settle; timing out the wait leaves the target running. Reverse communication requires a reverse link.

Automatic session naming uses actual user input. Agent and event messages retain their own attribution and do not become user requests for naming.

Peek reads a fixed target-agent history snapshot through an independent utility-model investigation. The Agent paradigm owns the shared investigation service, consumed by resource tools, renderer interfaces, and third-party plugins. It does not run the target Agent or inherit its tools. Tool outcomes identify the snapshot, report, query trace, and actual model usage.

Each investigation captures fresh target records and accepts explicit prior Peek exchanges as separate context. The service retains no conversational state. Mesh and direct resource tools perform independent single-call investigations; the explanation panel owns temporary question/report history and accumulates it across follow-ups without appending to the main timeline. Retrieval calls and model continuation data belong only to their current investigation. Streaming and final-result clients share the same execution and cancellation boundary. Closing the panel cancels its current investigation while retaining received reports in temporary view state.

## Model input and protocol adaptation

Model input parts are ordered text or stored-file parts backed by immutable ContentRef values. Resource FileRef values reach this layer as projected text, not binary input. The frontend submits the identified media type for stored files; the server determines whether it accepts that input. Adapters preserve file bytes and media type in the appropriate wire format instead of applying a local media support list.

Language model protocols are a closed, host-owned registry: OpenAI Responses, OpenAI Chat Completions and Anthropic Messages. Plugins use `languageModels` and cannot register or alter protocols. The host captures configuration, credentials and identity at the request boundary, resolves input content, projects history and merges compatibility settings. Each protocol encodes the resulting domain input directly, including native continuation data and tool declarations. A model ID addresses a model; it does not select an encoding policy.

The host sends HTTP requests through fetch without automatic redirects or retries. `eventsource-parser` frames SSE; the protocol interprets JSON events, including events without an SSE name. The receiver records response identity, HTTP metadata, timing, usage and the provider's stop reason independently of progress rendering. It drains trailing usage after a stop reason. An early consumer exit or a later failure does not erase acquired measurements. EOF without a provider stop yields an interrupted stream, not a provider-reported finish reason. HTTP errors retain the response body and filtered headers; stream diagnostics distinguish actual HTTP status from errors inside a successful HTTP response.

Streaming and tool execution share one invocation. It checks part and call identity, part lifetimes and final input kinds before exchange transformers and checks the resulting stream again when content was transformed. Provider violations are model failures; malformed transformed events are software failures. Transformers can change content but must preserve the terminal reason. The invocation publishes the provider’s original finish metadata and measurements, not the transformed copy. A finish event is evidence, not permission to start tools: both streams must drain successfully, ordinary generation must stop normally and every part must be closed. Limits and refusals can leave drafts open; streaming consumers can still use partial text. Native compaction has its own protocol-defined checkpoint contract instead of ordinary response parts.

Responses execution always encodes a complete stateless request. With WebSocket preferred, the transport derives a `response.create` event from the complete request object. Incoming JSON feeds the same Responses decoder as HTTP, without SSE framing. It does not report synthetic HTTP status or headers. Only a completed response on the same idle connection can supply a `previous_response_id`. Reuse requires a matching provider, endpoint, credentials, headers, model and caller-supplied conversation identity. The request options and the entire prefix, including the replay of the previous output, must match the current projection. Otherwise the socket carries full input. No socket state participates in history selection, compaction or restoration.

A model response releases its socket before tool execution. Idle expiry and idle disconnect discard the prefix without triggering recovery. A connection failure during an attempt surfaces through ordinary request diagnostics and starts a five-minute HTTP cooldown shared by that provider route and credential. Authentication and rate-limit rejections, provider error events, and cancellation do not trigger cooldown. Only the caller's retry policy can start another attempt. Expiry allows the next request to try WebSocket; there is no background reconnect. Request timing distinguishes HTTP, HTTP during cooldown, full WebSocket and incremental WebSocket.

Credential-bearing requests require HTTPS and reject redirects. Unauthenticated connections omit credential headers. Caller identity headers remain separate from model content and resource visibility. Request identity keeps workspace attribution strictly separate from upstream cache and routing affinity: workspace session identity never falls back to HTTP affinity headers or cache keys, so callers that want cache or routing affinity pass a conversation identifier explicitly. OpenAI Responses sends its prompt cache key from that identifier by default (configurable to omit), and the affinity-header compatibility pack maps it to a configured HTTP header while rejecting reserved authentication and transport headers.

Each request projects public history toward its target model. Native continuation data is a flat record whose shape belongs to the producing protocol, recorded with that protocol's continuation format. It is reusable only when the target has the same provider, protocol, endpoint, and model scope and the same continuation format. Crossing that boundary drops inapplicable native data without rewriting history. Shared projection controls origin eligibility, the reasoning capability and call/result identity. Only the target encoder selects native fields and determines whether a reasoning part has a representation.

Tool history preserves the Asterism input kind and value, not the provider's call encoding. A missing argument document is not an empty object. In Messages an explicit initial empty object is the input only when no argument deltas follow. Responses projects freeform inputs as native custom-tool calls; Chat Completions and Messages use a function with one string field. The adapter removes that envelope before execution or recording and does not surface partial envelope JSON as a text draft. A different protocol can encode the same saved call according to its input kind while keeping the call and result paired. Call IDs transform deterministically when required.

Structured tool parameters have explicit root types. Top-level parameter schemas project without references or definition tables for provider compatibility; recursive or named schemas fail projection rather than lose their constraints. Resource inspection returns self-contained schemas with references where needed. Validation uses the original contracts. Arbitrary JSON values inside objects and results project as the open schema without expanding recursive structure.

Chat Completions decodes the selected reasoning delta field into separate thinking blocks. Historical reasoning is projected separately, only when replay is enabled for the target. Chat sends tool-result files as structured parts on the tool message and leaves acceptance of this extension to the endpoint. The explicit `toolFilesAsUserMessage` compatibility setting instead sends the files in a following user message, with a reference in the tool result.

Providers decide whether to accept attachments in the projected request. Rejections are exposed as request failures; the host does not replace attachments with notices or resend a reduced request.

Reasoning text and summaries are distinct public data. Protocol-specific signatures and encrypted continuation never replace that text. The reasoning switch controls reasoning participation; explicit off requests disabled thinking, while an unset level leaves the upstream default after inheritance.

## Diagnostics and measurement

Completion extensions attach typed domain data to the response’s actual completion-bearing block. Agent request diagnostics describe the sent system sections and tool names, not replayable prompt bodies or schemas.

System text counts are Unicode character measurements. Provider token usage cannot be apportioned into prompt sections by guessing.

Request timing begins after request preparation and ends at model response termination, excluding subsequent tool work. Monotonic elapsed time supplies durations; wall-clock timestamps identify dates. First and last content offsets include meaningful text, reasoning, and argument increments.

Reported output usage includes reasoning where the protocol reports it. Derived rates and costs preserve unknown values and avoid double counting.

Error details preserve actual messages, response status, filtered headers, response body, and available causes. They omit request headers and bodies. Authentication header construction never forwards an exception containing the rejected value. The model adapter masks literal echoes of the resolved credential in diagnostics and response metadata before those values leave the request, including JSON-escaped text and nested causes. Normal model content and protocol continuation data are not scanned. Generation failures with output are retained in that response's termination metadata; failures without output remain transient feedback. Diagnostic origin describes failure provenance independently of retryability or feedback placement. Request errors do not make already completed content invalid.
