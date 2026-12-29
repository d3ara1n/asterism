# Design resources and tool calls

A resource is an object with identity and lifetime. A tool is an operation a model can choose. Keep them independent so the same operation can work across different objects without making them share a domain model.

## Decide which capability should be callable

Use a resource when the work has a recognizable subject with its own state or lifetime. Keep model-facing state with that resource; it should let a model recognize the subject and its relevant condition. A card presents the object, but hiding it neither ends its work nor revokes links.

Use the optional `guidelines` array on `implementResource` for short English statements about behavior shared by all instances across operations. For example, explain which direction of a link makes an Agent a notification recipient. Default `resource_inspect` returns these guidelines alongside the instance's current state, visible links, and tool definitions. Listings, link notifications, and the `state` and `schema` inspection views omit them.

Keep creation choices in the creation entry, changing facts in `inspect`, and call-specific instructions in the tool contract. Leave resource guidelines out when those surfaces already explain the behavior. Roles and skills describe the user's preferred workflow.

Expose a tool when a model needs to choose and perform the operation. When application code already knows what to do, use the owning domain service or typed action rather than routing through a model. Share the same business logic behind these surfaces. Choose a resource tool for work on a linked object; choose a top-level tool for work on the execution context or shared lifecycle that has no such subject.

## Design the call around intent

Reuse a public tool contract when its meaning and shared input are the same across resources. A structured read, for example, can express the same operation while each implementation decides how to address its own content and views. A different effect or meaning deserves a different contract, even if it uses similar code. Name the operation for what the caller is asking it to do.

Choose structured input when the model must supply independent choices or when a distinct target makes resource-specific selection clearer. Choose freeform when the whole input belongs to one text syntax, and validate that syntax at the operation boundary. An operation that takes text and independent options can still be structured. Keep provider-specific encoding out of the domain contract.

For a shared freeform tool, put common syntax in the tool's `guidelines` and resource-specific parameters in the implementation's `inputGuidelines`. Default inspection presents the selected implementation's guidance first, followed by the shared guidance.

Design for discovery: explain the purpose, required context, result, and how its outputs can be used next in the tool's own guidance and schemas. Explain the absence of a result or an uncertain effect where it changes the caller's next decision. A short write receipt should report what changed, not repeat the input or the display diff. The model should be able to call the tool without having read this manual.

## Keep execution with its owner

Treat links, tool discovery, and permission to execute as separate facts. A visible card or known address is not authority; a reverse link is independent. Bind access and configuration at the request boundary, but read ordinary mutable content when handling the operation.

Order operations according to their dependencies rather than whether they read or write. Require interaction only if a user's response is necessary to complete the work. Keep progress separate from durable results, and distinguish rejection, cancellation, partial completion, and uncertain effects. Stopping a caller does not undo completed effects.

## Separate result data, model output, and reports

Return `data` as the operation's public result. The result contract describes this data for tool views and scripts. The host derives `model` from `toModel(data)` at completion and saves it for subsequent model requests; the default is the data as text.

A successful or partial `CallResult` can also carry `reports`: contract-tagged values constructed with `present(contract, value)`. Use a report only when a history consumer owns its meaning. The host retains it alongside `data` and `model` in the settled outcome. Reports are not progress, tool view input, script results, or arguments to `toModel`. Returning a report does not change what the tool tells the model.

## Compose and verify calls through their actual surface

Use session-bound execution when a model should work through the session's links and real resources. Use direct model execution when the caller supplies its own messages and executable tools without a workbench object. The caller owns conversation policy, recording, and retry decisions; session access alone does not make work depend on the current history position.

Use `execution.withRequest` when prompt preparation depends on linked resources. Read `linked`, `model` and `declarations` inside its callback. Await `run` for generation and dispatch, or consume `stream` inside the callback for generation alone. Both use the same captured environment as preparation. Use `execution.run` directly for inputs that are already assembled.

Start at the target SDK's public declarations and follow a similar tool from registration to dispatch and result projection in the application source. Verify what discovery actually shows and run the operation through its intended caller, not just its handler. Check invalid input, inaccessible targets where relevant, and whether the result gives the caller enough evidence to continue without guessing or repeating an effect.

## Transform content at the provider boundary

Use a preparer to accept, replace, or reject an action. Use a transformer when a value should have one representation locally and another across a boundary. Register `implementTransformer(ModelProviderExchange, { id, open })` in a backend module's `transformers`. This exchange covers both `languageModels.stream` and `run`, including session-bound model execution. Local validation makes no provider request and does not open an exchange. HTTP headers, credentials, and calls made outside the host model service are not model content.

Each `open` returns a pair for one request. `outbound` receives a private copy of the system prompt, resolved messages (including file bytes and tool results), and tool declarations. `inbound` transforms the provider event stream before local preview, recording, and tool execution. For reversible aliases, keep the mapping in this pair; handle split deltas as well as the completed tool input. Preserve event identities and provider continuations unless your transformation specifically owns their representation. Forward the finish event without changing its reason and drain the provider stream. The host uses the original provider measurements even if an inbound stage rebuilds the event. Propagate cancellation, iterator closure, and upstream errors.

A request text part with `fileLabel: true` labels the file immediately after it. When moving or removing a file, keep its label with it. Ordinary text belongs to the message even when it resembles a label. This association exists only in the request, not in stored tool outcomes.

Pairs compose in plugin and contribution order outbound, and in reverse order inbound. Throw if a transformation cannot be completed: the host fails the exchange rather than using untransformed content. An inbound failure does not undo a request already sent or retract previously delivered events.

## Choose the boundary that owns the representation

Register stages with `implementTransformer(contract, definition)` regardless of whether the data travels in one direction or makes a round trip. The imported contract types the definition. A plugin exposing a boundary declares its `defineTransformerContract` value in `transformerContracts`; consumers import that same value and contribute `transformers`. The owner reads `plugin.transformers.capture(contract)` at the operation boundary, after plugin assembly. It defines how to invoke stages and what must remain invariant; the host does not interpret plugin-specific data.

Use `McpToolExchange` to adapt representations for a particular MCP server and tool, for example to map workspace paths to a mounted directory. `open` receives the captured server and tool identity, not the connection settings. Transform only the relevant arguments in `outbound`; return the local representation from both `progress` and `inbound` (the final result). Pass through unrelated calls and fields. Both return paths run synchronously in reverse stage order. An outbound exception prevents dispatch. A progress exception aborts the pending call and fails it even if the transport returns success. Once a call was sent, a transformation failure does not undo its remote effects.

## Contribute and discover skills

Contribute global skill sources in a backend module with `defineAgentSkills` (backed by either a directory or a virtual `AgentSkillProvider` with optional reactive `subscribe`), and contribute resource-scoped skills as a peer of any resource contract with `defineResourceSkills` (independent of the resource's owner plugin).

Use `plugin.agentCatalog` to query global sources, resolve linked-resource skills via `forResources`, read skill documents via `read`, and reuse the host's canonical `directoryProvider`, `parseSkillMetadata`, and `skillDocumentBody` helpers when building or wrapping skill providers. Preserve standard and custom YAML frontmatter through `parseSkillMetadata` rather than re-parsing `SKILL.md` by hand.
