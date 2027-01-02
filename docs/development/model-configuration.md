# Language model configuration

The host owns configured language model connections and callable model records. A model category owns its catalog, protocol registry, and resolution; the provider/model pair does not identify a category. Paradigm plugins own reusable selections and execution configuration. Builtin implements model roles and Agent configurations in its own settings. Exact schemas and defaults belong to their owning source.

## Connections and presets

A connection owns its protocol, transport preference, endpoint, credentials reference, model list, and compatibility settings. A model’s service ID remains distinct from its display name. The same service ID can exist under different connections.

A preset is a one-time template for connection values and editing rules. Saving creates an ordinary connection, without a persistent preset identity or brand-dependent execution branch. Later catalog changes do not rewrite saved connections.

Plugins supply presets. Payment products and regions can require separate entries even for one brand. A subscription description does not establish client admission or authorize impersonating another client.

Inference and connection tests append the protocol route to the configured API prefix, preserving custom paths. Messages appends `/messages`; only the bare official `https://api.anthropic.com` base implies a `/v1` prefix. Messages uses `anthropic-version: 2023-06-01`, with `x-api-key` for key authentication and a bearer header for OAuth.

For Responses generation and connection probes, the prompt placement pack sends reusable instructions as a message after any replayed checkpoint and before the local conversation. The OpenAI and ChatGPT presets select the `developer` role; endpoints requiring a `system` message can select that role instead. Without the pack, and always for standalone compaction, placement stays in top-level `instructions`.

Transport is a connection preference, not a compatibility pack or a model override. Builtin presets fix both protocol and transport. They prefer WebSocket only for documented Responses WebSocket endpoints that support connection-local continuation without persistent storage and preserve HTTP inference and model discovery at the same base URL. The OpenCode Console and Go presets also supply the required session header through the affinity pack. Other builtin presets use HTTP.

Custom connections start with HTTP. Only Responses consumes the transport preference. Switching to another protocol hides the choice without clearing it. Discovery and connection probes use HTTP independently of the inference transport. The protocol selects the probe response format. Responses over OAuth requires a completed stream event; its enclosed response must satisfy the same minimum success conditions as a JSON probe.

Fixed fields constrain connection editing without changing credential replacement or request semantics. Custom connections accept explicitly supplied endpoint and compatibility choices.

Model connections share one field declaration and the same input controls and credential rules as other provider families. Presets supply initial values and fixed fields. Required text must be entered, and choices must belong to their declaration. Protocol, endpoint, identity, and compatibility constraints remain owned by the model connection schema.

Authentication is a property of the connection, independent of the model protocol and billing preset. The runtime resolves a tagged credential (none, API key, or OAuth access token) for inference, discovery, model tests, and usage queries. Missing authorization is not unauthenticated access. An OAuth implementation owns its authorization and token endpoints; model requests still use the connection's configured endpoint. A preset can bind an OAuth adapter while leaving the choice between API key and OAuth editable. Switching methods takes effect on Save, replaces the stored credential, and does not change the connection's models.

Device authorization uses the same connection draft as browser callbacks. The adapter returns the verification URLs, user-facing code, and upstream expiration timestamp to the editor, keeps the device credential private, and polls until the grant completes, expires, or is cancelled. Because device authorization polls upstream without a local callback server, it remains available in Web Access as well as the desktop app. Verification deadlines limit the exchange, not the time available to save a completed grant. The initiating renderer owns the draft: disconnecting cancels pending verification and releases any unsaved grant.

The xAI subscription usage provider accepts only xAI OAuth credentials because it queries a fixed Grok billing endpoint independently of the inference URL. When the service supplies both billing boundaries, their elapsed time determines the pace projection rather than a nominal period length.

API-key connections require a nonempty saved key. API keys and model OAuth credentials are stored in plaintext with their owning connections in the owner-only global configuration document. Settings mask API keys and expose only authorization status for OAuth, not the tokens. Authorization attempts and their callback URLs are transient. Connecting and disconnecting change the connection draft like any other field: saving commits a completed grant or removes the saved grant, and discarding or cancelling leaves the saved value unchanged. Requests renew a grant as needed, with at most one refresh at a time per connection and token set. Authorization status belongs to the connection; a test result belongs to the model tested.

