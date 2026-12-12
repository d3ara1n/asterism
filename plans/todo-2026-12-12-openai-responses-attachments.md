# Upgrade the OpenAI Responses adapter for audio and video inputs

Filed on 2026-12-12. Deferred until the next AI SDK compatibility review.

Keep the OpenAI provider current without losing attachments when replaying history against OpenAI or a compatible endpoint. Asterism sends file parts with their original media types. The endpoint decides whether to accept the request.

## Upgrade blocker

`@ai-sdk/openai@4.0.134` handles video before consulting `passThroughUnsupportedFiles`. It rejects inline video locally, including on models that support video by reference. The historical MP4 regression in `src/model/ai-sdk.test.ts` fails before the transport receives a request. Audio handling also depends on model capabilities.

The compatible set tested on the filing date was `ai@7.1.4`, `@ai-sdk/openai@4.0.133` and `@ai-sdk/anthropic@4.0.119`. Mixing that OpenAI version with `ai@7.1.5` introduced two incompatible `@ai-sdk/provider-utils` schema identities for custom tools.

## Work and acceptance

- [ ] Recheck the latest provider's native passthrough support and upgrade the SDK packages together. Verify that freeform tools still typecheck against the shared schema types.
- [ ] Review `src/model/protocols/openai-responses.ts` and `src/model/protocols/responses-input.ts` for current and replayed attachments. Decide separately on any change to the wire protocol, file uploads or remote file retention.
- [ ] Verify that a historical inline MP4 and a new PDF reach the endpoint together exactly once, that its rejection is reported intact, and that history is unchanged. Check audio handling against the same attachment contract.
- [ ] Run `npm run typecheck`, the model adapter and compatibility tests, and `npm run build`.
