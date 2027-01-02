# Choose models and shape Agents

Model choice and Agent responsibility answer different questions. The model supplies the reasoning and generation capabilities used for a request. The Agent's instructions define the work entrusted to it, the standards it should apply, and the decisions it should bring back to you.

Configure shared language model connections under **Language model providers** in the **Providers** settings. The builtin paradigm adds reusable model roles and Agent configurations. Other paradigms can organize their model choices differently.

The **ChatGPT** connection uses an eligible ChatGPT account and plan; **OpenAI** uses an API key and separate API billing. After browser authorization, save the connection before discovering models. If the grant later needs authorization again, reconnect the existing connection to keep its configured models and Agent selections.

For **xAI**, choose **The X Subscription** to sign in with an eligible Grok account. Open the verification page, enter or confirm the code shown in Asterism, then save the connection. This also works in Web Access. If your browser cannot copy the code automatically, select it manually. Reloading or disconnecting before you save discards the authorization.

The subscription usage provider sends the xAI access token to `cli-chat-proxy.grok.com` to check the remaining included allowance and reset time. A missing percentage does not mean the full allowance is available. The separate pay-as-you-go xAI preset uses an API key and reports rate limits instead.

## Choose for the work, not just the model name

Consider the task's demands: reasoning depth, input material, tool use, response time, and cost. A stronger model can be worthwhile for ambiguous decisions; a simpler task may not justify the same expense. A larger context can hold more material, but it does not resolve conflicting instructions or make irrelevant material useful.

Asterism provides one consistent working environment across models—the same resource discovery, tool contracts, and context management—rather than probing model capabilities or silently switching into degraded execution paths per model. Wire-protocol differences across providers and relays are handled explicitly in connection compatibility settings; differences in reasoning, instruction following, or tool reliability are addressed by choosing a model suited to the work, through model roles or a per-conversation selection.

Treat discovery and parameter lookup as starting information. The service you actually use determines model availability, supported capabilities, and billing. A familiar model name on a relay is not enough to establish that it behaves or costs the same as another connection.

Check a connection before relying on it for substantial work. The test checks basic HTTP connectivity, not WebSocket support or every input a later task may need.

### Match the endpoint's request format

For Chat Completions, Asterism sends instructions as `system` and uses `max_tokens` when an output limit is set. If your endpoint expects `developer` or `max_completion_tokens`, select them in **Chat request fields** under compatibility settings. A familiar model name does not switch either field automatically.

Messages requests use a 4,096-token output limit when neither the model nor the caller specifies one. Set the model's output limit explicitly if you need longer answers. A smaller limit requested for a particular operation still applies.

### Responses transport

**HTTP / SSE** sends the full context on each request. **Prefer WebSocket** can send only new input during consecutive requests, which helps when uploading a long conversation takes time. Both keep the conversation locally and request no persistent response storage. A long tool wait can let the connection expire. The next request then sends the full context without interrupting the tool.

Built-in presets choose the transport and hide the setting. New OpenAI, ChatGPT, xAI, OpenCode Console and OpenCode Go connections prefer WebSocket. This applies to both xAI subscriptions and API keys. Other built-in presets use HTTP. Existing connections keep their saved endpoints and transport. On a custom Responses connection, **Transport** defaults to **HTTP / SSE** and applies to all its models.

A WebSocket connection failure appears in the conversation. For five minutes, further requests on that connection use HTTP, including any retries the Agent has available. After that, the next request tries WebSocket again. If your network blocks WebSocket, use a custom connection with **HTTP / SSE** to avoid those attempts. In Agent diagnostics, open a request's timing details to see whether it used HTTP, HTTP fallback, or a full or incremental WebSocket request.

WebSocket responses still report token usage, but they do not carry per-request HTTP headers. If a provider relies on those headers for rate-limit information, WebSocket requests will not refresh that information.

## Choose how to compact long conversations

**Summary** produces readable text that any model can use. **Native** uses the protocol's own compaction operation and requires support from the service and model. A connection test does not check compaction support.

The OpenAI and Anthropic presets start with **Native**. ChatGPT, both xAI presets, and custom connections start with **Summary**. For these connections, you can change **Context compaction** on the connection or override it for an individual model. Other built-in presets use **Summary** and hide the setting in both places. Existing connections keep their saved choices and editing rules.

For Responses connections, **Native** requires access to the separate HTTP `/responses/compact` endpoint even when the conversation uses WebSocket. A plan can allow conversation requests without granting access to that endpoint. If a ChatGPT or other subscription connection rejects compaction, select **Summary** to continue with ordinary model requests.

