# Workbench interaction and state

The workbench presents objects and their execution while keeping frontend state separate from backend work and persistence.

## Home, navigation, and settings

Startup opens Home without automatically loading an existing session. Selecting a session loads its workbench. Home hosts a plugin-provided entry interface; that plugin owns the interaction, business validation, and assembly of a new session with its initial title. The host imposes no initial-message or Agent-resource requirement.

Once folders exist, the sidebar offers a folder view (named folders in stable name order, collapsible, showing color, followed by ungrouped sessions) and a recent flat view (each row marked with its folder's color dot). Without folders the list is flat and the switch is absent. Session order follows creation order, newest first, so opening or using a session does not move it. The chosen view and collapsed groups persist across restarts as incidental UI state.

Creation is a session lifecycle transition. The runtime invalidates the catalog for every connected page after a session entry or template start commits, even when no page watches the new session. A rolled-back initialization or a repeat receipt for an existing session does not change membership. Navigation belongs to the initiating page; catalog updates do not depend on navigation, a title change or the first workbench projection.

Each session row shows a muted relative time of its last change: the catalog supplies the latest stored record time on any branch, and live commits replace it with receipt time. Commits that append or complete records notify the frontend by session identity alone whether or not the session is open; cursor movement and catalog metadata (completion, keep-awake, folder, sleep) do not count as changes. Receipts coalesce per settle interval, one shared clock refreshes labels periodically and on window visibility, and the time yields to row actions when revealed.

Home keeps a folder selection for the next started session. The host supplies the folder control and its selection to the entry, which places the control in its own interface and passes the selection to session creation. Template cards tint their preview with the folder color of the folder that receives their sessions and name that folder in their caption.

The sole entry is displayed directly. With several entries, General settings holds the user's choice. An unavailable selection requires a new choice rather than silent replacement. Without an entry, Home explains that an Agent paradigm plugin is required. Host template access remains independent of entry availability.

Builtin's entry owns Agent/model controls, optional initial resource assembly (directories plus dynamically surfaced parameterless creation entries alongside core resources such as Web, Terminal, MCP, and Subagent Pool), and setup guidance for its configuration. Its composer and conversations support text and file input, including file-only messages and starting directly into a workspace without an initial message. Opening a workspace without an initial message shows the canvas directly with no open islands; submitting an initial message opens and focuses the Agent island with the canvas hidden. Attachments remain input parts rather than implicit resource cards. Draft attachments retain names and media types; previews load on demand. Other plugins can provide directory selection, forms, terminals, or other entry interactions.

Settings is one root island: category navigation on the card shell beside the open page on an inset sheet, matching the object card's shell-and-content layering. Application pages come first; plugin-declared configuration pages follow, grouped under the contributing plugin's name, and the open page's header repeats that attribution. Roles, for example, appears under builtin. Plugins can declare several pages or none. A wide root always shows a page, opening the first category by default, so switching categories is one step. When detail islands or a narrow window leave too little width for both columns, the root shows the navigation as a list and an opened page in its place with a way back.

Plugins is a main view below Usage. The titlebar switches between Marketplace and Local, and marks Local with issue or available-update counts from the shared plugin and catalog state. Marketplace displays a searchable, filterable grid sorted by cached popularity, stars, recent publish date, listing date, or name; the public npm scope determines official identity independently of publisher keywords. Selecting a listing opens a wide detail island (replacing any previously opened listing island) with package artwork, metrics, README, links, peer requirements, and recent versions. A matching npm package or local plugin ID leads to the existing management entry or an update preview rather than a second installation. Install, update and reinstall resolve the running build’s release channel through the same npm preview and confirmation. The version history is read-only. Only direct npm entry asks for a package name. One installer island displays the operation explicitly opened by this client. A lookup in another client can supersede a preview without transferring the panel’s confirmation or cancellation to the new operation. A version lookup is not a catalog update. Closing the island before confirmation cancels the lookup or discards its plan. After confirmation, the overview provides a way back to background work, pending build approval and unseen failures when the installer is closed. Successful changes share the restart notice.

Local presents a searchable list grouped into installed packages and packages included with the application, with enablement switches, available-update hints derived from the marketplace cache, and a restart action when the next startup differs. Each row opens a detail island with the plugin's running state, diagnostics, package information, next-start change, links to contributed settings pages, and cached public npm documentation and version history for managed packages and matching directory plugins. A directory matches by catalog plugin ID. Its public listing identifies the documentation source but does not make the directory an npm replacement target. The list keeps a removed package visible until restart, because it is still running. Settings navigation has no separate plugin list beside its page entries. Plugin management remains available when a plugin has no configuration page or fails to load.

About owns version, update state, channel selection, and log access. The titlebar update indicator consumes the same state. General settings owns automatic sleep, archival, recycle-bin retention preferences, the recycle-bin entry, and desktop notification preferences (OS notifications are raised from the main process when the window is unfocused or inactive). Sleeping sessions remain in the sidebar, dimmed with a moon icon; opening one renews user attention before its resources attach. Keep-awake is a per-session menu setting that prevents automatic sleep only.

## Startup and failure presentation

The startup view reports actual preparation and loading phases, using saved preferences only after host storage becomes available. Data-preparation failure opens recovery UI; ordinary startup failure exposes diagnostics, logs, and restart.

Window controls and dragging remain usable. The main process handles failures that prevent the renderer or bridge from presenting its own recovery.

Runtime readiness and frontend plugin preparation precede mounting Home. Loading feedback is delayed to avoid a flash on fast startup.

After Home mounts, a persistent toast names the plugins with backend or interface loading problems and links to the Plugins page. Storage failures have their own startup notice. Package information problems alone stay on the Plugins page.

## State and feedback ownership

The session controller owns connection state and view-read failures. Individual commands, forms, and buttons own their pending and error state. Ordinary writes do not mark the whole workbench unavailable.

Initial reads can show a loading state. Updates retain existing content and component identity. A failed reread labels retained content as old; missing initial content uses an empty failure view. A stopped runtime requires restart rather than a misleading reread action.

Current values follow backend processing order. Subscriptions establish change observation before reading. Commands return independently of view synchronization.

View subscriptions and projections follow session visibility. User-created drafts and selected per-item view state follow object presence in frontend memory. Leaving the current projection releases retained object state. Restart does not restore those memory-only values.

## Session activity and notices

The sidebar observes titles, live resource activities, and resource notices without loading conversations. Activity describes work still in progress or an instance that is still open; a notice describes an occurrence worth bringing to the user. Open instances remain visible without implying task progress. Both are independent of timeline occupancy and the Agent's domain execution state.

The backend retains independent activity scopes for the lifetime of the work or instance, regardless of whether the session is being viewed. The frontend subscribes to activity invalidations before reading the current snapshot, on initial connection and reconnection. Invalidation events carry no activity state, and the event bus does not replay a disconnected interval. Restart reconstructs neither live scopes nor notices from history or persistence.

Running activity, with optional progress, and notices display independently. Starting work does not clear a notice, and raising a notice does not replace running activity. Each distinct attention, success, and error kind is retained per resource; a summary's severity does not discard the other kinds. Viewing a session consumes its notices without removing activity or resolving business interactions. The session preview shows status details without navigating or consuming notices. Notices arriving while their session is viewed are consumed there rather than retained as unread reminders.

On desktops supporting the Dynamic Island, both pages observe the same unread marks. The visible, focused workbench consumes its current session. An expanded desktop item consumes one resource even after losing focus. Other hosts keep page-local marks. The island combines current work (not passive instances), unread marks, explicit pins and the expanded selection by session and resource identity. Membership changes preserve the relative order of surviving items. A repeated occurrence can surface a resource again in Compact View even if the unread kind was already present. An active request for attention takes precedence over ordinary completions. Expanded selection outlives consumption until collapse or switching. Saved resource identities and observed workbench changes supply current names and availability for every member. Only an active session supplies a live view. Neither view holds user attention for the [sleep policy](object-model.md). Opening the main window carries the exact reference through workbench navigation and its close guards.

Agent activity covers the full task, including tool waits, retry waits, and automatic context maintenance, rather than only model streaming. Manual compaction has its own task scope and reports its own result, not the outcome of an earlier conversational turn. Cancellation retains activity until work settles and does not manufacture an attention notice. Completion and failure notices are explicit domain decisions, not automatic consequences of ending an activity.

The enabled island listens for builtin Agent notices independently of unread marks and OS delivery. The Agent owns the summary material. Execution progress identifies notified calls by live block ID; each keeps its own question text and summary until it leaves execution. The front interaction selects the compact line, regardless of the order in which Utility requests finish. A task result replaces pending interactions and belongs to the current history path. The failure code identifies what stopped the task, not an earlier attempt that was retried. Summaries are transient presentation data, not history, model context or additional notices.

The session icon and title share one navigation button. Its accessible name includes the status summary. Hovering over the row or focusing it with the keyboard opens the preview. The action menu has its own hit target. Renaming preserves the local edit draft while background titles change. Archiving confirms the effect on running resources.

## Canvas and cards

Every object renders in the shared card shell and surface. Resource declarations supply default geometry. User size, position, visibility, folding, and viewport are view data outside history.

The canvas owns one controlled React Flow graph. Session updates supply objects, links and saved layout; changesets carry selection, measurement and active gestures. A drag commits all moved positions together. Expanded nodes use their configured dimensions. Folded nodes keep their width and let React Flow measure the titlebar.

Card content observes its object projection, the shared session record snapshot and view readiness separately from canvas layout and island focus. Moving the viewport does not replace the record snapshot or unchanged card geometry. Layout uses the dimensions of the decoded presentation, including renderer-specific minimum sizes, without retaining the renderer's elements. A new presentation gets its own dimensions, even for the same object.

All card resolvers choose slots from the projection alone. Each mounted canvas card or object island can reuse the resolved elements while its projection is unchanged. The desktop Dynamic Island resolves from the projection and the selected resource's status. The host binds resource capabilities and session observation where views mount, so components that need history can subscribe without making the resolver depend on it.

The canvas derives detail activity from the active page, zoom and transformed card bounds. A margin around the viewport lets approaching cards resume before they enter. The selector returns a mode, not a position, so panning within a mode does not update the card. Card bodies remain mounted and allow the browser to skip offscreen rendering. The session controller continues to apply live deltas; inactive views sample current blocks on render instead of subscribing to progress.

Below the detail zoom threshold, a card shows its kind icon and title over the inert, still-mounted surface. Only the fixed body skips rendering after the fade. The title bar remains measurable for folded cards, and handles stay outside the skipped region. The overlay compensates for viewport scale inside the card bounds, so fitting labels never moves cards or link endpoints. Double-clicking an overview card or navigating to a single card's expanded content prioritizes detail zoom over fitting an oversized card in full. Framing the graph or a selection still fits the entire target.

Agent, Room and Reactor cards defer new history observations while inactive. A mounted reader keeps its last observation and resumes from the current path rather than replaying intermediate views. Agent conversations also keep their displayed live tail. These presentation decisions do not suspend execution, message delivery or the card's independent status projection. Browser viewers require both active presentation and an intersecting stage in a visible document.

The terminal title bar and body share a status channel. Only a mounted xterm screen owns a [screen subscription](resource-tools.md#terminal-transport). First presentation creates the screen; subsequent pans and overview transitions retain its parser and local scroll position. Folding removes the screen and its subscription while the title bar continues to follow shell state.

Note cards defer Markdown previews until first presentation and keep the displayed document and scroll container while dormant. The editor continues observing saved changes independently. Timer and Alarm cards mount their editing controls on the first edit and keep them through subsequent flips. Only a presented Timer in a visible document schedules countdown ticks; it recalculates from the deadline on return. Backend scheduling is independent of these views.

Board and Todo cards defer automatic body reads while dormant. Returning to detail uses the current change marker, so panning alone does not reset Todo pagination. Independent task islands follow their own subscriptions. Shared list changes, notification routing and Board history are independent of card presentation.

Conversations and Chat defer automatic reads of observed conversations and messages, not provider activity, delivery, sending or manual refresh. An old message page stays visible during a reload, but a Chat reference waits for the current page before resolving its target. When a connection becomes unavailable or disabled, Chat clears the page and reply target without clearing the draft.

Browser diagnostics belong to the page, not to an image viewer. The page retains Console and Network entries and their error counts even without an open panel. Each active diagnostics panel subscribes to its own ordered channel. A snapshot establishes the retained rows; subsequent events append, evict, replace or clear rows. The panel applies every event but publishes one list per animation frame at most. Request headers and bodies remain separate, on-demand reads. Neither image refresh nor navigation controls subscribe to log traffic.

Each card places handles using its connections and neighboring nodes. Native paths connect the endpoints without routing around unrelated cards. Box selection selects cards and highlights their links. Only explicitly selected edges are deletion targets; the session projection determines when a link leaves the graph.

Auxiliary panels respond to card width rather than window width or canvas zoom, and the host owns their title, close action, and containment.

Card size presets are Small, Medium, and Large, with Medium using the resource's default geometry. Presets respect the resource's minimum dimensions and the workbench's maximum dimensions. Double-clicking the resize handle or choosing the menu's restore action clears the size override and restores the resource's current default geometry.

New cards find a nearby empty rectangle using actual card sizes. Model-created resources prefer the caller’s location; user creation prefers the viewport. Drop placement uses the drop point. Existing cards retain their position.

Arrange explicitly runs the layout engine over visible cards and links, preserves the graph center, and commits positions together. It retains size and other view choices. Streaming updates never trigger automatic full arrangement.

Locate reveals hidden cards when needed, waits for measurement, and frames their bounds. Content scroll belongs to content; canvas pan and zoom use the canvas’s gestures unless an actual nested interaction owns them.

Hiding is available through the object panel. Removing is a distinct confirmed object operation governed by busy state.

## Auxiliary panels and object islands

Card panels show supplemental object information within the same card width. Wide cards split body and panel; narrow cards overlay the body. Opening a panel preserves the body mount, and only the selected panel is mounted.

The card shell owns panel focus, switching, closing, and Escape handling. Independent popovers handle Escape first. Closing restores the opening control when available.

Opening an object in an island moves its content out of the canvas card into an ordinary island. Each object has at most one island: while it is open, the card shows a placeholder with a return control and no open control, so the content mounts once. Several objects can be open side by side. Moving content between card and island may remount it but preserves object-retained state and backend work.

## Window and island layout

Window owns the titlebar and the managed space below it. Pages move within that space as units, with settings to the left of the main page; islands are columns within a weave. Descendants do not compensate for the titlebar themselves. Window state supplies the titlebar mode and native fullscreen state: fullscreen removes controls-specific space, maximization keeps it, and Windows and Linux use the actual controls-overlay safe region rather than a fixed button width. The Linux native-titlebar switch is resolved when the window is created and requires restart.

Window dragging is confined to the titlebar band (including its outer margins and the gap above Space), while the content space below does not participate in drag regions. Interactive titlebar controls and portaled overlays that can cover the titlebar exclude dragging explicitly, and a descendant drag-region reset keeps nested controls from contributing extra region rects.

Islands declare a minimum width, a growth weight, and an optional maximum. When they fit, space is distributed and the strip is centered. When they overflow, islands fall back to their minimums and the focused island is revealed within the weave without moving the docked panels; segment navigation reaches islands that are completely displaced. Layout calculations stay independent of business components, which request island operations through the shared interface.

An island shell's border, clipping, and focus highlight are independent of its fill and stay outside clipped content. Content that paints its own background, such as the canvas, uses a transparent shell so entry and exit reveal the window material rather than an unrelated card fill. Page-region cleanup releases only the island instances that region opened; sharing a containing island does not join another region's islands to its lifetime.

## Islands

The main page composes the session navigation dock, the central Weave, and an optional right docked panel side by side. Both docked panels stay within the page while visible. They reserve width rather than overlaying content, and users explicitly hide or close them to return that width to the central Weave. Island overflow and focus following move only the central Weave, never the docked panels.

Space switches whole pages (the main page and settings) as units. The main page remains mounted and inert while settings are active, retaining sidebar visibility, its docked panel, and the Island arrangement. Switching sessions or returning Home closes the docked panel after the current Islands accept navigation through their close guards.

Weave coordinates the central root and ordinary Islands. In a session, the canvas is the root: it stays first, cannot close, and can be hidden while ordinary islands remain open or shown beside them. Opening a new island preserves current canvas visibility. The titlebar's side columns never shrink below their own controls, so the island navigation bar takes the remaining width and stays centered while both sides fit.

The island navigation bar mirrors the strip directly (pinned canvas followed by open object or plugin islands), showing each island's icon, label, disambiguated description, and unsaved indicator. Items keep readable widths rather than collapsing to icons; overflow scrolls horizontally behind a trailing `+N` searchable list. Dragging or keyboard reordering commits the new order on release (Escape cancels).

An island item's context menu exposes size, swap, opener navigation, card location (while the canvas is visible), and close actions (single, others, or to the right). Batch closes spare the target's opener chain and consult unsaved-content guards once for the batch. Hovering a close control highlights every island that closes with it; relationships are otherwise not drawn, since position never implies ownership.

The Access, Objects, and History panels form one mutually exclusive segmented choice in the titlebar actions. These docked panels share Panel presentation with Island content without participating in Island ownership, arrangement, or focus following, and stay distinct from object-internal auxiliary panels.

Closing an island restores focus to the control that opened it when that control is still available. Islands separate closing from cancelling an operation. Escape invokes a cancellation action only when the focused island explicitly declares one; it never closes a functional island merely because that island can close. A cancellation action owns its outcome and uses the normal close guards if it closes the island. Settings declares cancellation to return from an opened page to the navigation list when only one column fits, and otherwise to the main page.

Ordinary islands behave like windows. A new island opens at the right end; background opening (such as middle-click or `Alt+Click`) appends it without moving focus or scrolling the strip. Each live island has a stable host-owned instance identity and a content lookup key unique within its weave, with plugin keys isolated by plugin identity. Opening an already bound key locates that instance without replacing its content or transferring ownership. Instance identity governs component lifetime, focus, arrangement, guards, cancellation, ownership, and targeted cleanup; a lookup key identifies the content to locate.

An editor can bind its existing instance to a different content key without remounting, changing arrangement, or closing its children. A new entry keeps a creation key until saving establishes its stored identity, then binds the saved-object key in place. Editable object identities use the same transition after a successful rename. The old key becomes available for another creation. An occupied key rejects the binding without changing either instance; successful persistence remains successful even when a later binding fails. Binding changes lookup, not the represented resource location or its restoration destination.

Each island records the instance that opened it. Closing an island also closes the islands it opened, transitively, regardless of where the user has moved them; position never implies a relationship. Page regions track the instances they created, so rebinding or reusing a key does not transfer cleanup ownership. The island menu in each island's chrome swaps it with its left or right neighbor and sets its size. Without a chosen size an island shares the weave; a size preset holds regardless of the window and may make the strip scroll horizontally, following the focused island.

The arrangement of restorable islands, including which island was focused and whether the canvas is visible, is session layout state saved beside card views and the canvas viewport and outside history. Restorable islands are object islands and resource locations opened through resource navigation; other islands exist only while open. Switching sessions closes the current session's islands through their guards. On return or after a restart, the viewport reveals the last focused island, or starts at the canvas if the focus was not recorded or that island could not be restored. Restoration creates fresh live instances, reconstructs lookup keys from the saved views, and maps saved ownership and focus references to the surviving instances. A currently open instance wins a duplicate content key without losing its content or arrangement. Islands whose object or resource leaves the current projection close without consulting guards, together with the islands they opened, and the projection omits them.

Templates capture only the object islands of selected objects, in their current left-to-right order and with their chosen widths. If the saved session focus belongs to one of those islands, the template records its object identity. A new session maps that focus and the island layout to its new object identities and uses normal session layout restoration. Without a saved focus, it starts at the canvas. Resource-location islands and temporary panels remain outside template state.

## Files across clients

Directories, terminal working directories, and installed plugin source paths belong to the runtime machine. The runtime resolves directory navigation and returns native paths for every destination. The renderer treats those paths as addresses supplied by the runtime. Device file pickers and external drops supply file contents for staging. Resource locations and file references identify existing project content. The shared interface opens resource locations and delivers files to the current device. A shell with access to the runtime filesystem can also offer system application and file manager actions.

## Content expansion

Resource views can open content in an island from a canvas card or an object island. Expansion leaves the source in place. The new island belongs to the island containing its source and opens at the right end of the weave.

The host owns containment, placement, focus restoration, and close coordination. Plugins own the content and its operations. Expanded content has its own mounted region and receives explicit domain inputs; closing or remounting its source card does not discard its editing state. Resource-bound operations still require the resource to be available.

Resource location opening is a common frontend capability. The host resolves current resource presence and delegates an opaque location to the resource's registered open handler. Empty locations (with optional fragments) still pass through the open handler so plugins can map fragments to in-card or island destinations, falling back to locating the resource (focusing an open island or revealing and expanding its canvas card) when no opener handles it. Explicit locate uses the same behavior; failed non-empty opens report a toast error. User and plugin navigation have no model-request authorization filter, and removed resources produce a missing-resource notice.

The target plugin owns location interpretation, operations, and expanded views. Detail islands receive direct resource action, channel, locate, and workbench-projection subscription capabilities so they stay live even while the canvas card is collapsed or unmounted; cross-plugin opens retain the target's island identity and plugin region. Reference URL fragments travel as navigation hints separate from the resource location. A plugin can send an in-memory navigation request to a located island without replacing its content or recording the request in the restored arrangement.

Island content is frontend state outside history. Unsaved panels confirm discarding edits on closure, closure through the island that opened them, session navigation, application exit, and window reload. Saving remains an explicit content operation; a failed save retains the draft.

The directory plugin dispatches file content to independent text and image surfaces; the host does not interpret file formats. Text editors own their island buffer, follow last-write-wins semantics on save, sync external updates into clean buffers, preserve dirty drafts behind a reload/dismiss notice, and flag deleted files. Editing does not reinterpret or update earlier tool results. Git gutter marks compare the buffer with a captured HEAD baseline, and editor and diff views cross-navigate between live content and changes.

Directory browsing and change review are plugin-owned views of current external state. Tree expansion is lazy, while path search spans the full directory without expanding the tree. Git status and diff views separate staged, unstaged, and working-tree changes, keep untracked-directory summaries terminal, and keep selected diffs independent of editor buffers and recorded tool results. Branch and worktree details load on demand, and removing a worktree unmounts active session Directory resources pointing into it.

Directory and Manual cards defer the tree and its title actions until first detail presentation. A folded title can refresh explicitly without starting automatic listing reads. Once mounted, the Directory title keeps observing Git summaries. While no body needs detail, the tree coalesces invalidations for tracked directories and defers automatic path searches and Git tree updates. Returning to Files reconciles affected listings and the current search without replaying intermediate changes. Panning preserves the model, local controls and in-flight edits.

Directory observation belongs to views, not resource attachment or background Agent execution. Directory cards, diff panels, file editors and HTML previews subscribe independently to one reference-counted watch per resource. The last subscriber releases native observation. Retained tree intent can survive that release; reopening starts a fresh observation. Filesystem notifications invalidate state rather than establish Git status or record an operation history.

## Links and workbench panels

Drag from a resource to a link-capable receiver to establish a directed link. Direction follows resource semantics, not card position. Two opposite links can render as one double-arrow edge while retaining separate stored relations.

Link reception is declared only by the resource's backend implementation. The host projects that capability with each workbench object, and canvas endpoints, connection validation, and the Access panel consume it. Renderer resource descriptions own presentation metadata. An unavailable backend cannot receive new links. Link capability is current runtime metadata and is not stored in session history.

The object panel offers a flat searchable object list that indicates which objects are currently open in islands, lets users open, focus, or close object islands, and when the canvas is visible locates and toggles card visibility. The Access panel edits actual directed links and explains request-boundary effects without inventing per-link pending status.

The history panel lists individual records in actual append order. Source filters use record provenance. Branch tabs organize continuations and shared positions.

The complete metadata tree remains navigable while visible history rows read their bodies on demand. Plugin record renderers declare structured titles, optional landmark details, copyable text, event icons, and statuses, while the host owns row layout, truncation, tooltips, and row actions. Search reads every candidate in the selected branch and source scope in batches, reports progress and failure, and retains matching identities rather than the scanned bodies. An unloaded or failed row is distinct from an unreadable stored record.

Selecting a history item or tab changes only a candidate. Explicit continuation, confirmation, and settled-state checks precede a cursor change. The workbench has no separate historical preview cursor.

## Agent conversation

Messages use structured sender data to distinguish user input, incoming Agent messages, and resource events. Incoming messages identify their source; event messages use a shared event icon and blue surface. All sources share body rendering. Model communication envelopes remain implementation data.

Agent conversations and Rooms share a bidirectional windowed record reader. Approaching an edge loads adjacent records; above the high watermark, distant chunks evict from one side toward the low watermark while protecting the visible range and neighboring chunks. Locating a turn or Room message reference outside the window loads the target neighborhood directly on the active branch. Rooms also virtualize their resident rows.

An unrelated append can reuse a previous read: the last relevant record fixes its ancestry, and pending record IDs distinguish completions within that prefix. Leaving the observed path requires a fresh read. Only mounted readers hold these snapshots; the retained reading window stores no session handles.

Mounted Agent readers share a timeline metadata index but select their observations independently. The conversation follows its own group and any positions needed for feedback. Steps follows ungrouped inputs and execution records. The context meter follows executions and pruning across groups and ungrouped checkpoints.

Room messages are immutable, so the last message on the selected path identifies the message history independently of topic and membership changes. Pagination and reference jumps can still move the window within that history. A pending jump waits for active presentation and the current read before resolving its target.

The Reactor list observes grouped inputs, executions, tool operations and run endings across the resource. Details scope this selection to one run. Readers check outstanding tool IDs for in-place completions even when another run owns the latest record. Mounted previews read only their selected bodies; only the list groups runs by local calendar day.

The Agent conversation uses the record window as its only scrolling window. All unfolded items in it participate in normal document flow. Moving an item outside the viewport does not unmount its Markdown, previews, or interactive widgets. Text selection and browser find cover mounted content. Eviction and folding can unmount items; retained item choices survive independently of component-local state.

Live rows separate their current content from the timeline structure. Text, thinking, tool drafts and running results can change within a slot without regrouping history or replaying entrances. The slot follows the response and block ordinal, not the display ID. Changes to membership, order, block kind or tool phase, and the end of text generation, go through normal composition so folds and blank thinking rows can change. A pending history read retains the latest content, not just the original slot.

On first mount the conversation keeps its rows in layout but hidden. An empty Markdown fallback is not evidence that the viewport needs more history: the conversation waits until mounted Markdown layout placeholders settle before deciding whether to backfill earlier records and positioning at the live tip or a requested turn, then reveals the timeline and outline together. This wait excludes embedded previews, image loading, and the end of live generation. It does not block the composer, workbench navigation, or read errors, and does not repeat on pagination or subsequent output.

A partial turn can read earlier records for complete footer measurements without displaying those messages. Live blocks and execution status appear only when the window reaches the tip. If execution stops before the pending history read finishes, the retained live tail stays open and keeps the space for its footer. A recorded final reply can arrive first instead: its measurements replace the working row even while execution winds down. Maintenance and retries have their own status while active. The Steps display reads an independent logical timeline query so moving the reading window leaves step state alone.

The return-to-latest button is visible when more records exist below the resident window or the viewport is above the end of the document. Following output is a separate reading choice. Scrolling away or navigating to an earlier item pauses following. Scrolling down to the live tip, explicitly returning to the latest output, or submitting or resuming work restores it. When a shorter document brings the end into view, the button disappears without resuming follow. New output then reveals the button again if it extends below the viewport.

The browser anchors ordinary reflow. Folding removes process details in one DOM update; entrance motion does not retain departing rows. Before a structural change the timeline captures the reader's row and its offset. Manual toggles prefer the focused summary. When a reply settles, its first visible text block takes precedence over disappearing process details above it. Anchoring the reply rather than the end of the document lets additional text or wrapped measurements grow below the reader. If the anchor itself folds away, the timeline locates its summary. Followers stay at the end. Structural changes and observed resizes refresh the scroll baseline. Only movement within the same scroll range changes follow state through ordinary scroll events.

The outline numbers every input on the Agent's active timeline from the pinned checkpoint boundary to the tip, including additional inputs within a turn. The record window limits rendered rows, not chapter membership or search. The card caches short previews by input ID; the timeline determines their order. Outline selections and incoming references use the same record locator without moving the execution cursor.

After the timeline restores its scroll anchor, the outline measures resident input offsets independently of canvas zoom. A window can start inside a reply, so content above its first input still belongs to the preceding chapter when one exists. The progress fill requires a measurable input start and either the next input or the actual timeline end. A window edge alone cannot supply either position. Explicit jumps within the window use the short conversation transition regardless of distance. The destination tracks layout changes during the jump, and reader scrolling interrupts it. Reduced motion and jumps that replace the window position the destination directly.

Content ownership determines Markdown syntax, independently of streaming or export. Package READMEs, skill instructions and fetched web pages use the standard Comark parser without workbench references, component directives or executable previews. They share prose, tables and code presentation with rich messages. A saved reply or shared excerpt retains the rich syntax of the original message.

History and live output share Comark's document format and components. Each message has its own incremental parser. While a streaming parse is pending, intermediate revisions stay out of the parser queue. The next parse takes the latest source. The final document always gets a full parse, even when its text matches the last streaming revision. Reused nodes already contain Comark UI's rendered blocks, so the preset transforms only the new tail during incremental parsing.

Static messages and shared documents omit animation effects. Each Markdown stream takes its animation from Appearance when streaming starts, with system reduced motion taking precedence. Comark selects its renderer by the presence of effects, so the message keeps that choice through the final full parse. This preserves mounted content when the preference changes. The effects decorate incoming text without withholding table rows or cells.

The parser checks a preview's closing line against the input before automatic Markdown completion. A synthetic delimiter can help lay out a partial message but cannot release code to a plugin. Layout containers allow plugin previews; source containers keep their own interpretation of the fence. Code groups preserve Mermaid and math fences as ordinary code. Generic tabs can display those rendered blocks. The host composes localized controls with Comark’s code and chart clients. Chart diagnostics stay on the affected chart, and its source data remains readable when drawing fails. Shared images use the same preview eligibility as the original message.

Fragment navigation reveals the containing disclosures, tabs and file panels before focusing the destination. Markdown footnotes navigate within their containing Markdown surface, with document-local anchor identities and return links. Whole-document parsing resolves cross-block footnotes when generation ends and on historical loads. External web destinations open in the browser. Resource destinations carry an instance ID and an opaque location and use the same resource opening capability as resource views. File contents retain their own viewer contract rather than inheriting the Agent interface's link behavior.

Composer controls follow the Agent’s execution state: stop while running, continue for incomplete work, and ordinary send otherwise. The current history path determines whether the latest input has a final reply: a normally finished response with visible text and no tool calls. Finishing a tool batch or a reasoning-only response does not supply that reply. Once recorded, the reply stays available while the Agent is busy with other work on the same history path. The timeline shows recorded output and outcomes without adding a separate turn cancellation entry or changing earlier results. A process summary groups activity for reading; it does not decide whether the turn has an answer. Configuration changes apply to the next request.

## Drafts and conversation presentation

Agent drafts preserve complete text, stored files, file references, sender, and delivery mode. Their preview never replaces the stored input. File references display descriptive metadata without fetching content. Mode changes and reorder operations act by identity and follow backend order.

Taking a draft into an empty composer removes it from drafts. Swapping with composer content places that content in the old slot as a retained user draft. Taking an incoming Agent or event message into the composer makes subsequent submission user input. The handoff preserves the part sequence and acquires stored-file leases before replacing the visible value. File references copy as data. The composer combines text into one body and keeps attachments in their relative order.

A save borrows a content hold for one attempt; the editor retains the source for retry. An exchange with an uncertain outcome keeps both holds and the original submission identity until resolved or closed. Explicit failure preserves the original content. Restoration does not send drafts automatically.

One object-retained input owner admits operations that submit or replace composer content, derives the editor lock, and publishes operation and exchange-recovery state explicitly. Draft content and upload state have their own notifications; an unchanged editor lock is not a signal for unrelated operation-state changes. View remounts preserve both input content and a pending exchange.

Group process disclosure by input, independently of execution turns and their measurements. A steer can start another group in the same turn. Keep the running tail available for interaction. A process summary covers only its own execution detail: notices and compaction markers can fold between the first and last model blocks of that group, regardless of severity. Feedback outside that span stays in place. Do not create a process summary for feedback alone.

Keep the complete body of a group’s final response visible when it completed normally. Failure does not promote an earlier intermediate reply into a final answer. Turn measurements and the turn's copy action retain the execution turn's scope.

Manual expansion preserves the summary’s reading position. Automatic collapse respects whether the view follows output or reads earlier content.

## Context maintenance and diagnostics

A context pruning event appears at its recorded position with the number of tool calls removed from working context. The original tool cards continue to show what happened. Pruning does not move the reading boundary. Compaction and nonempty pruning reviews mark the input growth chart. A changed checkpoint selection or nonempty pruning review invalidates the previous window measurement. An empty review leaves it valid.

Compaction uses the ordinary execution status and task-wide elapsed time while running. Its saved record appears as an occurrence at the actual timeline position, without acting as a content divider. On a fresh frontend load, the latest checkpoint occurrence across all methods determines the lower bound of the conversation reading window. A collapsible summary sits immediately before the first retained record when the resident window reaches that boundary; attempting to locate a turn before that boundary reports that it precedes the compaction boundary instead of loading replaced history. Expanding the checkpoint shows readable text when available; opaque checkpoints identify their protocol and model. The occurrence and boundary summary derive from the same saved record without rewriting history. Automatic compaction keeps the mounted reading window in place. Successful completion of the manual command resets the window and its outline to the new boundary. Intermediate segments do not trigger a reset. With no retained messages before the checkpoint, a single expandable separator represents it instead of a separator plus an occurrence.

Diagnostics read saved requests and completion data. They do not reconstruct historical prompts from current configuration or start new requests.

Context capacity uses reported input tokens from the relevant request and its actual model. Text composition uses character counts from projection. These units are never converted into each other by assumption.

E2E output rate divides reported output by measured request duration. Aggregates divide eligible token totals by eligible duration totals rather than averaging rates. Missing timings, counts, or valid denominators remain unknown.

Reference costs derive from recorded request usage and current model prices. Account usage has separate provider observations and must not be presented as a response cost.

## Errors and question handling

Agent execution errors and warnings appear inline in the owning conversation at their actual occurrence position, including request preparation, sending, provider responses, encoding, parsing, persistence, context maintenance, and cancellation. Diagnostic origin identifies the failure source but does not choose its presentation. The same execution feedback is not repeated in a toast; when response termination metadata supplies a historical notice, it replaces the matching transient notice. Tool business failures remain in tool results.

Independent interface commands, such as copying, saving, or opening a file, use toast notifications for operation failures. Rejected input submissions and configuration or draft changes remain command feedback, distinct from failures during Agent execution; a rejected submission leaves the unsent input in the editor. Field validation stays with its field. Feedback placement follows the operation it belongs to, not whether its underlying cause is local software or a remote service.

The Agent command list owns search and navigation; its command features report operation outcomes through toasts rather than an inline feedback area. A launched Agent task reports subsequent progress and execution failures in the conversation.

Transient feedback at the same history position retains occurrence order. A maintenance operation owns its preparation, generation and persistence failures, so each failure appears once with its diagnostics. Agent feedback survives view remount within the resource lifetime. Reactor feedback lasts for the run. A settled run shows its recorded final error when the last response does not already explain it, even if no response block was saved.

Transient feedback does not enter history, model context, or usage totals. Original error details remain inspectable and copyable when available.

Structured questions appear in the tool’s execution body. Optional enlargement shares the same draft; closing it neither answers nor cancels. Required answers validate on submission, and optional skips remain explicit.

Question drafts are scoped by session, Agent, and waiting instance. Repeated submissions remain disabled while pending. Runtime answers or cancellation conclude the tool; view lifetime alone does not. Pending questions remain owned by the question service and their tool views, not a sidebar pending list. Consuming an attention notice by viewing the session does not answer or cancel a question.

## Tool views and Agent extensions

Input, execution, and result use one call shell. Resource-call rendering delegates to the selected implementation rather than nesting another shell. Input drafts support preview only.

Streaming disclosure begins when previewable content exists and follows the saved preference and manual interaction. Attention opens an execution body once immediately; it remains user-collapsible afterward. A tool that declares `requiresNotice` raises attention when its validated invocation starts, independently of running activity; the notice does not suspend the call or track whether a question remains unanswered. Result details appear only after termination.

Built-in views retain target and input identity across phases. Display truncation is separate from saved result truncation. Current limits and component arrangements belong to the renderer source.

Agent toolbar items, overlays, and modals use public built-in domain extensions. Contributions retain registration order. Active hide-composer requests combine with logical OR and hide the whole composer, including stop and toolbar controls.

Plugin services own the business waiting state. Component unmount releases its view request without automatically cancelling the tool. The host does not impose an occupancy timeout or force-unlock trusted plugin UI.