User-entered credentials beginning with `!` are shell commands; plugin secrets are returned as stored. A command runs through the platform shell on first use, with the application's inherited login environment and the user's home directory as its working directory. Successful nonempty standard output, trimmed at its boundaries, becomes the credential and stays in memory for the application's lifetime; it is never persisted. Concurrent readers of the same expression share one execution. Failures are not retained, so the next read runs the command again, and their errors omit the command and its output. A command stops when every waiting reader cancels or the application shuts down.

### Preset names and distinguishing information

A preset name is the provider or product brand, not a label assembled from its protocol, region, or billing method. Those distinctions remain separate from the brand. The editable name of a connection created from a preset is a different value: its initial suggestion can include distinguishing information, and later catalog edits leave saved names unchanged.

The picker uses supplementary labels to distinguish alternatives, not to inventory connection attributes. Billing headings already separate payment methods. Region labels such as Mainland China and International expose endpoint variants that the shared brand name cannot distinguish. A protocol with no alternative adds no useful distinction and remains absent from the subtitle.

Protocol labels appear only when entries share the same brand, billing group, region, and plan but offer different protocols. Command Code currently has that choice; its brand stays Command Code, while its subtitle identifies OpenAI Responses or Anthropic Messages. This is a comparison of catalog entries, not a special rendering rule keyed to that brand. The comparison uses the complete catalog so filtering search results does not change the meaning of an option.

## Model discovery and parameter lookup

Discovery seeks the provider’s model-list endpoint using the saved base address and connection authentication. It preserves the configured base path and tries two candidate request addresses in parallel by appending `/models` and `/v1/models`. The first candidate to return a complete valid catalog supplies the result; the other request is cancelled, and catalogs are not merged. Discovery does not change the configured inference address.

List parsing follows recognized response structure rather than provider branding. Unknown or ambiguous containers and malformed recognized metadata fail. An empty recognized list is valid.

All pages must succeed before delivering the deduplicated list. Adding models is atomic and does not overwrite existing entries. Only explicitly returned, supported metadata is imported.

Parameter lookup from models.dev returns supported capabilities and prices for the model ID entered in the editor. It matches normalized terminal model IDs exactly, with ambiguity treated as failure. The original full service ID remains the request identity.

Valid mapped fields overwrite the current draft values, using the same change detection and explicit save as manual editing. Lookup works before the model is saved and does not persist configuration or invalidate connection tests. Missing or unrepresentable metadata retains draft values with a diagnostic. Lookup does not infer compatibility packs from model names.

