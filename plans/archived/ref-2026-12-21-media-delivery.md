# Serving large attachments to native viewers

Filed and archived: 2026-12-21. Design evidence and alternatives for the large-attachments epic. See [immutable content](../../docs/development/content.md) for the implemented contract.

**Disposition.** The temporary source, range adapters and draft handoff were adopted. Images use bounded header inspection and optional thumbnails, not tiles. The desktop host uses a separate Node-mode process with `image-size`, `@napi-rs/canvas` and PDF.js. A PDF page request renders one image there instead of adopting the renderer-side range adapter discussed below. Image and PDF references use temporary snapshots only on explicit open. Explicit Web downloads remain separate. See the [acceptance record](../todo-2026-12-21-large-attachment-acceptance.md) for verification and gaps.

## Recommendation

Use a native media element backed by a temporary, seekable URL. Use a dedicated Electron scheme on desktop and an authenticated route on the existing Web Access server when authentication is enabled. Both adapters serve the same immutable representation through the owning runtime connection. A desktop user should not need to enable Web Access or start another listener.

The design has three different costs. Initial ingestion must read every selected byte, with bounded outstanding work. Inline display should cost at most metadata and a small derivative. Explicit playback should cost the ranges consumed and the decoder's working set. Do not count a sequence of chunks later collected into one Blob as streaming. The goal is to avoid file-sized application buffers, not to promise zero copies, zero browser buffering or constant decoder memory.

## What the evidence supports

