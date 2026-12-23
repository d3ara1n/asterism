# Extend built-in Agents

The built-in public API lets plugins integrate with existing Agents without importing their implementation. The integration owns its business state and external relationships; builtin owns input admission, conversation history, and Agent execution.

## Extend the domain you need

Use an Agent when the work belongs in a continuing conversation. Choose a Reactor when each delivered event or message needs an independent turn with the same role and resource access. A plugin that needs its own execution model can instead compose host capabilities without adopting either scheduling policy.

Follow the target release's public domain exports into its declarations and the shipped integrations. Import those same contracts and verify with the provider enabled; a copied declaration is not a fallback for a missing provider.

## Make messages readable and attributable

Sender attribution explains where input came from independently of the Agent that receives it. It is not authority to access the source or a guarantee of a reply route. Preserve that distinction when bridging external systems or forwarding another Agent's message.

Keep the body useful as ordinary readable text. For example, a pull-request notification can state the repository, change, author, and URL. The integration understands those facts and should explain them; the receiving Agent's instructions supply its responsibilities. A domain event does not need a private machine payload disguised as a message.

Separate machine-useful event metadata from the explanation shown to people. Put useful tool identifiers in YAML frontmatter (such as through `resourceEventText`) where the receiving Agent can read them; keep the visible Markdown body readable without raw identifiers or usage instructions. If the received content already explains the event, avoid repeating it.

Use retained attachments when the message must preserve submitted bytes. Use file references when the message should carry an address for later consumption. Forwarding an address does not mean its content has been read or captured.

## Choose admission and scheduling intentionally

Successful submission means that input was accepted, not that the recipient completed the requested work. Design acknowledgements and external status updates around that distinction.

Set `requireIdle` on `SubmitAgentInput` when the submission must start its own turn immediately. A busy Agent rejects that submission without adding a draft or consuming its identity. Otherwise, the delivery mode governs how a busy Agent queues the input.

For an Agent, choose steering for information intended to affect current work and follow-up delivery for a subsequent task. Several submissions can contribute to one turn.

For a Reactor, use `SubmitReactorInput` with an Agent message or resource event. It shares the `NonUserAgentInput` attribution and parts with `SubmitAgentInput`, not the Agent's delivery mode. Each new submission is recorded before it waits for a slot. Its run is one noninteractive turn, potentially spanning many requests. A reply requires an explicit send; a response to it starts another run.

Retain the complete submission for a retry, including its identity and attribution. A retry asks about the same work; changing the body or sender while keeping its identity obscures that meaning. New work needs a new submission identity.

Cancellation of the submission and cancellation of the Agent's independent execution are different decisions. Bind an object-owned bridge to its resource lifetime, but do not treat the disappearance of a sending interface as an implicit request to stop the recipient.

## Keep creation independent of input

Creating an Agent establishes an object; submitting input asks it to work. An integration can create an Agent now and submit ordinary input later. A starting interface may combine both in one transaction without inventing a separate first-message protocol.

Put required initialization in creation or prepared initial work. Observe creation facts for reactions after commitment, not as a blocking initialization hook. Resource presence is a lifetime concern: reconstruction can make an existing Agent present again without creating a new Agent.

## Treat the default as a creation preference

An integration that offers a new conversation can follow the user's default Agent configuration instead of hard-coding a bundled preset. Read that preference when choosing the initial configuration; keep an explicit user choice and the configuration of an existing Agent independent of later default changes.

The preference is only a configuration ID, not a copy of its instructions or a resolved model. It remains explicit if its target is disabled, deleted, or renamed. An integration should present that unavailable choice or expose the creation failure rather than silently substituting another role.

## Route through explicit relationships

The publishing integration chooses recipients. A bridge can use its direct links to find Agents and Reactors without obtaining their private state or inheriting their access to other resources. The reverse link is a separate relationship.

An SDK event is a transient notification, not an Agent message. Translate it into readable input only when the integration's purpose calls for that. This keeps transport, recipient policy, and conversation meaning with the layer that understands each one.

Communication resources should reuse public operation contracts when the semantics match while owning their own addressing and membership. Capture recipient authority at the request boundary; read mutable descriptions when handling the operation. A member directory informs routing without granting access beyond that scope.

## Distinguish admission, evidence, and execution

Use input preparation to inspect, replace, or reject a proposed submission. Keep it tied to a business rule and free of mutations that assume acceptance: preparation is not proof that the submission committed.

