# Predictable model connections

Filed: 2026-12-22

People connect Asterism to official services, relays and self-hosted endpoints. A relay can give the same model a different name. With client-side model catalogs, that alone can change the role of the system prompt, the effective output limit or how a recording reaches the service. A client library can also reject an attachment before a service that accepts it gets to see it.

People should be able to predict what Asterism sends from their connection and model settings. Renaming a model should change its address, not its capabilities. A connection test should exercise the same endpoint and identity as inference. When an endpoint disagrees with the request, the user should see the actual failure and be able to change the configuration or revise the conversation without losing the original material.

## What success looks like

- A model ID selects the service model. Protocol, configured capabilities and explicit compatibility choices determine the request. Equivalent settings produce equivalent protocol fields across model aliases, except for the selected identity and request-specific values.
- New messages and replayed history follow the same rules. Switching models and back preserves original media, tool inputs, reasoning and eligible native continuation data. Asterism never silently drops a rejected file and resends the request.
- HTTP and WebSocket give the same meaning to the same Responses events. A partial stream cannot turn into a successful tool invocation. Cancellation, upstream failure and a completed generation remain distinguishable, including when only part of the usage is known.
- Existing connections, histories and plugins continue to work without a data reset or a new choice of client library. Any intentional change to a wire default has an explicit decision and an upgrade path.

## Related plans

- [x] [Client experiments and protocol boundary decision](ref-2026-12-22-model-protocol-clients.md)
- [x] [Historical Responses attachment findings](ref-2026-12-12-openai-responses-attachments.md) — evidence of the SDK regression, not the current wire contract.

## Outcome

The runtime owns all three wire protocols, with fetch for HTTP, eventsource-parser for SSE framing and undici for Responses WebSocket connections. It uses neither an AI framework nor a vendor SDK for these calls. The protocol adapters preserve the public model APIs, stored connection prefixes, native continuation formats and checkpoints.

Chat defaults to `system` and `max_tokens`. The Chat request fields setting lets users select `developer` or `max_completion_tokens` explicitly. Messages uses 4,096 when neither the model nor the caller supplies an output cap; set a larger value explicitly for connections that previously relied on an inferred limit. Responses sends eligible user audio as `input_audio` and inline video as `input_video`. The endpoint still determines acceptance.

Local checks covered protocol fixtures, cancellation and interruption, simulated service errors, loopback WebSocket continuation, plugin integration, desktop and headless builds, and portable headless packaging. Live providers, installed desktop interaction and the visual presentation of the Chat settings remain unverified. No remote file upload or hosted video tool is part of this work.
