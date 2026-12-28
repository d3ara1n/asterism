# Immutable content

The content store stages, seals, reads, and retains immutable bytes. Plugins interpret file formats; views and model adapters consume content through their own contracts.

## Identity and persistent roots

`ContentRef` is a reserved JSON value identifying immutable bytes. Only the exact validated reference shape has reference semantics. Paths, strings, hashes, and objects with extra fields remain ordinary JSON.

The host scans final validated persistent JSON for references, checks ownership and availability, and saves dependency roots in the same transaction. Plugin absence or schema decoding failure does not invalidate previously saved roots.

Stringifying a reference, placing it in a prompt, or saving it in a plugin-private file does not create a root. Transforms that remove a reference also remove it from the final dependency set.

The public identity contains no physical path, filename, media type, or authorization. Consumers own names and format declarations; the store owns byte integrity.

## Temporary leases

Input drafts bind to a typed creation or action contract. Each submission attempt captures an independent lease before asynchronous preparation. Subsequent draft changes do not expand that attempt’s eligible content.

Drafts and attempts retain their own leases. A failed attempt can leave its draft available for retry. A renderer draft can release an individual reference once it no longer uses it. Closing a draft prevents new uploads and attempts while existing attempts finish under their own lifetime.

Cancellation bindings last only as long as their lease. Closing a lease aborts its own controller and detaches upstream cancellation listeners without cancelling the caller or other leases. Pending IO still settles before content holds and registrations are released.

Backend creation and invocation capture references from a legitimate content reader. An explicit content option can transfer an eligible reader scope; copying a reference does not transfer that eligibility.

The resource’s own preparer can stage content; an external preparer reads only. Preparation does not write object state or establish persistent roots. Replacement inputs pass through the owner’s schema and content checks.

Stage and process bytes outside synchronous transactions. Sealing makes bytes immutable. Creation and commit validate sealed references and save roots without awaiting file transfer or hashing.

## Scope and ownership

Content access follows the calling facade:

| Owner or scope | Retention and access |
| --- | --- |
| Current data | Replaces the dependency set for its session, object, and data contract |
| Historical record | Retains references for the life of that record |
| Template | Retains independent roots outside the source session |
| Input attempt | Retains captured input through preparation, queuing, execution, and commit |
| Object execution | Reads eligible object data, captured history, and staged output |
| Nested session reader | Reads session-level roots, not arbitrary object contents |
| Frontend object view | Reads the object’s current execution path |
| Model request | Retains eligible input independently until the request and tool batch settle |

Backend private current-data access remains scoped to the owning plugin. An associated object reference does not expose another plugin’s private state.

Object removal, unlinking, card hiding, branch changes, and plugin removal preserve historical roots. Current data is shared across branches. Old bytes survive a current-data replacement only while another root or lease retains them.

Template instantiation establishes new record and current-data roots using the same immutable identities. It does not grant plugins a general template-content reader.

## Transfer and collection

Frontend uploads use bounded, ordered chunks and acknowledgments. Bytes enter temporary storage, then sealed storage, before persistent JSON can reference them. Public author interfaces hide the chunk transport.

When an editor moves stored files between inputs or takes them from history, the renderer supplies its host reader and an ordered list of references. The connection resolves the reader's input or current object path. The store checks the complete batch before adding any holds to the destination input. The editor keeps the original parts, including metadata and duplicate positions, without receiving file bodies. Each input pins a given identity once. A provider file reference remains an address and does not participate in this transfer.

Collection removes content only when persistent roots, draft/run leases, and active reads are all absent. Retention changes and collection serialize; elapsed time does not prove a reader has finished.

Startup collection runs explicitly after successful data preparation. Store construction itself does not delete files.

Sealed files are never modified in place. Recovery points may therefore hard-link their bytes. Complete reads verify integrity; ranged reads verify the stored length.

Model input and tool-result files use the same ownership mechanism. Tool output retains returned references from the resource's existing content roots as well as newly staged bytes, transfers its execution lease to the request, and establishes persistent roots with the saved outcome atomically.

## Image material for Agents

The composer prepares still images while an upload is pending. Browser and Terminal produce WebP screenshots, and Directory and Chat optimize still images for `see` independently of the source file. The producer stages only the selected representation, with its actual media type and size. The store does not interpret the image or replace its bytes. History, downloads and model requests share the same representation; rebuilding a request never runs an encoder.

