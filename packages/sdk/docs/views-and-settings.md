# Design plugin views and settings

Views present state and accept input. Backend services own the work, results, and resource lifetime. That boundary lets an interface close or remount without changing the meaning of independent work.

## Match presentation to ownership

A resource card presents an object; an operation view explains one attempt to do something. An input preview may still be incomplete and is not evidence that execution began. Present final outcomes according to what actually happened, including partial effects or failure.

Use `cardRenderer` to define a card’s layout and slots. Treat the validated `data` prop as immutable. Layout and display both call `CardRenderer.resolve(data)` with only the projection. The host can reuse the result as history changes. Read resource capabilities or session history inside the mounted header, body or panel that needs them.

Use host presentation for containment and navigation. Keep the plugin's domain content within it instead of rebuilding the surrounding application. Localize the view's styling so one plugin does not redefine another's interface.

Use a main view for a session-independent destination users return to directly, such as a report browser. Use a settings page to configure the plugin, a Home session entry to start a workspace, or a resource view for work tied to a particular object. A main view can open detail and editor islands with the host's island API. Switching to another main destination closes those islands rather than saving their arrangement; a close guard can keep the user on the current page to finish editing.

Use `StandardMarkdown` for ordinary documents such as package READMEs and fetched web content. It renders tables, task lists and code without interpreting workbench references, component directives, raw HTML or plugin previews. Use `Markdown` for rich messages, including their saved history. The `streaming` and `document` options control presentation, not which syntax the author intended.

## Choose what a card observes

Use `useRendererResource()` for the current resource's identity, content, retained state, commands, channels and view status. For example, a counter button reads `const { invoke, view } = useRendererResource()`. Disable the button while `!view.ready` or an operation is pending, and check the receipt from `invoke` even when the view was ready. This hook does not subscribe to session history. It still follows view status changes, and its parent can still render it again.

Use `useRendererObject()` when a component also needs the session. For example, a record count can read `session.snapshot()` in a child without making its parent button observe history. The snapshot belongs to that render, not to the time a callback reads it. Keep it with the corresponding displayed data when opening a preview or exporting a selection. `useOptionalRendererObject()` returns `null` outside an object binding.

For a live channel, register a listener before sending a request when possible. Registration can synchronously deliver buffered messages before `onMessage` returns its unsubscribe function. Call `close()` to stop delivery immediately. Throwing from a listener reports a failure but does not reject the connection or stop later frames. Reject an unavailable channel in the backend's `open` handler instead. Handle asynchronous work and its failures inside the listener; ordered delivery does not await completion.

## Decide when a read is still useful

Use `useCardPresentationActive()` to defer expensive previews or automatic refreshes. The host can request detail before a card enters the viewport and keep a distant card mounted. A main view receives `active` instead, which becomes false when another screen covers it. Neither signal determines whether a resource exists or its background work should stop. While a card is inactive, `useRendererModels().blocks` can skip live updates and show the current blocks when presentation resumes. For example, a note can pause Markdown rendering while its editor still checks for external changes.

For asynchronous history reads, pass a fixed snapshot and a `useCallback` reader to `useSessionRead`. It cancels the previous observation when the snapshot or reader changes. `keepPrevious` can retain data during a reread of the same logical query in the same session while the previous position remains on the timeline. The reader is the default query key. If you supply `key`, include the target and any filters that distinguish the results.

For current data, give each read an owner. Pass an `AbortSignal` to `calls.invoke`, abort it when the view unmounts or the query changes, and ignore late results and errors from that scope. Cancelling a wait does not undo a write. Keep submission and draft lifetimes separate from automatic refreshes.

Decide separately what can stay visible and what can still drive an action. For example, a paginated list can show previous rows during a refresh. If the refresh replaces the loaded rows, continue from the position returned with the replacement, not the old list's offset. A temporary read failure may leave the last result useful. If a projection explicitly marks the resource unavailable, remove its stale actions even while automatic refreshes are paused.

## Offer a desktop Dynamic Island entry

An active resource, reminder or pin can appear without any plugin view. For a custom presentation, set `ResourceDescription.dynamicIsland` with `dynamicIslandEntry` and the resource's projection contract. The optional `Compact` and `Expanded` components receive validated data, work and notice status, and `openMain`. Supply just the views that add value. The host supplies the missing ones and owns navigation, pinning and dismissal.

