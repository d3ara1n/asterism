# Verify large-file behavior across the workbench

Filed: 2026-12-21

**Next: user acceptance in the desktop and Web players.** Open a staged video or audio recording, seek beyond the buffered interval, remove the chip and seek again. Close the viewer during playback and check that playback stops. Repeat with the owner closing. Check saving, taking and exchanging drafts with mixed attachments. Inspect a normal and an oversized picture, then flip pages and zoom a PDF. The automated checks below did not run a GUI.

## Image, audio and PDF evidence — 2026-12-21

- Typechecks, localization checks, build, targeted tests and the plugin integration suites passed. Tests include size and pixel rejection, extensionless image detection, transparent thumbnails, EXIF rotation, source snapshot reuse, page cancellation and PDF page dimensions. A thumbnail is independent of opening an original. Audio uses the stored-video transport; URL lifetime and seeking were checked at the content boundary, not on an audio device.
- A temporary unsigned macOS ARM64 directory package passed the packaging checks. The first decoder probe used a system Node 26 parent and Electron's Node 24 child; advanced IPC serialization failed across those versions. With the package executable in Node mode on both ends (Electron 45.7.0, Node 24.23.0), queued and active cancellation succeeded. The packaged worker then returned a 512-pixel thumbnail and the second page of a two-page PDF as a nonblank 2,048 × 1,228 image. The probe exercised the decoder and its queue, not a running desktop session. It did not verify glyph fidelity, encrypted documents, peak memory or other OS packages.
- Images above the limits are refused. Image and PDF references are materialized only on explicit open; audio and video references without a stored copy remain file rows. Browser **Save as** aggregated its download at the time of this check. The subsequent [Web delivery work](epic-2026-12-21-web-file-delivery.md) tracks downloads independently. No external delivery was attempted.

## First slice evidence — 2026-12-21

- Integrated working tree on macOS, Node 26.14.0. Typechecks, build, translation checks and 74 tests across nine targeted files passed. Coverage includes range arithmetic above 4 GiB, capture lifetime, transfer cancellation, Web login matching, draft retention and exchange. Port tests used Node message channels with Electron-style message envelopes, not Electron itself.
- A temporary 4,400,312,449-byte H.264 MP4 (1,478.84 seconds) was staged into an isolated content store. The input was closed while a capture held the file. FFmpeg read through the loopback Web Access server, the response and utility port adapters using Node channels, and the captured store reader. The initial HEAD consumed no file bytes. A seek to 1,475.84 seconds decoded one frame. Store reads started at offsets 0, 4,400,103,849, 48 and 4,388,682,279 and yielded 15,937,240 bytes in total. After capture release the URL returned 404. The fixture, server and temporary store were removed.
- This checks a real decoder, HTTP delivery and distant offsets, not the desktop protocol, Electron port event ordering, a browser's buffer policy, the renderer's upload path or peak memory on user devices. No model request was made. Other attachment formats and explicit Web downloads remain outside this result.

## Remaining viewer and transport checks

- On Home and in the Agent composer, reopen the same attachment and two different ones with identical names. Check that only the same attachment reuses its island. Compare the message and tool-result dialogs. Remove the owning Agent from the canvas while playing; remounting the composer alone must not invalidate the viewer.
- Check native audio and video controls without autoplay, local feedback for unsupported codecs, image fit and actual size, the oversized-image notice, and password-protected and unreadable PDFs. The original attachments must stay usable.
- For each supported source and transport, inspect byte slices and lengths at EOF and for unsatisfiable ranges. Cancel an active pull and seek again. Check that a different runtime connection cannot resolve the handle and a closed viewer releases its hold. Distinguish these tests from browser login and cookie sharing.

## What would demonstrate the goal?

| User action | Evidence to collect |
| --- | --- |
| Attach a large local video and continue composing | Initial upload is bounded and cancellable; no full copy comes back for display. Typing remains responsive. |
| Save, take, exchange, re-edit and send | Trace content handoffs, including failures. Already stored bytes do not travel through the UI again. Verify submission separately from model acceptance. |
| Browse history and hover attachments | Compare original size with UI payloads and decoded image dimensions. Include tool outputs and a missing derivative. |
| Play audio, start a multi-GB movie and seek near its end | Observe the first playable data, requested offsets and cancellation of abandoned reads. Confirm that a seek does not consume the skipped prefix. |
| Inspect a large image and navigate a long PDF | Check decoded pixels, page and worker costs as well as transferred bytes. Check rejection before decoder admission and that zooming a rendered page does not request additional pixels. Verify that both remain usable as attachments. |
| Remove an attachment, close the viewer or owner, disconnect | Check independent holds, stopped playback, released readers and expired access. An unavailable preview must not invalidate the attachment. |

Compare small and large examples of the same kind under comparable viewing conditions. Look at peak retained buffers, renderer and worker memory, browser decode costs and backend memory separately. An absence of JavaScript heap growth alone is not evidence that a native decoder or gateway did not buffer the original. Record actual observations, not an assumed constant memory ceiling.

For the first stored-video proof, use a seekable fixture with known media offsets beyond 4 GiB, not just a long duration or an invalid sparse file. Check a distant seek before the browser can have buffered the target. Inspect the consumer request, corresponding store offsets and cancelled pulls, including a pause with no downstream demand. Record desktop and Web results separately. Confirm visibility across draft removal, and loss of access after the viewer or its owning connection closes. Verify Web login matching with authentication enabled; do not infer tab isolation from an HTTP cookie.

Use existing targeted tests for deterministic behavior and the project's applicable typechecks and builds. Keep GUI acceptance manual. Use isolated local data only, with cleanup; no real sessions, provider uploads, external deliveries or committed large fixtures. If safe isolation is unavailable, record the gap instead of running the check.

## Handoff

Record the build, source kind, platform, fixture characteristics, observations and any unverified behavior. Distinguish automatic checks from user acceptance. Review the original product goal against the evidence before archiving, including the disposition of Web downloads and sequential-only references.