For ordinary work and pruning, the builtin Agent projects attachments according to the active model’s configured input modalities, accepted media types and [individual and cumulative file limits](context-maintenance.md#attachment-budget). [Compaction](context-maintenance.md#checkpoint-generation) uses file descriptions regardless of model capability. A file not sent natively is represented by a text envelope in the same position as the file part. The envelope states why the file was not sent natively when the reason is known. A user attachment can include a local path when a copy is available; a preparation failure is reported separately and has no path. This projection also keeps incompatible media from saved tool results out of subsequent requests. It does not change the original records, so a different model can receive the same saved file natively without uploading it again.

Input modalities select files for native delivery; they do not guarantee endpoint support. Reasoning and tool declarations also depend on the current model configuration.

Responses sends MP3 and WAV in user messages as `input_audio` data URLs. Audio in tool outputs remains an `input_file` with its MIME type and file data. The Responses adapter encodes inline video in user messages and tool outputs as `input_video` with a base64 data URL in `video_url`. This is distinct from `input_video_reference` and the `video_read` tool, which require a separate video source. The adapter sends the same inline representation regardless of the model ID and exposes the service's response without substituting a different attachment format.

Client validation protects request structure, resource visibility, and application-owned identity and history invariants. Configured generation values reach the service without model-name inference or local checks against assumed provider ranges. A caller’s explicit output cap still combines with the configured cap under the public request contract; service acceptance and errors remain upstream responsibilities.

## Model targets and inheritance

A model expression identifies a provider and service model, split at the first slash. Thinking is an independent selection, though historical display expressions may append a standard level.

The shared SDK `ModelTarget` names a concrete provider and service model. `LanguageModelTarget` adds optional thinking. The host resolves the exact pair in the language model catalog; it does not interpret roles or try another category. Missing or disabled models and unavailable credentials fail explicitly. Existing `model:` links, Agent selections, and conversation history refer to the language catalog. A consumer that combines catalogs needs independent category context; it does not change the `provider/model` expression.

Builtin resolves model roles at each request boundary. Workbench overrides take precedence over the role's model and thinking level independently. An explicit delegated task selection replaces both. When resolving an enabled role with no selected model, builtin uses the enabled `default` role's current model. This single lookup applies to every other role, including custom roles and `utility`. It never copies the thinking level from `default` or writes the inherited model into settings. A missing model after resolution or a nonempty invalid reference fails without trying another model.

Roles are reusable selections, not workbench objects. Model roles have an enabled state but no separate discovery-visibility policy. Missing and disabled roles do not resolve. Session naming and Peek resolve `utility` independently of the current conversation.

Agent configurations combine optional role instructions, a default model role, resource access policy, assistant availability, and subagent settings. Empty role instructions produce no Agent role prompt block. Workbench Agents consume the shared instructions. Subagents also consume role-specific additional instructions appended to the shared prompt. Delegated-task behavior and report requirements belong to these configurable instructions.

Subagent settings group those additional instructions with a budget bounding request count and duration for one delegated run. Workbench Agents have no request or time limit. Additional instructions and individual budget fields inherit independently. Agent discovery exposes purpose and task examples; the chosen agent consumes its own detailed instructions. Resource links supply access to resource capabilities.

Resource access policy applies to both workbench Agents and subagents by resource type. Unrestricted mode allows all linked types, an allowlist permits only listed types, and a denylist blocks listed types. The two lists form one mutually exclusive policy; overriding either replaces the inherited policy. An empty allowlist denies every type, while an empty denylist denies none. Policy limits resource tool calls while leaving creation, listing, inspection data, and linked context available. Resource listings and inspections, as well as creation catalogs and entry inspections, annotate restricted types with a tool-call notice using the captured request policy; they do not hide or reject those types.

An Agent-level delegation allowlist applies to outgoing delegation in both workbench and subagent execution. Null permits any role enabled for assistant use, an empty list permits none, and a nonempty list names permitted target roles. The list replaces its inherited value as a whole. Agent discovery exposes each role available to assistants with its own allowlist, independently of the caller. Assistant availability controls discovery and admission of new model-created workbench Agents and delegated tasks. Missing, disabled, and nonpublic target configurations share the same model-facing selection error. Availability is not rechecked while executing an already selected Agent or accepted task; existing participants and retained reports remain visible through their normal resource relationships. It does not restrict user-selected conversations or outgoing delegation. Resource access policy and target role availability remain separate requirements.

Effective configuration combines all code-owned built-in entries, saved field overrides, and user-added entries. Built-in membership does not depend on the saved roster; newly introduced built-ins appear without rewriting user settings. Saved entries sharing a built-in identity supply overrides, not ownership. Custom roles inherit the original default role; custom Agents inherit unset fields from the factory `general` definition, regardless of the selected conversation default. Other built-in Agents, including `worker`, retain their own defaults. Adding a built-in changes the effective catalog without adding stored entries, changing the chosen default, or creating overrides. Editing another effective record does not change this inheritance baseline.

False values, empty lists, null inheritance, and cleared overrides retain their distinct semantics. Built-in entries can be disabled or restored but cannot be deleted or renamed. Custom-entry deletion does not cascade across saved references; the next resolution reports missing dependencies.

## Thinking controls

The standard levels are independent values, including explicit off. An unset level omits the upstream parameter after inheritance; off explicitly disables thinking where the protocol supports it.

The configured level set controls menus. It does not clamp or reject a saved explicit selection during request encoding. The service decides whether that value is accepted.

Disabling reasoning omits request reasoning options and historical reasoning parts while retaining saved selections and historical records. Returned reasoning is still received and displayed.

Protocol defaults map levels to effort or manual budgets. Messages uses adaptive thinking for explicit active levels regardless of the service model ID. The custom thinking budgets pack selects manual thinking instead; an empty pack uses built-in budgets. Effort mappings remain independent of that mode choice. Unset levels, disabled reasoning, and connectivity probes do not activate either mode. Explicit off sends disabled thinking even when a service rejects it.

Messages requires `max_tokens`. The encoder uses the smaller of any supplied model and caller caps, or 4,096 if neither is set. Compatibility settings do not trigger fallback requests.

Default manual thinking budgets are calculated from the effective total output cap. The cap includes thinking rather than receiving an additional hidden allowance. Explicit budgets are sent unchanged; the service determines whether a budget is accepted with that output cap.

Conversation, naming, and text summaries share generation encoding; minimal connectivity tests have their own request purpose.

## Context compaction

A connection sets the compaction method. Models inherit subsequent connection changes unless they specify an override. When `fixedFields` includes `compaction`, both editors hide the setting and the configuration store rejects changes to the method and per-model overrides. This rule is independent of the compatibility lock. The model catalog exposes the effective method and protocol.

The OpenAI and Anthropic presets default to Native. ChatGPT, both xAI presets, and custom connections default to Summary. All of these allow changes. Other built-in presets fix the method to Summary. Sharing a protocol does not imply that endpoints support the same operations. The endpoint can reject generation or replay even when the protocol implements both. The built-in Agent uses this choice for [checkpoint selection and generation](context-maintenance.md#selecting-a-checkpoint).

Responses native compaction uses HTTP `POST /responses/compact` relative to the configured API prefix, independently of generation transport. It uses the same credentials, request identity, history encoding and prompt cache key policy. Current instructions remain separate from the compacted input even when generation places them in a message, so retained history does not duplicate the live prompt. The standalone request omits generation-only fields, including tool declarations, sampling, reasoning controls, `stream`, `store` and `extraBody`. The JSON response supplies usage and a complete replay window.

## Compatibility settings

Compatibility packs are a finite set of declared protocol adaptations. They are selected explicitly, without inferring behavior from an endpoint or model name.

Provider and model lists merge by pack ID. A model entry replaces the whole provider entry, without deep inheritance or an implicit tombstone. Applicability hints assist selection but do not automatically enable behavior.

Packs can adapt protocol placement, supported file transport, reasoning encoding, or request identity.

`extraBody` adds fixed top-level JSON fields to generation requests on all three protocols, including connection probes. It accepts nested values, not paths, deletions or replacement operations. Protocol-managed fields are reserved even when absent, and a collision with a serialized field fails the request. Use model-level settings for requirements specific to one model, such as `tool_stream` on some Chat endpoints.

`chatRequest` selects the instruction role (default `system`, alternative `developer`) and the optional output limit field (default `max_tokens`, alternative `max_completion_tokens`). Chat requests use only the selected field and omit it when no limit applies. Streaming requests include `stream_options.include_usage` so the receiver can collect a final usage-only chunk.

`chatReasoning` independently selects a thinking control, a streamed reasoning text field and whether to replay public reasoning text. Effort controls use the level mappings. A Boolean control encodes off as false and any explicit active level as true; no level leaves the switch unset. A fixed `chat_template_kwargs` object can supply other keys alongside a dynamic switch, but assigning the same switch twice fails. Fixed fields are independent of the selected thinking level. For a model that always requires thinking off, set only the fixed switch and leave the level unset.

Chat replay joins reasoning text without separators on its own assistant message, including messages following tool results. It uses the selected field or `reasoning_content` when no field is selected. Summaries and private continuation data never stand in for reasoning text.

`responsesReasoning` can preserve available same-origin IDs on unencrypted reasoning items and mark replayed items as completed. This status describes the input item, not a stored copy of the upstream response status. Encrypted items retain their original ciphertext and available ID. `responsesOmitStoredItems` strips IDs at the final request boundary. `responsesAdjacentToolResults` places each result immediately after its matching call by call ID even in parallel batches. Both transforms affect requests only, never stored history.

Messages prompt caching is an explicit pack, not a default of the protocol. The official Anthropic preset includes it for new connections. It requests automatic caching with the service default lifetime and leaves connectivity probes unchanged. Compatible endpoints that cache implicitly do not need this pack.

Responses normally declares freeform tools as native custom tools. Endpoints that accept only functions can select the freeform tool wrapping pack. It uses the same single-text-argument envelope for declarations and historical calls, keeps the paired results on the same wire format, and leaves recorded tool inputs as raw text.

Responses sends a prompt cache key from the caller's conversation identifier by default, and compatibility settings can omit it for endpoints that reject the field. For providers or gateways that route or cache by a custom HTTP header, the affinity-header pack maps that conversation identifier (generating a call-scoped UUID when omitted, never falling back to workspace session identity) onto the configured header name while rejecting reserved authentication and transport headers. An identity header that would replace a header set by the protocol fails request preparation before any network operation.

## Account usage

Account balance and quota are separate from response token usage and reference cost. A connection explicitly selects a usage provider.

Active providers query using supplied connection credentials. Header providers interpret response metadata supplied by the consumer. The provider catalog exposes those implementations. A separate host usage service obtains the selected connection's credentials, shares active queries, and caches results for consumers. Before retrieving credentials for an active query, it applies the same API-key HTTPS-or-loopback transport rule as model execution. Rejection is a configuration error, not a network or unsupported-operation error; header-only reads remain passive.

Usage items distinguish amount balance from quota windows and rate-limit headroom. Unknown limits and reset times remain unknown. An empty successful list is different from failure.

The host usage service shares state by connection. Query results and failures follow completion order; configuration changes invalidate the relevant state. Builtin explicitly supplies its received response headers and presents the shared state in its toolbar. Header refresh reads cached observations without making an artificial model request.

Every consumer presents availability with the same levels. Exhausted, shown in red, means no request can succeed: any window at zero or any balance at or below zero. Low, shown in amber, marks a window under a quarter remaining or a balance under ten. The balance threshold compares the bare number regardless of unit, because how fast work drains a balance shows in its magnitude. Query failure is a separate mark, and an item list that has not yet reported stays neutral. Consumers read the shared cache independently; a read finding a fresh result reuses it, so a refresh by one consumer serves the others without coordination.

Language-provider quota observations belong to the language connection. A provider ID alone is not a cross-category account identity; if two connections explicitly share an account, a shared account view needs its own identity.

Successful active queries start with three minutes of cache freshness per connection. Each identical successful result doubles the previous lifetime; a changed result resets it to three minutes. Item order and minor quota reset-timestamp jitter (within one minute) do not affect equality. The deadline does not start a query: the next ordinary read after it can query, and an explicit refresh can query earlier. Both produce results under the same freshness rule. This cache is in memory; passive header observations have no query deadline.

Usage details show the last successful update and, for active queries, when the cache expires. An expired reading can still be displayed. Refresh failures preserve the previous successful result and its timestamps and are shown separately. A predicted quota reset time does not manufacture new quota.

## Reference pricing

Price configuration estimates API cost using current prices. It is not a provider bill, account balance, or historical price ledger.

Rates distinguish modality, charge category, unit, and quantity basis. Missing prices are unknown; zero prices mean free. Token, image, and time units are not interchangeable.

Input-length tiers select the highest applicable threshold using one request’s total input, including cache. The selected tier prices the whole request; it is not progressive billing. Missing tier rates do not inherit the base tier.

The usage ledger records the estimate using the configured pricing at request time, before aggregation. Later edits or deletion of a model do not change that ledger estimate. A diagnostic that estimates separately from stored token counts and current configuration is a new estimate, not an account charge.

Reported input already includes cache reads and writes. Reported output includes reasoning. Split only where the required quantities and prices establish a valid partition. Missing subcounts do not become zero, and inconsistent totals invalidate the split.

The Agent records whether the messages submitted to the model service contain file parts, including tool feedback, after projecting attachments. The usage ledger uses the same criterion. Attachments in earlier history do not imply files in a given request: compaction sends descriptions, for example. When the measurement is unavailable, diagnostics leave the text input cost unknown rather than reconstructing a projection from history.

If input modality or its quantity is unknown, do not price it as text by assumption. Distinguish complete estimates, known partial amounts, and unknown costs. UI rounding does not change saved usage or price data.