The Agent continues from the newest checkpoint it can use. In Native mode, a recent text summary takes precedence over an older native checkpoint. The next compaction still uses Native. In Summary mode, the Agent skips native checkpoints. Context pruning decisions carry over when you switch models or methods.

Compaction does not redact the conversation. Alongside encrypted or signed content, a native checkpoint can contain original messages and tool results in plain text. Switching to another connection using the same protocol can send that content to the new endpoint.

The receiving endpoint may reject a checkpoint even if it can create its own. If native compaction or replay fails, you can switch the model to **Summary** and continue. Asterism keeps the failed request visible and leaves the original history intact.

When no suitable checkpoint exists, the next request can include much earlier messages and tool results. A long conversation may require several paid compaction requests to the selected service before work resumes. Each compaction segment can make up to three additional paid attempts after a retryable failure. Pruning makes one attempt. If the service request fails or the selection is invalid, the Agent keeps the tool exchanges and proceeds directly to compaction.

Small windows still use automatic maintenance. The Agent reserves at most a quarter of the window and adjusts how much recent history to keep after allowing for instructions, tools and the checkpoint. It keeps whole exchanges together. If a single exchange cannot fit, try a larger window; reducing linked instructions or tool declarations also leaves more space for conversation. Maintenance uses the selected model, not a separate service.

## Choose thinking behavior for the endpoint

Anthropic Messages connections use adaptive thinking when you select an active thinking level. This choice is independent of the model name, so a relay alias does not silently select a different thinking mode. A familiar Claude name does not establish which modes a relay accepts.

For an endpoint that needs token-budget thinking, add the Custom thinking budgets compatibility setting. Adding it selects manual thinking even with no per-level overrides; it is not just a tuning control for a mode selected elsewhere. The total output cap includes both thinking and the answer, so a larger thinking budget leaves less room for the answer. A request that the endpoint rejects remains a visible failure rather than being retried in another mode.

These choices apply to subsequent requests, not an already-running response. Adaptive thinking does not impose a wall-clock deadline, and switching modes is not evidence that a relay will complete a task.

## Configure models once through model roles

A model role is a named, reusable choice of model and thinking level. To get started, open **Roles** in the builtin plugin settings and assign a model to `default`. Every other enabled role without its own model uses that model and keeps its own thinking level. Changing `default` affects later requests for all roles that follow it.

To use a different model for a role, select it in the list. Choose **Follow default** to share the model again. A disabled role cannot run, and an explicitly selected model that becomes unavailable is not replaced automatically.

An Agent role defines what the Agent does. Its **Default model role** determines which model and thinking level it normally uses. Agents, Reactors and delegated subagent tasks can share a model role even when their responsibilities differ. For example, exploration and research both use `fast` in builtin's supplied Agent roles, while the `advisor` consultation role uses `smart`. An explicit choice of model can still override the default for a particular Agent, Reactor or delegated task.

Session title generation and Peek use `utility`, independently of the model selected for the conversation. When `utility` follows `default`, both features use the `default` model and count toward its usage, including automatic title generation. Peek lets you ask questions about a conversation without adding them to it and requires a model that supports tool calling.

Create a custom model role when you want a different reusable model choice for one or more Agent roles. Select it as the **Default model role** in **Agents** settings. To choose a separate model for titles and Peek, edit `utility`.

## Read usage statistics as estimates over a permanent record

Response usage and estimated cost concern model requests; account balance and quota concern the provider account or plan. Use each to answer its own question rather than treating one as confirmation of the other.

Usage statistics collect every model request across sessions and plugins, so you can see where cost and tokens went by folder, session, model, purpose, and time. They record counts, timings, and outcomes, never conversation content. The record is kept until you delete it; archiving or deleting sessions and folders does not remove their usage, and restoring a recovery point does not rewind it.

Filters choose a model category, a model, a provider, or a combination. Providers and models belong to a category, so the same ID in another category is a separate choice and is labeled with its category in lists and details. A model names one model ID across the providers in its category that served it, so the same model reached through two relays reports one result; adding a provider narrows that to the relay. Measurements that belong to a connection, such as price, output speed, and first-output time, stay per provider in breakdowns and details, because a relay may price and serve the same model differently. Thinking levels, first-output time, and output speed describe language model generation and count language model requests only.

Costs are estimates computed from the prices configured for each model when the request finished. Changing a price later does not rewrite earlier estimates, and requests whose price was unknown or only partly known are counted as such rather than as free. A provider's bill can still differ: relays, discounts, and charges the protocol does not report fall outside the estimate. Use provider balances for what the account actually holds, and usage statistics to understand which work consumed it.