Acceptance is useful for integrations that acknowledge received work. An Agent's queued draft can remain editable or be discarded before it reaches history. A Reactor's recorded input proves acceptance, not that its run started.

`AgentInputAccepted` and `AgentTurnEnded` belong to continuing Agents. Reactor admission and completion are recorded in the run group, not published through those events. Turn-end notifications describe execution boundaries, not an immutable seal on the conversation or a promise of future idleness. Use the reported input and history position to identify the work rather than assuming the live session tip still represents that ending. Failure, cancellation, and normal completion should remain distinct in downstream status.

Transient notifications suit live reactions. Durable reconciliation needs saved evidence. An observer runs after facts have committed and cannot replace admission or take control of turn scheduling.

## Investigate without continuing the target

A saved-conversation investigation explains evidence without starting a turn on the target Agent. It is useful for status or review questions that should not become new instructions to that Agent.

Keep the evidence snapshot separate from the caller's follow-up conversation. Each investigation can read fresh evidence while the caller retains earlier questions and reports as context. Preserve incomplete outcomes so a follow-up does not mistake a cancelled report for a complete account.

## Prepare context without claiming authority

Request preparation changes the skills and instruction blocks presented to an Agent. Use it for integration-specific context. Links still decide which resources an Agent sees; omitting information from a prompt does not remove a linked resource.

