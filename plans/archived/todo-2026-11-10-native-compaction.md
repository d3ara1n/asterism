# Native provider compaction

## Decision record

Implemented together with segmented context maintenance. Selecting a different checkpoint can expose more history than the target model can read in one request. The same problem arises when switching to a smaller window even if both models use text summaries. Shipping both changes together gives either case a continuation path.

### What survives a model change

A Session has a history tree and a canvas of resources and links. On a given timeline, one Agent's conversation records form its Conversation. Each request projects that Conversation into a Context with the current instructions and tools. Changing models can produce a different, internally consistent Context for the same Conversation.

A checkpoint records a successful operation at its actual append position. Its `keptFrom` points to the first original record retained in model input. Multiple checkpoints can cover overlapping prefixes with different boundaries. Several can appear consecutively at the end of the timeline. Continuing from before their creation excludes them. The reading window remains independent of the selection made for a request.

For each workbench request, search the current Agent's timeline backwards for the latest eligible checkpoint.

| Effective setting | Eligible content |
| --- | --- |
| Summary | Any text summary for this Conversation |
| Native | A native checkpoint produced by the target protocol, even on a different connection, endpoint, or model |

With no match, start from the original conversation and apply shared shake decisions. Never silently drop a covered prefix. Returning to a previous method can reuse an older checkpoint. Work request diagnostics store the selected checkpoint ID or an explicit null for the full path. An unrelated checkpoint neither resets the shake cycle nor invalidates a matching usage measurement.

For example, a Responses model can resume from its earlier native checkpoint after a Messages model and a Summary model have each compacted the same conversation. All subsequent original exchanges remain available from that checkpoint's own boundary. No request needs to reconstruct the exact times at which the new model might have compacted in the past.

### Configuration and protocol ownership

- The provider sets `summary` or `native`. A model inherits by omitting its override. Both controls sit beside compatibility settings and remain editable when a preset locks its compatibility packs. A relay can serve models with different capabilities, so model discovery and models.dev leave the choice alone.
- New custom connections start with Summary. New OpenAI, ChatGPT, and Anthropic presets select Native. Versioned migration gives every existing connection Summary and preserves model inheritance. Older summary records become text checkpoints with their IDs, boundaries, and completion data intact.
- The built-in Agent owns maintenance timing, retention and history. Explicit protocol operations keep manual and automatic compaction on that same lifecycle. Responses uses `compaction_trigger` and replays the encrypted item. Messages requests on-demand summarization and replays the signed text verbatim. Readable native text stays part of the native format. There is no second summarization request for portability.
- Protocol identity determines whether Asterism attempts replay. The endpoint determines whether it accepts the content. An encrypted item can travel in a stateless request, but the receiver may be unable to verify it. This policy is specific to checkpoints. Ordinary reasoning continuation keeps its existing source restrictions.

### Maintenance decisions

| State | Action and reason |
| --- | --- |
| Within budget | Continue work. An unknown window provides no automatic trigger. |
| Under pressure and the full maintenance input fits | Review eligible tool exchanges once per cycle, then recheck pressure. Compact if still needed. Manual compaction skips shake. |
| Full maintenance input exceeds capacity | Compact consecutive complete prefixes without shake until the context is healthy. Stay in this loop even after the remainder becomes small enough for a full review. A partial shake cannot assess redundancy across the whole active context. |

The early trigger leaves space for both work and maintenance. Each segment also targets a recent overlap for continuity. Summary generation reads the retained tail so recent corrections can inform the handoff. Native generation sends exactly the prefix being replaced. Both keep responses paired with their tool results. The illustrative 80% trigger and 20 messages from the discussion were examples. The implemented reserve is 15% rounded up, with a 16,384-token minimum, and the recent-content target is 20,000 tokens.

