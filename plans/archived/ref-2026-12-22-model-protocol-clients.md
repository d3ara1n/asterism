# Language model clients: evidence and proposed boundary

Filed: 2026-12-22. Supports [Predictable model connections](epic-2026-12-22-predictable-model-connections.md). The observations below describe the baseline and the candidate SDKs, not the final runtime.

## Evidence and limits

Baseline: `50d4673d`, Node 26.14.0, npm 12.2.3. The current adapter and connection probe ran with a substituted fetch, synthetic credentials, messages and protocol events. The candidate packages were installed separately under the project with scripts disabled and removed after the experiments. Their clients ran with a clean environment seeded with synthetic keys and headers, `maxRetries: 0`, injected fetch and no real provider traffic. No production credentials, user histories or live services were used.

| Baseline observation | Consequence |
| --- | --- |
| For identical Chat settings and a 4,321 token cap, `gpt-5` sent `developer` and `max_completion_tokens`; `my-model` sent `system` and `max_tokens`. | Preserving every implicit model-specific default and removing name heuristics are conflicting requirements. |
| With no configured Messages output cap, `claude-sonnet-4-5` sent 64,000 and `my-model` sent 4,096. | Choose an explicit missing-cap policy. Manual thinking already has a separate 4,096 total fallback. |
| The minimal Responses probe included encrypted reasoning for `gpt-6.3-astra` but not `my-model`. With execution inputs, MP3 can become `input_audio` or `input_file` depending on the model. | Make probing and media encoding intentional. A probe need not request reasoning. |
| Chat usage arrived after a stop choice; the adapter retained 12 input and 3 output tokens. A data-only Messages stream completed; a truncated one retained 5 input tokens and unknown output. Truncated Chat and Responses streams reported interruption. | End-of-stream, generation termination and final accounting are separate facts. |
| Current synthetic tool requests included `strict: false` on Responses functions and `eager_input_streaming: true` on Messages tools. | Check wire fields, not just domain tool declarations, during cutover. |

### Anthropic endpoint and identity

The [preset catalog](../../packages/builtin/src/providers/presets.ts) stores the API prefix, not necessarily the server origin. **Do not rewrite presets or stored URLs.** Preserve that prefix in both execution and connection tests. Join `/messages` at the boundary, not `/v1/messages`. Baseline probes confirmed one exception to preserve: a bare `https://api.anthropic.com` resolves to `/v1/messages`; a bare custom origin resolves to `/messages`. This is about endpoint compatibility, not model capabilities. Keep the persisted base URL as part of the original history scope.

With [`@anthropic-ai/sdk@1.24.0`](https://www.npmjs.com/package/@anthropic-ai/sdk/v/1.24.0), `messages.create()` appended `/v1/messages` to `/provider/v1`, producing `/provider/v1/v1/messages`. Public `client.post('/messages', { body, stream, headers })` appended `/messages` correctly. No SDK modification is needed. The generic operation also avoids removing a terminal `v1` from user input.

The default SDK request sent `anthropic-version: 2026-10-21` and used a bearer header for `apiKey`. The existing adapter sends `2023-06-01` and `x-api-key`. Explicit headers passed all twelve combinations of four synthetic bases (origin, `/v1`, `/provider/v1`, `/prefix/`) and three authentication modes (API key, OAuth bearer, none), including the `compact-2026-09-04` beta header, extension fields, media bytes and `redirect: error`. This checks outgoing requests, not service acceptance. Keep the beta on ordinary signed checkpoint replay too.

### What the official clients do and do not own

- [`openai@7.80.0`](https://www.npmjs.com/package/openai/v/7.80.0) transmitted synthetic Responses and Chat bodies with extra fields and preserved the base path. Extra stream event payloads reached both iterators. The default SSE error handling lost the outer extension field. The public `Stream.fromSSEResponse` events mode preserved it. The [Anthropic stream](https://github.com/anthropics/anthropic-sdk-typescript/blob/main/src/core/streaming.ts) default iterator delivered **zero of two** data-only frames; `Stream.rawEvents` preserved named, unnamed and error frames.
- Both clients added synthetic `*_CUSTOM_HEADERS` from the process environment despite explicit client settings. Suppressing known header names is insufficient. Reconstructing outgoing headers from the captured request at the injected fetch boundary excluded unrelated headers in both clients. Keep authentication, user agent, affinity, required protocol headers and redirect policy under Asterism control.
- All three HTTP paths made one attempt on a synthetic 429 with retries disabled and exposed `Retry-After`. Even `.asResponse()` raised on non-success. The OpenAI error object lost the outer JSON field; Anthropic retained the parsed envelope, not its original formatting. Capturing a non-success response before SDK error conversion preserved the exact 400 body. Avoid buffering or duplicating successful streams.
- Cancelling an in-flight synthetic request reached both fetch signals. Early iterator exit cancelled both synthetic response bodies; only OpenAI's iterator aborted its supplied controller. The host must own cancellation and cleanup regardless of iterator behavior.
- As a comparison, the installed transitive `eventsource-parser@3.1.1` handled one-byte delivery of UTF-8, CRLF, comments, multiline data, an unnamed frame, an error envelope and `[DONE]`. It only frames SSE; the protocol must interpret JSON, errors and termination. This experiment used the transitive copy before direct dependency approval.

These experiments do not verify live authentication, proxy/TLS behavior, production timing, WebSocket upgrades, package loading in installed clients, or the full compatibility of any endpoint. The official clients are usable, but their HTTP defaults would still require a final header boundary and error interception. Choose one production transport, not dynamic fallback between client libraries.

## Decision

Use the existing HTTP and WebSocket infrastructure and declare `eventsource-parser@3.1.1` directly. Using the official HTTP clients would require reconstructing the request headers, intercepting non-success responses and bypassing part of their default event decoding. The host already owns all three concerns. SSE framing is independent of the model protocol; it is the one part that benefits from a shared parser.

The [runtime contract](../../docs/development/runtime.md) and [model configuration](../../docs/development/model-configuration.md) document the resulting ownership and defaults. The [compatibility](../../packages/runtime/src/model/compatibility.test.ts), [adapter](../../packages/runtime/src/model/adapter.test.ts), [probe](../../packages/runtime/src/configuration/probe.test.ts) and [continuation](../../packages/runtime/src/model/protocols/responses-continuation.test.ts) checks cover wire requests, streamed events and history reuse. They cannot establish which features any particular remote service accepts.
