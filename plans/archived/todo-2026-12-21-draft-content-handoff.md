# Hand off draft attachments without copying bytes through the UI

Filed: 2026-12-21

**Outcome: implemented and checked on 2026-12-21.** The [batch retention contract](ref-2026-12-21-media-delivery.md#ownership-and-api-sketch) uses the connection's existing input or object source. Stored bytes stay in the content store. Runtime and draft tests cover all-or-nothing admission, duplicate positions, mixed references, release, unsuccessful handoff and re-edit before rewind. Manual interaction remains in [workbench acceptance](../todo-2026-12-21-large-attachment-acceptance.md).

Selecting a new local file stages bounded slices through `src/renderer/features/creation/content.ts`. `copyDraft` in `packages/builtin/src/agent/conversation/draft.ts` previously collected the entire stream into a Blob and staged it again. `conversation-input.ts` and `interaction.ts` use the handoff for save, take, exchange and re-edit before rewind. Home submission and ordinary send use the existing attempt capture.

## Work

Propose a runtime handoff from an eligible source to the destination input bound to its own contract. Reuse the store's existing content holds, not a byte round trip or trust in a bare content ID. Establish the destination hold before the source can disappear. Preserve the existing exchange confirmation, retry and cancellation semantics; release unfinished destinations on failure. Do not change message records, delivery timing, inline model limits or provider requests.

Preserve part order, filenames, media types, sizes, duplicate attachments and untrimmed draft text. A `FileRef` remains an address; moving a draft must not resolve or snapshot it. Account for two attachments sharing stored bytes without making their preview identities interchangeable.

## Evidence for acceptance

Use the existing content, draft and conversation-input suites at their owning boundaries. Show that existing content transfers do not read or upload file bodies through the renderer, including re-edit when the history path changes. Check an ineligible source, a failed handoff that leaves the original available, and release of one of two owners. Verify that a live preview and a submitted message keep their independent holds without extending the editor's lifetime.