- Electron's [protocol API](https://www.electronjs.org/docs/latest/api/protocol) recommends `stream: true` for streaming audio and video. Register the scheme before readiness, install `protocol.handle` on the window's session after readiness and scope the renderer's media policy to it. Use a standard, secure scheme; enable fetch and CORS only for the consumers that need them. Do not bypass document policy. The [security guide](https://www.electronjs.org/docs/latest/tutorial/security) favors custom protocols over exposing `file:`. The experimental `registerSource` maps directories of application assets, not individual captured attachments.
- Electron 45.7.0's [protocol tests](https://github.com/electron/electron/blob/v45.7.0/spec/api-protocol.spec.ts) include a video fixture with explicit range handling using the older stream registration API. The playback test is not evidence of seeking or memory behavior in Asterism. The current [handler implementation](https://github.com/electron/electron/blob/v45.7.0/lib/browser/api/protocol.ts) can relay some untouched `net.fetch` responses natively, but it constructs its handler `Request` without wiring a client abort signal. [The stream loader](https://github.com/electron/electron/blob/v45.7.0/shell/browser/net/node_stream_loader.cc) destroys unfinished streams on disconnect. Use response-body cancellation and explicit owner teardown; verify propagation in the pinned Electron build.
- VS Code's [webview resource loader](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/webview/browser/resourceLoading.ts) passes range offsets to the file service; its [service worker](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/webview/browser/pre/service-worker.js) forwards partial responses. The useful precedent is seeking **at the source**, not adopting a service worker. Likewise, `net.fetch(fileURL)` alone would neither establish ownership nor guarantee equivalent range responses on Web Access. Keep the store layout and validation in the runtime.
- [HTTP semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-14) and [MDN's range guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests) define positions, partial response lengths and unsatisfiable ranges. Scheme registration does not implement those rules.

## Ownership and API sketch

| Owner | Proposed responsibility | End of lifetime |
| --- | --- | --- |
| Draft or historical object | Supply an existing host-bound content reader and reference. A new local `File` still stages in acknowledged slices. | Existing submit, release, rewind or close behavior |
| Viewer | Request a source once and receive a URL, measured size, media type and explicit release operation. No host paths, persisted handles or plugin-managed connection IDs. | Viewer teardown, including owner close or a failed open |
| Runtime connection | Validate the source, capture the immutable bytes independently, and register an opaque random handle for this one representation. | Release, content reset, connection loss or shutdown |
| Individual response | Hold one cancellable iterator over the selected interval. A seek can start a new request without closing the viewer. | End, error, client cancellation or handle revocation |

**SDK surface.** `RendererApplicationServices.files.preview` takes a host reader plus `ContentRef`, a declared video type and a lifetime signal. It returns a scoped source, not a generic URL constructor. `RendererContentInput.retain` holds an ordered batch of references from a host reader and returns measured sizes. Both are required additions for implementers of these TypeScript interfaces. Existing plugin consumers need not use them. The provider `FileRef` variant is deferred. No model-facing media contract or persisted format changes.

**Issue the handle on the existing connection.** `src/renderer/features/creation/content.ts` builds object readers and spreads a reader into an input. Bind the origin to a stable host operation such as `reader.open`, not solely to the pre-spread object. `packages/runtime/src/runtime/content-transfer.ts` already resolves input scopes and current-path object access. Use `ContentStore.capture` before returning a handle, and the captured reader's `size` and `open` for subsequent reads. A bare content ID is not a source. Keep the registry on the connection's service, not the global application service.

**Serve bytes without returning them to plugin JavaScript.** `src/main/runtime-host.ts` hands the direct renderer port to the utility process; `src/runtime/index.ts` keeps the corresponding `RendererConnection` by ID. The main process cannot borrow that port or resolve another connection's draft. Proposed bridge: pass a reply port for each native request over the existing main/utility control channel, resolve the handle on that connection, and pull the next bounded chunk only when downstream is ready. Reuse the store's range iterator and existing chunk size. Do not create a second business connection. Measure port overhead and copies before considering direct path handoff or native relay.

**Cancel promptly.** A closed response port must end the iterator even when the next pull never comes. Revoke the handle and signal all its active responses before awaiting cleanup of reads and the capture. A request that loses its consumer before the first byte must not leave a queued producer. Do not close a capture just because a player aborted a previous range. Sending, removing or restoring the draft does not release the viewer's independent hold; no preview extends the source editor's lifetime.

## Two adapters, one representation

Desktop uses only the active workbench connection. Web Access needs a route key for the live client in addition to the random handle. Reuse the existing random connection ID from `src/main/web-server.ts`, retaining it on the gateway's client handle and passing it into the runtime connection at `connection.open`. Include that routing component with the issued Web handle so the host can form the URL. It selects a live connection, not a file. No second identity registry is needed.

Resolve a media request in `src/main/web-access-server.ts` against that live client and its current Web authentication policy, before the app or development asset fallback. Reject a different authenticated session. When authentication is disabled there is no cookie identity to check. HTTP media requests cannot prove which tab issued a request: a copied live URL may be usable in the same login or in passwordless mode. Do not promise per-tab isolation. Closing the owning connection ends availability.

Serve media as data, never as application markup. Limit types and destinations, avoid content sniffing, use non-persistent responses, and keep handles out of history and logs. Review active formats such as SVG separately from raster images. Do not reuse the directory HTML preview origin. Test packaged and development origins, including fetch access needed by PDF.js.

| Request | Expected behavior |
| --- | --- |
| `HEAD` | Full representation metadata, no body and no content read. Ignore `Range`. |
| `GET` without a range | `200`, measured length and type, stream on demand; zero length yields an empty body. |
| Single byte range | Support closed, open-ended and suffix forms. Return `206`, `Accept-Ranges: bytes`, `Content-Range` and the selected length. Clamp a valid overlong end. Translate inclusive HTTP endpoints to offset and length without 32-bit coercion. |
| Valid but unsatisfiable range | `416` with `Content-Range: bytes */N`; no source read. |

Advertise byte support on normal responses. Use the unencoded representation throughout. Distinguish malformed or unsupported multi-range requests from unsatisfiable ones; ignore unsupported ranges under HTTP rules rather than implementing multipart assembly. A full response must remain pull-driven. Avoid conditional range validators unless the actual consumer requires them.

## Distinct consumer constraints

**Audio and video.** First vertical slice: a stored, supported video opened from a draft, using native controls without autoplay. Test a distant seek before full playback. Never turn a playback error into a Blob download. Do not transcode. An unsupported codec is a local viewer failure.

**PDF.** The installed `react-pdf` 11.1.0 accepts `PDFDataRangeTransport`. PDF.js 6.5.438's [network check](https://github.com/mozilla/pdf.js/blob/v6.5.438/src/display/network_utils.js) requires HTTP for automatic range detection; a custom scheme with the right headers is insufficient. Prefer one explicit range adapter on both platforms. Translate `[begin, end)` to the corresponding byte range, validate the returned interval before consuming its body, and cancel requests on teardown. Disable streaming and speculative auto-fetch in the PDF.js transport, not in the underlying media service. Do not silently consume a full response to a partial request.

Range transfer alone is **not** a bounded PDF renderer. [ChunkedStream](https://github.com/mozilla/pdf.js/blob/v6.5.438/src/core/chunked_stream.js) creates `new Uint8Array(length)` in the worker; reservation need not equal resident memory, but large lengths can fail and page access can fill the buffer. PDF structure may require broad reads. The proposed exception is a file-sized worker allocation **only within an agreed preview budget**. Check measured document length before initializing PDF.js. After page metadata is known, check pixel dimensions including zoom and device scale before each canvas render. Report an unavailable preview outside the supported envelope. If arbitrary large PDFs must render, evaluate a separate page renderer instead of claiming that this library meets that goal.

**Images.** Do not automatically send originals to history or hover surfaces. [Electron's system thumbnail API](https://www.electronjs.org/docs/latest/api/native-image) is macOS/Windows only and does not bound decode memory. A resize after full decode does not solve this. Compare an isolated, bounded raster derivative path with a metadata-only result where no safe derivative is available. [Sharp's input pixel limit](https://sharp.pixelplumbing.com/api-constructor) relies on metadata; [libvips documents progressive JPEG memory costs](https://www.libvips.org/API/current/developer-checklist.html). Neither a URL nor a small output dimension bounds a decoder. Do not add a native dependency without a separate decision and packaging checks. Verify orientation, frames and large dimensions before relying on a derivative. Original-image zoom also needs a decode policy.

**Sequential references.** A `FileRef` may be mutable or remote. The existing provider contract does not promise stable random reads. Recommend one backend snapshot on explicit open when needed, through the existing content writer and a temporary hold, with cancellation, progress and cleanup. No automatic snapshots on hover, no mutation of the message, and no repeated fetch per seek. First playback then waits for staging and costs local disk space. This is a scope decision, not the normal path for staged files.

**Draft handoff.** In the existing connection, validate the entire ordered source batch and the target input before retaining any items. Reuse `ContentLease.add` and preserve deduplication. `ContentStore.retain` currently expects a backend plugin reader and owner; do not pass renderer readers to it. Keep `FileRef`s as addresses. This path transfers ownership, not a preview URL. It does not depend on playback.

## Decision and proof sequence

1. The temporary source, connection and Web sharing semantics, renderer SDK direction and draft handoff are agreed. No new dependency or storage migration in this slice.
2. Prove the stored-video path, using both adapters and a seek above the 32-bit boundary. Compare the requested interval, store reads, retained buffers and cancellation. Confirm that revocation stops a stalled response. Keep user-observed native playback separate from contract tests. Revisit the bridge if it cannot keep up.
3. Resolve sequential snapshot cost, PDF limits, image decoding and explicit Web downloads before their respective slices. Native browser downloads of a stored attachment can use a download response, but arbitrary `files.save` streams and completion semantics are different. Keep them out of the first slice.

Evidence above is from source and documentation review. No installed-client playback, peak-memory or cross-platform compatibility result is implied.