Each completed segment advances the boundary and is saved immediately. Cancellation or a later failure preserves those completed records. When even one complete group cannot fit and advance the boundary, stop and expose the limitation. Estimated sizes can differ from the upstream token count, especially for attachments and opaque checkpoints.

### Failure and recovery

Allow Native to be configured without probing a model or guessing from its name. Chat Completions reports the missing operation when invoked. Responses and Messages send the explicit request and validate the result, including when the endpoint returns an ordinary answer. A native generation or replay failure stops continuation and preserves diagnostics. Recognizable native failures suggest choosing Summary. The user decides whether to change methods. There is no automatic fallback, checkpoint conversion, or rebuild command.

### Verification and manual acceptance

Focused checks covered selection, segment boundaries and interruption, record migration, wire encoding, and failure classification with isolated data. Type checks, localization checks and the build passed. The following observations remain for live acceptance. Use a disposable conversation with non-sensitive material. Switching methods can resend earlier content and incur several billed requests.

- Check inheritance and an explicit override on a mixed relay. Confirm that switching models leaves the open reading position stable.
- Check real Responses and Messages continuation, handoff quality around the retained boundary, and acceptance of a same-protocol checkpoint across connections.
- Check an unsupported Native selection or a rejected checkpoint. Inspect the original error and the guidance where identifiable, then choose Summary and continue.
- Switch a long conversation to a smaller window. Observe progress, stop between segments, and continue from the last completed checkpoint.

Keep automated coverage focused on deterministic failures that are hard to observe in the desktop application. Leave visual behavior, provider compatibility and summary quality to manual acceptance.

See [Context maintenance](../../docs/development/context-maintenance.md) and [Model configuration](../../docs/development/model-configuration.md#context-compaction) for the maintained contracts.

## Original investigation

The following notes preserve the initial alternatives and questions. The decision record above resolves them.

Filed on 2026-11-10. Deferred from the compaction thinking-level and failure-feedback fix; nothing is decided yet.

### Background

Asterism compacts by asking the conversation model for a text summary and appending a `ContextSummary` record. Some providers offer their own compaction:

- OpenAI Responses: append a `compaction_trigger` input item, or call `POST /responses/compact`. The output is an encrypted `compaction` item that later requests send in place of the summarized history. Server-side threshold compaction (`context_management` with `compact_threshold`) also exists.
- Anthropic Messages (beta): a request with the `compaction` option returns a `compaction` block with stop reason `compaction`; later requests send it first in `messages`. Threshold compaction uses the `compact_20260112` context-management edit.

The locked AI SDK versions already expose both: OpenAI `compactionTrigger` with an `openai.compaction` custom part, and Anthropic `compaction` / `contextManagement` provider options.

Other harnesses for reference: OpenCode enables it per provider or model with `settings.compaction.type: native | summary` (model overrides provider) and keeps a recent tail within the same token budget as local summaries. Codex uses the Responses compaction endpoint for OpenAI models.

### Likely shape

- An opt-in compatibility pack for `openai-responses` and `anthropic`, because relays usually do not support native compaction. The pack's provider/model merge matches OpenCode's override rule.
- A protocol capability for native compaction exposed through the model services, so builtin can request it.
- Storage: `ContextSummary` requires non-empty summary text. Native output needs a native payload carrying its continuation format and provider/model scope, like existing continuation data.
- Projection: send the native item when the scope matches; otherwise a readable fallback is needed.

### Open questions at filing

- [ ] Model switching: OpenAI's item is encrypted and model-bound with no readable text. Options include generating a local summary as well (double cost), dropping the compacted prefix on switch, or limiting native compaction to providers with readable output. Verify whether Anthropic's compaction block content is readable text.
- [ ] Failure: whether a native failure reports and stops, or falls back to a local summary. The project principle favors exposed failure without uncontracted fallback.
- [ ] Record format change and its user approval.
- [ ] Threshold (server-side) compaction versus explicit on-demand compaction, and how either fits the Agent's own budget trigger.