Keep Compact View passive and single-line. In Expanded View offer a focused action, not a second full card. Use the SDK UI's `IslandOrbit`, `IslandLine`, `IslandMessage` and `IslandComposer` for shared motion and controls. Use a stable line or message identity while appending text; change it when replacing content. `IslandMessage` animates replacement without adding a bubble or a scroll container. A reading area can use `MessageScroller` and bound its layout with `--island-content-height`, the available height below the island header. The shared Markdown renderer shows internal references as text on this surface. A working orbit can show a tool icon; give it the activity identity to animate replacements. The composer can distinguish immediate, current-turn and follow-up sends, pending acceptance and a queued input. Its owner supplies these states from the resource. A tool's `execution.islandRenderer` can supply an action for a live execution requiring attention. It operates on the same request as the workbench, not a new invocation.

The builtin Agent presents one tool interaction at a time. Its stack supplies the sheet, lighting, remaining count and transition. Render only the current action inside it. Keep controls transparent, neutrally frosted or solid, without gradient fills. Keep a multi-step request together and retain unfinished input by request identity across view switches.

The island runs in a separate renderer with its own retained state. Bind module-level subscriptions to `prepareIsland` and its abort signal. Workbench preparation hooks do not run there. Resource views can use object, session, model and tool services without a mounted canvas. Route anything requiring workbench navigation or full card layout through `openMain`.

## Carry a tool view from input to result

A tool title should identify the work before it produces output. Give long questions, commands, and other unbounded inputs a short, single-line excerpt. Let the excerpt yield to a distinct status label and make the complete input available in the expanded view.

While the model generates input, a preview can follow the tail of the draft. Treat an incomplete structured preview as display data, not validated arguments. For a freeform view, preserve whitespace and distinguish empty text from missing input. Once the tool begins, its input is stable: put the context and controls that users still need outside any live-output viewport. A tool that only needs to show status or ask for input does not need a streaming region.

For structured tools, pass the implementation contract to `toolRenderer` so execution and result views infer `target` from `targetSchema` and `args` from `tool.argsSchema`. Each field without a schema remains raw `Json`, which can be `null`. If an existing view declares narrower types through a component or explicit type arguments, supply the corresponding schemas or accept `Json` and check the value before reading its fields. A result schema alone validates neither input.

If a tool emits a growing report or log, bound that section’s height so updates cannot push its context away. Follow new content at the end, but let readers move away without losing their place. When the operation settles, keep the input and report in the same places and update the status or add outcome details in place. The renderer owns these choices; a streaming declaration tells the host when a body is available for automatic disclosure, not how to lay it out or scroll it.

## Give expanded views a meaningful identity

An island is an expanded plugin surface with its own view lifetime. Choose its identity according to what users consider the same open work. A shared settings editor may need one instance; editors for different resources or sessions need distinct identities. Supply `icon` and `description` on `RendererIslandSpec` (and update them via `island.setMeta`) so the titlebar island navigation bar can render a clear icon, hover tooltip, and disambiguated label when multiple islands share a short title.

Base a saved editor's identity on the saved object, not an unsaved identifier field. A creation draft and a persisted object have different identities even if a user names the object “new.” After saving, normalize the draft from the accepted result rather than continuing to display a merely proposed value.

Opening a child view does not give it the source component's context or durable ownership. Pass the domain identity it needs explicitly and reconstruct its state from the appropriate owner; when a shared component may render either inside or outside an object context, use `useOptionalRendererObject`. Protect unsaved edits when closing or navigating away; do not confuse a close guard with cancellation of independent backend work.

Cancellation should mean something specific to the task. An editor can abandon a draft, while a running export may need to stop I/O. Decide that outcome rather than treating every dismissal gesture as permission to terminate a service.

## Make locations reconstructable

A resource owns the meaning of its locations and the surfaces used to display them. Prefer a location that supplies enough domain context to reopen the same content without depending on a previous component's memory. The empty location normally refers to the resource itself; when a target carries no path (or only a fragment for an in-card/island destination), opening still passes it to the resource's opener if defined, and falls back to locating the resource's card or focusing its open detail island when the opener declines or is absent. Resources may also expose explicit locate behavior—focusing an open island or revealing and expanding the workbench card—while detail islands use the open context's resource-bound `invoke`, `openChannel`, and workbench snapshot `subscribe` capabilities so updates and actions stay live even while the canvas card is collapsed or unmounted.

A reference names something; it does not make the target visible or prove that it is currently available. Resolve it when followed and report the actual result. Keep navigation initiated by a user distinct from a model request's captured links. An `agent:<name>` reference is a weak reference naming an Agent in the same session by its percent-encoded title: in prose it renders with the paradigm's Agent profile card(s) without triggering delivery, while a collaboration resource such as a Room may interpret `agent:` links in its own messages to wake matching exposed members.

A resource can return a file from `locationFiles` as `{ filename, ref }` for a provider address or `{ filename, content }` for a stored `ContentRef`. The host uses that file for delivery and for thumbnails requested by Markdown image references. The location opener receives the target resource's content reader. Forward the optional lookup signal to cancellable calls. A normal link does not request a thumbnail.