To contribute linked-resource context files (such as a directory's `AGENTS.md`) to the built-in Agent without coupling the resource to a specific paradigm, register `defineResourceContext({ id, resource, resolve })` from `@asterism-app/builtin-api` in your backend module. Builtin collects these contributions via `readResourceContext` during request preparation for resources linked to the requesting Agent.

Keep preparation deterministic within the captured request environment. Changes to configuration or catalogs belong to later requests rather than altering the meaning of a request already being assembled.

## Read the calling Agent's execution timeline

In a tool handler, `agentServices(plugin).current(caller)` from `@asterism-app/builtin-api/runtime` resolves the current execution context for the issuing request. It returns `undefined` outside an active builtin Agent engine request. Direct calls and calls inside a resource script use the same opaque SDK `caller.executionId` binding. Use the returned `AgentToolContext.kind` and `timelineId` to distinguish execution timelines within a session:

| `kind` | `timelineId` | Resource supplying access |
| --- | --- | --- |
| `agent` | Agent resource ID | Agent |
| `reactor` | Run ID, also the session record group | Reactor |
| `subagent` | Run ID, distinct from the task addressed by `taskId` | Subagent Pool |

Only `subagent` exposes `taskId`. Neither the access owner nor a shared role distinguishes concurrent runs. For a top-level SDK tool intended only for certain access owners, declare `callers` with those resource contracts (for example, `[Agent, Reactor]`). This filters by resource kind, not by `AgentToolContext.kind`, and does not select targets for resource tools.

The context carries the captured role, model and thinking level, and a read handle for its timeline. `contextUsage` reports the captured window and the input tokens reported for the response issuing this tool call. Missing measurements are null. The timeline snapshot describes the input to that response, not the tools now running. The handle expires when the request and its tool batch settle. Read it during the call:

```ts
const agent = agentServices(plugin).current(caller);
if (agent) {
  const { checkpoint, path } = agent.timeline.snapshot();
  const boundary = checkpoint?.data.compactedThrough;
  const inputs = path.filter(entry => entry.kind === "input");
}
```

`snapshot()` returns a detached `AgentTimelineSnapshot` for computing over retained facts in append order. The checkpoint identifies the selected summary or native continuation and the last position it replaces (inclusive). The retained path starts after that position and can contain no further messages. A position without a body preserves ordering where another record supplied the request origin. The snapshot predates the current response and tool batch. It is neither the entire session history nor the transformed messages sent to the provider.

`agent.timeline.recall(ref)` returns a detached `RecalledExchange` only for a removal annotation present in the projected request. An unavailable reference returns `undefined`. A retrieved operation can have failed; retrieval does not execute it again. Use the SDK session interface for workspace operations such as changing a title or linking resources. The resource providing access alone cannot distinguish concurrent execution timelines.

## Transform model context without rewriting history

Register `implementTransformer(AgentContextProjection, { id, transform })` in the module’s `transformers`. This is a one-way, synchronous projection, not a provider exchange: there is no response to restore. `defineAgentContextTransform` is the module shorthand for that same registration.

`AgentContextRequest.timelineId` identifies the same execution timeline within `sessionId` as the tool context's `timelineId`. Use that pair for timeline-specific decisions, not the resource supplying access. Keep tool calls and results paired. Treat earlier transforms as part of the input, and make the result deterministic within the captured request so unchanged context can stay reusable.

Provenance accompanies the model items but is not sent to the model. Preserve a part's original identity only when forwarding that part. Synthetic or replaced parts do not claim its provenance. Projection changes neither the saved timeline nor user-facing history.

## Extend presentation without owning execution

Use presentation extensions for the integration's controls and business state while preserving builtin's conversation and execution ownership. A view closing does not complete or cancel waiting backend work. Reopening should read the current state rather than depend on an earlier component instance.

For confirmed facts that belong in the Agent's turn footer, attach `present(AgentToolReport, fact)` to the `reports` array of a `succeeded` or `partial` tool result. `AgentToolReport` is exported by `@asterism-app/builtin-api/contracts` and `present` by `@asterism-app/sdk/contracts`. The built-in Agent reads this contract from settled calls on the saved turn's path. The host stores the reports without interpreting them.

Keep the tool's `data` complete on its own. Tool views, scripts, and the model projection don't receive reports. If a report repeats a fact the tool view also needs, such as a text patch, include it in the tool data as well. Calls made inside `resource_script` forward their confirmed reports—together with each child call's resource attribution and partial status—onto the script's own saved outcome, even if the script later fails, times out, or is cancelled.

A `change` report describes one confirmed resource item mutation. Use resource-defined locations, not absolute machine paths or patch header names, to identify items; the empty location names the resource itself, such as a note's text. Omit `resource` when the changed resource is the recorded call target; supply the resource reference and its display title otherwise. A missing endpoint denotes creation or deletion, and distinct locations on two existing endpoints denote a move within the resource. Report a complete single-file unified patch with the lowercase SHA-256 of each existing endpoint's exact UTF-8 text, including line endings. If there is no complete text patch, report `unavailable` and use a null digest when no content digest is known. A diff is historical evidence; only opening the current item requires the resource to remain present. The Agent does not infer unreported modifications from filesystem or Git state.

A `sent` report describes one accepted send, not proof that the recipient has read or processed it. On a partial outcome, include a report only when there is positive confirmation that at least one message was accepted. The optional message ID identifies the first confirmed platform message; the summary counts sends, not the number of messages produced by a provider.

A `scheduled` report records a newly established trigger and its next occurrence at the time of the call. Repeating an operation without changing the pending occurrence produces no new report. The report remains historical after the trigger fires or is cancelled; it is not a list of pending schedules.

Default-export `defineRendererPlugin(...)` from the renderer entry. Register Agent UI with `agentUI.register` in the plugin's `prepare` hook, or in a renderer module's `prepare` hook if the plugin composes modules. Pass the hook's signal to registration. An expanded Agent card mounts each contribution in that Agent's object context. Choose the surface based on how people use it:

| Surface | Use it for |
| --- | --- |
| `AgentToolbarItem` | A compact action or control beside the composer. |
| `AgentComposerPanel` | An at-a-glance summary that stays available while writing, such as a task list or the files a run changed, with a body the reader can expand. |
| `AgentOverlay` | A separate surface at the top, center, or bottom of the Agent card, such as a pending question. |
| `AgentModal` | A focused interaction that needs dialog semantics. |

A composer panel is a section of the composer tray, above the Agent's own drafts. It shares their header row: an icon, the title, a count, and a one-line summary, then optional actions and the fold control. Panels start folded, take no space when not rendered, and leave with the composer when an overlay hides it. Use a stable ID within the contribution so the Agent can remember the reader's choice when the panel or card comes back.

Put passive facts in the title, count, and summary so the folded row answers "how much is there and what state is it in". Header actions are compact controls on the whole panel, such as an icon button that opens a full view or resets it; they never fold the panel. The body mounts while the panel is open, so keep state that must survive folding in the contribution or the plugin's own service. The Agent bounds the body's height, scrolls it, and sets caption-sized text, so rows read like the drafts beneath them. A full management view belongs elsewhere, such as a card or island. The [Agent UI example](../examples/agent-ui.tsx) shows a task preview alongside an overlay; the SDK guide *Fit plugin views into the workbench* covers controls and styles for the body.

When presenting history, distinguish immutable evidence from live progress and retry activity. A generation failure can coexist with useful earlier output or completed tool effects. Show what the evidence supports instead of assigning one blanket status to all preceding work.