For file inputs, retain a smaller original and avoid flattening animations. The image preparation path bounds source files at 32 MiB and decoding at 32 million pixels. Screenshots use the pixel bound. WebP limits each dimension to 16,383 pixels. Prefer original dimensions; if the encoding exceeds the individual [attachment limit](context-maintenance.md#attachment-budget), lower quality before reducing resolution. Terminal captures favor lossless encoding for glyphs and flat colors. Check the intended capture area at the actual display scale before requesting browser pixels. Native encoding runs serially within the builtin runtime to avoid overlapping decoded surfaces. The `see` producer rejects a representation that cannot fit the single-file limit. Only request projection decides which eligible parts fit the cumulative budget.

## Media previews

A renderer connection holds one immutable file for each viewer. Its temporary handle resolves only on that connection. An editor or history reader supplies eligibility, not a permanent URL. The hold is independent of the draft, including through submission or removal. Closing the viewer, resetting content or losing the connection revokes the handle and cancels its reads. Neither the URL nor its lifetime belongs to a historical record.

Stored content uses the size in the store. Explicitly opening an image or PDF `FileRef` streams the provider's current bytes into a temporary scope. Count actual bytes and stop at the first over-limit chunk, even if the provider had no length or advertised a smaller one. Keep the resulting snapshot for the viewer's lifetime without changing the message or turning its reference into a persistent copy. A provider decides how it obtains its chunks; the host cannot bound buffering internal to the provider.

### Image and document costs

Inline images and hover cards request a PNG thumbnail, at most 512 pixels on the long edge. Ordinary file references remain passive. A Markdown image targeting a resource location requests a thumbnail once the message finishes streaming. The resource resolves the location to a provider address or stored content. A provider read uses a bounded temporary snapshot released after decoding; opening the source is a separate read. Stored content uses the target resource's reader. An Agent resolves `records/<record>/parts/<part>` only for a stored file in its own input or tool result on the current path, using [saved part positions](context-maintenance.md#attachment-budget). A failed thumbnail does not cause a read of the original in the renderer. Only an explicit image request can receive an original URL, and only after the decoder has identified a supported raster type and checked its dimensions. Directory and manual views classify the file before requesting a preview by reference rather than returning an encoded image in the classification result.

Images are limited to 32 MiB, 32 million pixels and 16,384 pixels per edge. The pixel limit corresponds to about 122 MiB for one four-byte surface, before intermediates; a byte limit alone would miss highly compressed images. Header inspection reads at most 512 KiB. Unidentified files do not enter the bitmap decoder. The supported formats are PNG, JPEG, GIF and WebP.

PDF previews accept at most 64 MiB. PDF.js can allocate a file-length array even with range reads. Run it in the decoder, not in the UI, with local file ranges, automatic prefetch disabled and a 32-million-pixel embedded image limit. Each page request opens the held file and renders one JPEG, at most 2,048 pixels per edge and four million pixels in total. The view scales that page without requesting larger canvases. The renderer receives neither the document nor an original PDF URL. Cancelling a page leaves the document hold intact.

The task runtime serializes raster jobs across connections. A burst shares a separate Node-mode child using the same Electron executable as the host. Its entry, PDF.js data and native Canvas dependencies are unpacked. Queued cancellation removes the job; active cancellation stops the child. New work waits for process exit before replacing a decoder. An idle decoder exits. These are admission and concurrency limits, not an operating-system memory ceiling. Preview failure does not change ingestion, persistence or model delivery.

### Native URL delivery

Images and stored audio and video use temporary URLs. The desktop media protocol addresses a live desktop page connection. Web Access routes a request to a live client by its existing connection ID and requires a matching login when password protection is enabled. Native media requests identify no browser tab. A live URL can work in another tab with the same login or in passwordless mode. It is not a permanent sharing link.

Both adapters ask the utility process for one response over a dedicated port. The runtime translates a single HTTP byte range into a store offset and length; a metadata request needs no reader. Each downstream pull admits one chunk or the end of the stream. Cancelling a seek closes that response's iterator, not the capture. The native player can request another range without an application-level copy of the skipped bytes. A player may buffer media; the bounded transfer contract applies to the application, not to decoder memory.

## Browser downloads

An explicit download is a different operation from a preview. A Web connection issues a single-use address for an existing file and its suggested name. The runtime pins stored content independently of the original reader, or defers opening a provider reference until consumption. Unclaimed addresses expire after one minute. The first eligible GET claims the transfer; a HEAD request does not consume it. The gateway applies the same live-client and login checks as for media. A claimed transfer is not timed out by the handoff deadline.

The runtime reads the first chunk before sending attachment headers so that a missing provider file is not reported as an empty download. Stored files have a measured length; provider streams need not. Subsequent bytes use the same pull-driven port as media, with no seek or resume contract. The response is an attachment even when the file is HTML. End of stream, a cancelled HTTP request or loss of the owning connection releases the transfer. Handing a URL to a browser cannot confirm that its user saved the file.

Generated exports do not have a backing reference. The stream-based save API still assembles them in the Web client. Desktop uses its native save dialog and temporary destination for both forms of save.