A source's location actions express what users can do with the original material independently of its preview format. Declare those actions with the resource rather than teaching shared chips and viewers to recognize particular resource kinds. Resolve the actual target when an action runs: an earlier preview is not proof of current availability. An internal preview, a system application, and a file-manager reveal can reach the same source without exporting a copy or treating an unsaved editor draft as saved content.

Opening a file should preserve its meaning as file content. Text inside it does not become another application interaction contract merely because the viewer can recognize a link-like string.

For static HTML, check `application.directoryPreview`. Pass the runtime's absolute directory root and a relative entry to `mountDirectory(root, entry, signal)`. Display the returned `url` in a separate-origin frame. Call `dispose()` when leaving preview or bind the mount to an abort signal. Aborting cancels a pending request or releases the active mount. Check `application.htmlPreview` separately for the offline widget sandbox. A directory preview service alone does not supply one.

When `directoryPreview.network` is true, require an explicit user action. The mount starts a temporary listener, and the page can read supported static files throughout the supplied root. Keep the mount and its optional signal alive while a linked tab needs the assets. Closing the owning Web Access connection also ends access.

## Keep transfers with the right owner

Use immutable retained content when a preview and an export must refer to exactly the same bytes. A file reference is more appropriate when the intent is to resolve content at consumption time. Make that choice before presenting the transfer as a saved result.

Use `application.files.deliver(filename, source, signal)` for an existing `PreviewSource`, independent of whether it is previewable. Desktop returns `saved` or `cancelled`. Web Access returns `requested` after handing a single-use address to the browser, not after the download completes. The initiating view can cancel before handoff; a browser transfer then belongs to the live workbench connection. For exports generated in the view, `application.files.save(filename, stream)` still assembles the bytes in memory on Web Access.

To reuse stored content in another input, call `destination.retain(refs, source)` before closing the source or navigating away from its history. Pass the host's object content reader or input directly. The whole batch must be readable. The destination holds the same references. Keep the original parts and their metadata. It does not download or re-upload the files.

Use `application.files.thumbnail(content, ref, signal)` for inline images. It returns a small PNG `Blob` from a host content reader and a stored `ContentRef`. If no thumbnail is available, keep the file actions and show metadata rather than fetching the original.

For explicit viewing, supply a `PreviewSource`: `{ content, ref }` for a stored item and `{ file }` for a provider `FileRef`. An image or PDF reference is resolved once into a size-limited temporary snapshot when opened. Audio and video require stored content.

- `application.files.preview(source, mediaType, signal)` returns a temporary `url` for a native image, audio or video element and the stored byte `size`. The host checks the actual image format and dimensions before serving it. Browser codec support determines whether media plays.
- `application.files.pdf(source, signal)` returns a document handle. Its `page(number, signal)` method returns a JPEG `image` Blob and total `pages`. Page numbers start at one. Cancel an obsolete page independently when changing pages.

Keep the viewer signal live while viewing, including during seeks, and abort it on failure or close. Revoke object URLs created from thumbnail or page Blobs when replacing or removing them. The captured source survives closing the original input but ends with the renderer connection. Keep temporary URLs out of saved data and messages. Errors with `code` set to `preview_too_large` or `preview_password` identify a preview limit or password-protected document; other failures can be presented as an unavailable preview.

The view owns pending indicators and feedback for a transfer it starts. Its cancellation signal should stop that transfer, not unrelated readers or the resource's independent services. Treat an unavailable source or failed transfer as a failure, not as empty content. Gate desktop-only drop features (such as resolving local filesystem paths from dropped `File` objects) on host capabilities like `capabilities.pathForFile` so browser clients degrade cleanly to upload/attachment transfers.

## Separate settings drafts from shared configuration

A settings page owns its edit draft and interaction state; the backend owns shared configuration. Closing the page ends view subscriptions, not every service affected by the settings.

Choose managed configuration for schema-validated settings. Other domain data may need a different persistence model. Avoid treating every editable value as configuration simply because it appears on a settings page.

## Offer commands as focused interactions

Use the application palette for actions and controls that are useful without opening a full editor. Decide whether an inapplicable action should be absent or whether a temporarily unavailable action should remain visible with a reason.

An asynchronous command owns its pending and failure state. Close its interface when the intended result is known, not merely when work was dispatched. Backend work still uses the plugin's ordinary communication and authorization boundaries.

For example, a compact-row preference and a reset action should address the same preference. The palette is another interaction surface, not a second store. A real control should own its input interaction rather than masquerading as an action row.

## Keep language independent of work

Localize interface explanations without changing protocol identifiers, user content, or raw diagnostics. Changing the UI language should not reset drafts or running operations. Keep translation choices in presentation rather than making business state depend on rendered text.
