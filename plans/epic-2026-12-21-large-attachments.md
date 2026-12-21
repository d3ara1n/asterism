# Work with large attachments without interrupting the conversation

Filed: 2026-12-21

Someone attaching a movie should be able to keep typing, save the draft, come back to it and jump to a scene without first loading the movie into application memory. Opening a long conversation should not mean opening every original image in it. A missing thumbnail or an unsupported codec should affect the preview, not the message.

On Home and in the Agent composer, show the filename and useful details immediately. Use a small preview when available. Open an image, audio recording, video or PDF alongside the conversation on request. Keep the preview usable when the attachment leaves the draft while its owning view stays open. Closing the viewer should release its access. A preview is neither a message attachment nor a way to send extra material to a model.

The same distinction between a small representation and an explicit read applies to history and tool results, on desktop and through Web Access. People should be able to revisit, edit and send an attachment without downloading and uploading it again. Provider limits, the choice of model input and the original historical record are independent of preview support.

## Related plans

- [x] [Media delivery design and evidence](archived/ref-2026-12-21-media-delivery.md)
- [ ] [1. Give viewers scoped, seekable access to original content](todo-2026-12-21-media-access.md)
- [x] [2a. Hand off draft attachments without copying bytes through the UI](archived/todo-2026-12-21-draft-content-handoff.md)
- [x] [2b. Keep inline and hover previews small](archived/todo-2026-12-21-attachment-thumbnails.md)
- [ ] [3. View images, audio, video and PDFs on demand](todo-2026-12-21-attachment-viewers.md)
- [ ] [4. Verify large-file behavior across the workbench](todo-2026-12-21-large-attachment-acceptance.md)

## Current handoff

The working tree implements stored audio and video playback, draft handoff, image admission, small thumbnails and page-at-a-time PDF display. Home and the composer use islands; message and tool attachments use dialogs. See **4** for the large-video seek and packaged decoder results. Native GUI acceptance and cross-platform checks remain open.

Images beyond the preview limits are refused rather than tiled. PDF pages are images, not selectable text. Explicitly opening an image or PDF by reference creates a bounded temporary snapshot. Audio and video need stored content. See the [content design](../docs/development/content.md#media-previews) for the supported envelope.

Web Access currently assembles a Blob for explicit **Save as** in `src/renderer/host.ts`. This remains separate from preview and draft transfer. Do not claim that all Web file operations are bounded without addressing it. General-purpose file editing, transcoding, PDF authoring and changes to model delivery are outside this goal.

## Tracking and acceptance

The linked tasks carry the current work, not a separate task board. Give each worker a bounded deliverable. Parallelize independent research and review; keep one owner for shared contracts and isolate concurrent Git writers in separate worktrees. The implementer reports the changed artifacts, verification and gaps. The coordinator checks the actual diff and evidence, then updates the task's current state, next action or blocker and any decision needed. Keep unapproved contracts, dependencies and behavior changes visible before implementation. A returned assignment is not an accepted result.

Archive settled tasks with their evidence and remaining limitations; check the corresponding index entries and update their links. Judge the epic by the user experience, including any unverified platforms, not by the number of closed tasks.