Folders and session names follow your current organization. Moving a session to another folder moves its history with it; names recorded at the time remain visible after a session or folder is deleted. A monthly budget sets the pace shown for the current calendar month; it does not limit requests.

The **Skills** view counts each successful read as one use. The total includes repeated reads of the same skill. Check the list of skills not read in the selected range before narrowing a large catalog. An absent record does not tell you what happened before tracking began. The catalog size describes the average number of characters in requests that included the list of skill names and descriptions. Three successful reads in one Agent turn count as three reads and one turn. Use the file and role breakdowns alongside both counts to distinguish repeated reads in one turn from use across different turns or Agents. Older reads can have unknown turn data. A successful read shows that the model loaded a file, not that its instructions shaped the result.

## Shape working habits with an Agent role

A role sets expectations for how to start work, report progress, verify results and return decisions to the user. Changing shared instructions affects later requests using that role, even in ongoing work. Delegated subagents also receive the role's subagent instructions.

Match those expectations to [how the role will be used](working-with-agents.md). For example, a role that asks the user a question before editing can do so in an interactive Agent conversation. A Reactor needs a separate way to ask, such as Chat, and the reply starts a new run. A subagent can report an unresolved question to its coordinator.

The default conversation role, `general`, has brief guidance on finding resources and reporting progress. You can start there or create a role with your own instructions. Even with empty role instructions, shared environment instructions and linked resource context still apply.

Keep lasting expertise and standards in the role. For example, a reviewer role can define how to assess evidence and report findings. The task identifies the change, scope, risks, acceptance criteria, and decisions you reserve this time. The role name alone does not make the review independent or give the reviewer access to the result.

Delegated tasks benefit from a clear deliverable and reporting agreement. Continuing workbench conversations are useful when a participant needs ongoing clarification or a lasting relationship with the user. Choose separate contexts because the work needs separation, not merely because roles have different names.

Built-in configurations remain part of the application. Your changes override their defaults, so new built-in configurations can appear after an update without replacing your choices or custom configurations. Disable a built-in configuration when you do not want to use it; deletion is available for custom configurations only.

## Share Agent roles

To try someone else's way of working, import a role under a separate ID and select it for a new conversation. Check the instructions and policies before using it. You can adapt the role without changing `general`. Importing a role does not install skills or plugins, create resources, or link them to the Agent.

The [Asterism website](https://asterism.dearain.dev/#roles) offers editable adaptations of public coding assistant instructions. You can read the full role text before downloading. A familiar workflow still runs with your configured model, project instructions and workbench tools. It does not bring another application's execution modes or permissions with it.

In **Agents** settings, **Export** saves the selected roles together in one JSON file. The file includes their effective settings, including instructions and examples. Review that text before sharing. Model roles are referenced by ID; their definitions, provider settings, and credentials are not included.

**Import** lets you select roles from a file. For any ID already in use, choose **Replace** to apply the incoming settings to the local role or **Create** to enter a new ID and keep both. Replacing a built-in role preserves its built-in identity. A role created under a new ID is custom.

When you assign a new ID during import, delegation lists in the selected roles follow that ID. Other local roles keep their existing references. Import related roles together to preserve those links. References to roles you skip and to unavailable model roles keep their original IDs. Renaming a role later in its editor does not rewrite delegation lists.

## Separate instructions, access, and delegation

Instructions describe what an Agent should do. Resource links supply the objects it can use. Resource policies constrain calls through Asterism's resource dispatcher, while delegation policies constrain which roles it can assign tasks to. These are distinct choices: selecting a role does not supply its target resources or establish a reporting route.

Assistant availability is separate from enabling a configuration and from its outgoing delegation policy. A user-only configuration remains selectable when you set up an Agent or Reactor, but assistants cannot discover it as a creation or delegation target. Allowing assistant use does not require it to delegate further; its own delegation policy governs that separate choice. Closing a configuration to assistants prevents new model selections; it does not revoke an existing conversation or an accepted delegated task, hide participants you already connected, or remove earlier reports and history.

Neither a narrow role nor a resource policy turns local execution into a sandbox. Permitted shells, plugins, and external processes can act with the operating-system user's capabilities. Consider the real effects of the resources you provide, not only the intended specialization of the Agent.

Receiving a report also does not grant direct access to the reported material. If a reviewer must independently verify an output, give it the relevant resources and say what evidence the review requires.
