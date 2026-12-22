# View images, audio, video and PDFs on demand

Filed: 2026-12-21

**Outcome: implemented. Remaining checks are tracked in the [shared acceptance record](../todo-2026-12-21-large-attachment-acceptance.md).** Verify the four formats on Home and in the Agent composer. Compare those islands with the dialogs for message and tool results. Check playback controls, image zoom, the file-too-large notice and paging including a password-protected document.

## Work

- Open a content-sized, non-modal island for an explicitly selected, ready attachment. Reopening the same attachment locates its island; distinct attachments with identical filenames remain independent. Keep removal separate. An open viewer may outlive the draft, not its owner. Release its source and stop playback when closed.
- Use native audio and video controls with no autoplay. Verify startup and seeking from a range-capable source, not a complete download. Show a local failure for unsupported codecs; do not add transcoding or a player framework.
- Check zoom, actual size and fit in `packages/builtin/src/shared/ImageViewer.tsx`. Directory and manual images use the same admission rules as attachments. Out-of-budget images are refused rather than tiled.
- `packages/builtin/src/shared/pdf-preview.tsx` receives one rendered page at a time. PDF.js [reserves a file-length array](ref-2026-12-21-media-delivery.md#distinct-consumer-constraints) even in range mode, so it runs in a separate decoder with a document size limit. Check zoom, fit, password and error handling. No text selection, editing or annotations.

## Evidence for acceptance

Inspect actual byte requests and cancellation, then have the user check the desktop and Web interactions. Include a seek near the end of a movie, a later page of a large PDF, an unsupported source and removal during viewing. Verify that the conversation stays usable, the same attachment reopens without a duplicate and playback stops on close. Keep unsupported cases separate from unverified ones.
