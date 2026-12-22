# OpenAI Responses attachment checks for AI SDK upgrades

Filed on 2026-12-12. Reference for the next independently justified AI SDK upgrade. No upgrade is pending for these releases.

## Decision

Keep the tested set: `ai@7.1.4`, `@ai-sdk/openai@4.0.133`, and `@ai-sdk/anthropic@4.0.119`. The new OpenAI media features do not justify changing the attachment contract. Agents can use ordinary tool calls to extract frames when a local video and suitable tools are available. This does not require `video_read` or Files API uploads.

The stream retry fix in `ai@7.1.5` depends on a retry budget. Asterism sets `maxRetries: 0` and manages retries itself. `@ai-sdk/anthropic@4.0.120` only updates the shared utility dependency.

## Compatibility findings

`@ai-sdk/openai@4.0.134` handles video before consulting `passThroughUnsupportedFiles`. It rejects inline video locally, including on models that support video by reference. The historical MP4 regression in `src/model/ai-sdk.test.ts` fails before the transport receives a request. Audio handling also depends on model capabilities.

Mixing `@ai-sdk/openai@4.0.133` with `ai@7.1.5` introduced two incompatible `@ai-sdk/provider-utils` schema identities for custom tools.

## Checks for a future candidate

- Evaluate the SDK packages together. Verify that freeform tools still typecheck against the shared schema types.
- Review `src/model/protocols/openai-responses.ts` and `src/model/protocols/responses-input.ts` for current and replayed attachments. Verify that inline audio and video retain their bytes and media types as `input_file` parts regardless of SDK model capabilities.
- Use the historical MP4 and new PDF case in `src/model/ai-sdk.test.ts` to check that both files reach the transport in order, exactly once. The endpoint's rejection must be reported intact without resending or changing history.
- Run `npm run typecheck`, the model adapter and compatibility tests, and `npm run build` against the candidate.
