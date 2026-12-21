# Keep inline and hover previews small

Filed: 2026-12-21

**Outcome: implemented on 2026-12-21.** The [decoder comparison](ref-2026-12-21-media-delivery.md#distinct-consumer-constraints) found no cross-platform peak-memory guarantee in Electron's native image helpers. Use a separate serial decoder, reject images above byte and pixel limits and return a PNG at most 512 pixels on the long edge. The tests cover admission, transparency and EXIF orientation; see [workbench acceptance](../todo-2026-12-21-large-attachment-acceptance.md) for device checks.

## Surfaces to cover

`packages/builtin/src/shared/attachments.tsx` previously collected image streams into Blobs. CSS sizing did not reduce original bytes or decoded pixels. The thumbnail route covers `agent/conversation/Files.tsx`, message tiles, standalone file results, `src/renderer/features/conversation/script-files.tsx`, and the settled screenshot result views in `packages/builtin/src/browser/renderer.tsx` and `packages/builtin/src/terminal/renderer.tsx`. Live browser frames are a separate surface.

## Work

- Render names, types, sizes when known, and file actions from metadata. Adding a file, scrolling through history or hovering a chip must not request original bytes in the UI. Keep live resource references passive until explicit access.
- Generate optional small image derivatives behind the host boundary. Evaluate input dimensions and decoder working memory as well as output dimensions and bytes. A full decode on the main thread followed by resize merely moves the stall. Include cancellation and the cost of many visible items. Justify any cache and its lifetime; do not introduce persistent thumbnails by default.
- Use icons for audio, video and PDF unless a later decision calls for artwork. Missing, corrupt or unsupported thumbnails must not fall back to the original or block preview, removal, saving or sending. Keep opening an original independent of thumbnail success.

## Evidence for acceptance

Observe reads at the content boundary and payloads delivered to the UI for an ordinary photo, a highly compressed large-dimension image, an unavailable thumbnail and a mixed history. Distinguish backend derivative work from original bytes sent to the renderer. Verify the same rule for hover, inline messages, script results and screenshot results. Record any deliberately retained small-image path and the bound that makes it safe.
