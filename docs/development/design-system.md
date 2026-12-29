# Design system

Asterism presents many plugins' work inside one workbench. The design system keeps that work reading as one application. It records the direction, the foundations that carry it, and the decisions that are specific to Asterism; exact values live in the theme, stylesheet, and shared controls. Everything else follows established practice, and the document is a starting point for judgment rather than a checklist. When a case is unclear, compare the candidates in the real view, in both schemes, and keep the one that reads better as a whole.

## Design language

Asterism is a desktop work tool in the family of macOS and Windows productivity apps: a sidebar and content window over the native material, with content on calm, opaque surfaces. Region structure follows tonal elevation, as in Material Design's surface containers and Apple's grouped lists. Controls follow the conventions people already know from those platforms and from the shadcn and Radix components the shared controls are built on: what a field, a choice, or a button looks like, how it responds to hover, focus, and selection, and how a form reads from top to bottom. Asterism adds a recognizable surface language on top of these conventions instead of replacing them.

**Regions by tone, controls by their own anatomy.** Shells, sheets, and groups separate by tone and depth, so a page reads as a few calm planes. Controls keep the conventional shape that makes them recognizable as something to operate: standalone fields and selects have their edge at rest, a primary button is solid, and a selected value shows a checked mark. Lines beyond these serve a purpose the reader can name, such as structure between rows or a state such as focus, waiting, or failure, and they stay put while that purpose holds. One edge per purpose: content inside a surface whose edge already marks it, such as choices in a question waiting for an answer, separates by fill and spacing instead of adding its own lines.

**Compose for the space.** Panels are wide relative to their content. Controls in a form fill the field width, related options sit side by side when their labels are short, and explanations stack when options carry them. A form should look intentional at the panel's minimum and maximum width.

**Attention follows need.** Most of the workbench stays quiet so that the few things waiting for the user, such as a question, an authorization, or a failure, stand out by contrast rather than volume.

**Motion explains cause and continuity.** Movement shows where something came from, where it went, or that a value changed. Motion that expresses none of these is omitted.

**Restraint over effects.** A treatment that does not stand on its own is not compensated with more effects, gradients, or animation.

## Foundations

### Color

Semantic tokens from the theme carry all color. The chosen accent expresses primary actions, active work, and persistent selection; the gray palette expresses ordinary labels and surfaces. Graphite derives emphasis from the gray palette instead of a separate chromatic accent.

| Token family | Meaning |
| --- | --- |
| `primary` and its foreground | Solid primary actions |
| `primary-text` | Accent text and icons on ordinary surfaces |
| `secondary` | Neutral secondary fills, such as chips and supported-capability marks |
| `selected` | Persistent navigation or list selection |
| `accent` | Temporary hover and keyboard highlight |
| `muted` | Recessed tracks, placeholders, and supporting text |
| `card-shell`, `card` | The shell tone and the sheet tone |
| `external-message`, `event-message` | Incoming Agent messages and resource event messages |
| `success`, `warning`, `destructive` | Fixed semantic status colors |
| `background` | Control backgrounds |
| `canvas` | Workbench backing surfaces |
| `folder-*`, `chart-*` | Decorative folder identity and chart categories, independent of status and accent |

**The surface owns the color pair.** In application-owned UI, set the background and its corresponding foreground on the control or region that owns the state. The label inherits the foreground and its main icon uses `currentColor` for SVG strokes or fills. A nested surface such as a solid badge establishes its own pair. When a neutral surface or tint already has the right foreground through inheritance, keep it.

Keep third-party controls' native icon tones, even where they differ slightly from the label. Do not patch registry components or override their internal selectors to enforce color uniformity.

Give an element its own tone only when it conveys something distinct. Descriptions, timestamps, counts and disclosure chevrons can recede. Status marks, brand artwork, folder identities and chart series retain their own colors. Avoid blanket color rules on descendant SVGs: they override these distinctions as well as the control's foreground. Contrast holds in both schemes. Color never encodes meaning alone: status pairs with an icon or label, and a folder color appears with its name, visibly or through a tooltip and accessible name.

The theme writes these tokens to the document root as CSS custom properties. Plugins style their own controls with a documented subset, together with the radius and the short motion timing; the SDK's visual-language guide lists it, and renaming one of its members breaks plugin styles.

### Layers

| Layer | Tone and depth | Holds |
| --- | --- | --- |
| Window material | Native vibrancy, Acrylic, or a solid fallback | Page backgrounds, gaps between surfaces |
| Shell | `card-shell` with a border against the material | Titles, navigation, toolbars, the composer and entry trays |
| Sheet | `card`, raised by the sheet shadow | Reading and editing content inside a shell |
| Group | Shell tone recessed on a sheet | Grouped rows, fields, empty states, process blocks |
| Tint | A tint of the current text color | Frames and chips inside rendered content, whose surrounding tone varies |
| Floating | Popover tone with the floating or lift shadow | Menus, popovers, tooltips, hover cards, dialogs, toasts, trays that float over content |

Islands, docks, and object cards are shells, and the shared panel and object surface supply their sheet, so plugin islands opened through the shared panel inherit the layering. Cards placed directly on the window material keep the shell border and hold a sheet inside; the same panel embedded inside another sheet reads as a group instead. Floating surfaces keep their outer edge and shadow because they cover arbitrary content.

The stylesheet expresses these layers as `surface` (a bordered shell or card), `surface-floating`, `surface-inset` (a sheet), `surface-group`, `surface-block` (a process block), and `surface-tint`, together with tokens for the sheet shadow, the lift shadow, and the nested inset radius.

Both schemes express the same material. Light tones show depth through shadow. Dark tones absorb shadow, so the dark sheet shadow adds a faint, uniform light line around each sheet, and dark shadows deepen. The line marks the boundary between layers and implies no light direction.

### Shape

One radius setting drives the size of surface and control corners. The themed radius utilities pair that size with a continuous superellipse curve. In CSS Modules, pair the radius token with `corner-shape: var(--corner-shape)` and inherit both properties on matching overlays. Browsers without `corner-shape` retain circular arcs. Keep circles and pills round, and match the circular arcs of SVG state lines on the process blocks they outline.

A sheet nests concentrically inside its shell: its radius is the shell radius minus the 4px inset and the shell border, which the inset radius token expresses. Content floating inside a shell farther from the edge than its own radius, such as the composer tray, matches the container radius instead of shrinking toward a square corner. Feature code does not compute its own nested radii or define its own shadows.

### Typography, icons, and density

Text uses the shared display, page, section, body, caption, label, and code roles. Interface, terminal, and code fonts are independent settings. Editors, source previews, and diffs share the same default font size and line height, so the same source reads at the same scale across standalone islands; inline code stays in proportion to its surrounding text. Terminal size is independent of interface density. The host publishes typography as root tokens that plugin content inherits; renderers that need explicit font options read the resolved tokens and follow later changes. Interactive terminals and terminal images use the same font settings, and a font change recalculates terminal geometry without restarting the shell.

Density scales the root size, so spacing and type scale together without component changes. Resizing a card or island changes its content area, never its typography or control size.

**Badges and counts.** Use `Badge` for a short label and `Button` for a tag that performs an action, with a pressed state when it toggles a filter. Plain counts beside a label need only tabular figures. For a separate count on a toolbar control, use the host's `CountBadge` or compose the SDK's `Badge` in a plugin. Center the digits independently of the surrounding line height. Use equal minimum width and height for one digit and let longer counts widen into a pill. Scale type, padding and minimum size together with density; a fixed pixel font inside a shrinking container can crowd or clip the text.

Interface icons come from Lucide. Model, web, and messaging provider lists and pickers use selected, bundled brand marks alongside the visible provider name. A missing or unknown icon key uses the name's initial in the same slot. Read-only abbreviated counts use the common formatter; editable and raw values stay complete.

File size labels use the shared file size formatter. It scales byte counts by powers of 1024, so labels use the same IEC units as file limits. Only the number is localized; a localized count abbreviation such as `万` is not a byte unit.

### Native windows

macOS uses native controls and under-window vibrancy. Supported Windows versions use Acrylic with a controls overlay and a solid fallback. Linux defaults to a controls overlay on a solid background and offers a native titlebar mode. Theme, reduced transparency, and high contrast originate in the main process. The root stays transparent to the native material; CSS backdrop blur does not stand in for it.

### Desktop Dynamic Island

The Dynamic Island is a single dark, rounded desktop surface, not a workbench object island or a miniature native window. The compact line and stowed strip are pills. The expanded surface uses the theme’s continuous corner curve. Each view has a fixed radius independent of the appearance setting. As the island expands or collapses, the corner curve changes smoothly with the size. The shell, rim and alert pulse share that outline. Controls inside the island follow the usual theme rules.

Use the same controls, layout and motion on every supported platform. Only availability and placement depend on the operating system. In Compact View keep the resource identifiable beside one line of changing content. The whole line is a disclosure target; reserve interactive plugin controls for Expanded View.

Drag the compact disclosure horizontally to move the island or upward to stow it. Keep navigation buttons separate from the drag target. The stowed strip carries the selected resource's status in the signal colors, with a short idle line, moving work indicator, thicker attention pulse, solid completion line or split error line. Keep the silhouettes distinct with reduced motion. Clicking the strip restores Compact View without expanding the resource.

**Light belongs to the surface.** Give the near-black shell and its raised sheets one lighting environment: soft warm light from the upper left, a cool reflection near the opposite edge and a thin, uneven rim highlight. Keep the light still at rest. Reserve chromatic pulses for status. Text stays legible without glow. The shell and sheets can use gradients to simulate light; buttons, options and inputs never use gradient fills. Keep controls transparent, neutrally frosted or solid. Indicate selection with a checked mark and a change in translucency, not a second colored material. Use a solid light primary action, subdued secondary actions and a distinct keyboard focus outline.

Motion distinguishes a growing line (follow its end), a new activity (vertical replacement), a settled summary (right-to-left reveal) and a different resource (horizontal movement). The signal carries the phase: orbiting particles for thinking, a moving track around a tool, a waveform for writing, a pulse for attention, a drawn check for success and an interruption mark for errors. Keep the status accessible without announcing every text delta. Show short labels when the glyph cannot explain the action or outcome. At rest most motion subsides; reduced motion retains distinct static silhouettes. The shell opens and closes around its top center. Animate the rounded clip of a fixed transparent stage; lay out content at its target width so text never stretches with the shell. Focus loss is not dismissal.

Hover spreads the rim and controls without changing text layout or restarting a scrolling line. Show the front request's first question, a completed reply's tail or the current status immediately. Reveal a matching notification summary from right to left when available. Keep the signal and expanded content independent of the summary. Pan only the overflowing distance, pausing at both ends. Reduced motion keeps the line still.

Tool captions describe operations, never transport names. Keep the most recent tool visible between requests. Each displayed invocation gets a half-second beat; coalesce bursts to the latest activity rather than replaying a backlog. A repeated tool pulses its icon without flipping the same caption. An interaction or terminal state interrupts the beat immediately.

Expanded content grows to at most 30rem within the available display height. In the expanded Agent view, the original input and the latest reply share one vertical reading area. Only the input has a bubble. A long input folds in place and scrolls with the reply. Markdown uses the available line width; tables and code can scroll horizontally. Keep the status and action area outside the conversation scroller.

**One interaction at a time.** The Agent replaces the quick composer with a stack of pending tool requests, not a stack of individual questions. Only the front sheet hosts controls. Show at most two dimmer edges behind it and count all remaining requests. New arrivals join the back without interrupting input. When the front request settles, the sheet becomes inert and accelerates down through the clipped lower edge while its successor rises to full size and brightness. A request resolved in the background leaves without displacing the front. With reduced motion, change sheets immediately. Restore the quick reply draft after the last request.

An island question keeps the full prompt, context, choices, recommendation and details. Show one question at a time with progress within its group. Keep the custom choice as a transparent underlined editor and offer a separate, collapsible group note beside cancellation. Keep the actions reachable while the question scrolls. Submit explicitly on the last question without a review page. This layout is independent of the workbench question sheet.

## Edges and state lines

Shells, floating surfaces, and controls keep their own edges, as described above. The lines below carry Asterism-specific meaning, so each one appears only for its state. The table records current uses rather than a closed list.

| Line | Meaning |
| --- | --- |
| Faint light line in the dark scheme | The boundary of a sheet, where a shadow does not read |
| Ring or border in the ring tone | Keyboard focus, the focused island, dock, or tray, or an executing tool call that requested the user's attention |
| Moving dashed outline in the ring tone | Only for a tool call whose input is being filled or is ready to run |
| Still dashed outline in the neutral border tone | A block excluded from model continuation without a generation failure; the outline does not change the fill |
| Still red dashed outline | A block excluded from model continuation because its own generation failed |
| Dashed target with an accent tint | Where a drop will land |
| Hairline between rows | Rows inside one group, list, or table |

Navigation selection uses the `selected` fill. A selected form value uses its control's checked state instead: the radio dot or check, with a faint primary tint on its choice card or choice row and a primary edge on a choice card.

Block state lines follow the rounded outline. Reduced motion keeps the tool call's moving dash still. A one-time warning ripple marks a newly raised notice and then disappears; the ring-tone line stays on the call until it stops executing.

A saved tool call with complete input but no recorded outcome takes a light warning fill. Its preview shows intent, not confirmation that the tool ran. Live calls and unfinished input drafts do not take this fill.

A rejected or failed tool call carries an error, so it takes a light red fill rather than a red outline. Every recorded outcome other than success is named by trailing header text in its status color, without a badge: red for failed, rejected, and unknown outcomes; the warning color for partial completion; muted text for cancellation. An explicit `unknown` outcome keeps the default fill because it reports uncertainty rather than an execution error. Expanded diagnostics show the code and the operation's own explanation without a second colored panel.

## Motion

Motion uses the shared Motion library for presence, layout, and shared elements, with timing and curves taken from the public motion tokens. Reduced motion is respected in both Motion and CSS. Feature views choose what moves, not their own durations or easing.

| Motion | Meaning |
| --- | --- |
| Travelling selection indicator | Selection moved; the same mark slides to the new item |
| Control state change | A control's own state changed: a radio dot scales in, a check draws its stroke, a switch thumb slides |
| Directional page change | Order and depth: siblings move along their navigation order; a deeper page enters from the side and returns the way it came |
| Asymmetric presence | Arriving content takes the shared fade; leaving content clears on the shorter exit timing, so the arrival reads as the subject |
| Height folding | Items join or leave a list, a section opens and closes, or a form choice adds or removes fields |
| Value transition | A value changed; unchanged values stay still |
| Activity trace | Work is in progress: an orbit around a stop control, a light along a tray edge, a moving dash on a forming block |
| View loading | Navigation or the new view's frame acknowledges the change. A placeholder explains a longer wait for the content. |
| Control busy and completion | An asynchronous control stays still for fast operations, holds a spinner for a minimum duration once shown, and cross-fades to a brief drawn check on in-place saves |

A view switch moves the content, not the surrounding navigation. Use `PageTransition` for peer pages in a positioned container. Ordered horizontal views follow their selector; a short lift suits a report without a spatial relationship. The incoming view is available immediately, and the outgoing one leaves layout and interaction together. Key the exchange by view identity, not filters, data, or locale. The first view relies on its enclosing surface's entrance.

Inside a panel, the travelling tab indicator already shows direction. Standard tab content fades in without moving the scroll origin or animating between document heights. Keep a stable panel per tab value and reset nested content at its own boundary. A virtual list can change branches as a unit without animating individual rows. Force-mounted panels own their visibility and motion.

Command and searchable-choice surfaces share one motion definition across application and Agent palettes, command popovers, and reference suggestions: a short fade with restrained scale and translation, entering from the trigger-facing edge. One container owns sizing in these surfaces, and nested pages preserve the focus and state ownership of their control instead of remounting it.

Hover cards and tooltips take the same motion. They open a few pixels from their trigger, so their travel stays inside that gap and the surface never passes under the pointer that opened it.

Motion does not fight measurement. Virtual lists own item positioning and scroll compensation; disclosure animates content without a second layout system. Streaming Markdown uses the renderer's own pacing. History remounts render statically, and transitions do not replay merely because an item scrolled into view. Home and the workbench keep the same backing container while content loads, and the first Home display plays no entrance.

## Patterns

### Pages and islands

A page made of several cards, such as Home and usage statistics, places its cards directly on the window material. Controls that choose the source of a page's content, such as the workbench's object actions or usage statistics' view, range, and filters, sit in the window titlebar's action area.

An object card or object island has one title bar and no second header inside its content. The bar reads as one line: the kind icon, the title, then an optional status and a muted summary, followed by the resource's actions and the host's controls. The icon alone names the kind, through its tooltip and accessible name, since a default title often repeats the kind name. On a page inside the object, a back control replaces the icon and the object title becomes a muted prefix before the page title. The status names a state the reader should notice, such as a missing connection, live work, or a failure; ordinary states, such as an idle Agent, show none. The summary is a passive fact such as a count, the current scope, or a working directory. When width runs out, a page prefix yields first, then the summary, then the status label, whose icon stays with the label as its tooltip and accessible text; the title truncates last. The header contribution stays mounted while the card is collapsed, so status and summary remain visible. A view choice such as a filter belongs in the actions as a menu, with the current choice in the summary. Resource operations are icon buttons in the actions, destructive ones in the destructive tone with a confirmation anchored to the button; the bar's only overflow menu is the host's object menu.

Panel islands, such as editors and details, are non-modal and have no bottom action bar. Their title bar shares the single-line height and rhythm of object headers. A panel whose content belongs to another object, such as a file in a directory, names that object before the title in muted text, separated by a short divider; optional passive metadata, such as a version, count, or diff scope, sits inline after the title in muted text. Both yield width before the title, and truncated text reveals its full value in a tooltip while a source's hover card carries the kind and current state. A fixed panel toolbar sits directly on the shell aligned with the title text, without adding duplicate outer padding of its own. Operations on the island's whole subject sit in its title bar between the title and the island menu and close controls: the primary action, such as Save, as a small button, and whole-subject actions, such as delete or restore defaults, as icon buttons, destructive ones in the destructive tone and confirmed separately. Operations on part of the content sit in that section's header. Plugin islands follow the same placement.

### Dialogs

Use a modal for a bounded decision, short form, or focused preview that interrupts the current task. Keep ongoing work in a non-modal island, quick contextual choices and local confirmations next to their trigger, and window lifecycle prompts and system file pickers native. A command surface scoped to an Agent leaves other objects available.

Use `Dialog` for forms and viewers. Give it an accessible title, and associate a description only when it adds information. Focus the first useful field or control. Escape, the close button, Cancel, and outside dismissal have the same effect when available. Return focus to the opener or a logical successor when the opener disappears. Use `AlertDialog` for a decision that needs explicit confirmation: identify the target and consequence, focus the safe choice, ignore outside clicks, and name the action rather than asking for an ambiguous OK.

Use the default width for ordinary forms and decisions. The `size` prop on `FormDialog` and `DialogContent` selects `compact` for a short field, `form` for a larger set of fields, `wide` for reading details, or `preview` for media. Multi-pane work can size to its layout. Keep a viewport gutter and let the dialog scroll as a whole by default. If a long body needs independent scrolling, keep the header and actions reachable and make the scroll region keyboard accessible.

`FormDialog` and `ConfirmDialog` own the standard action lifecycle. Keep the component mounted and pass `open`, or place the conditional owner of a draft or target inside a stable `DialogSlot`. The slot retains the last element while Radix closes its content. The panel fades with a small scale change while the scrim fades in step; both leave faster than they enter. Reduced motion releases both immediately. Business code clears its target on close without scheduling visual cleanup. An owner that must disappear on success, such as a deleted row, cannot host its own exit; place the slot in a surviving view when the exit must remain visible.

For a submission the dialog owns, keep it open until success, block repeated submission, show busy on the action, and retain input and actionable failures inside the dialog. While an operation cannot be interrupted, disable Cancel, hide the close button, and ignore dismissal. Keep cancellation available when it actually aborts work, such as resource creation preparation. A confirmation that only hands off to an operation tracked elsewhere can close on acceptance; progress and failures then belong to that surface.

### Navigation and selection

Persistent navigation uses the shared selection indicator: one fill per navigation set that travels between items. The sidebar's main views and sessions share one set; settings categories and the usage view switch each have their own. The indicator paints `selected` while the item supplies `selected-foreground`. Hover and keyboard highlight use the `accent` pair on other rows. A selected row keeps both selection colors under the pointer and keyboard focus; the focus outline remains visible. A separate action within the row has its own interaction states.

A choice among a few short options, whether a view or mode in a toolbar or a form value, uses the segmented toggle group: a recessed track with one raised indicator that travels to the chosen option. In a form the track fills the field width and its items share it equally. Multiple-choice toggle groups keep independent toggles. Switches express immediate booleans, checkboxes express form or multi-selection, tabs change content, and searchable choices use the shared command and popover combination. A two-state menu item is the shared toggle item: one checkbox item whose trailing indicator shows the state and whose label names the state rather than an action. Tabs mark the active trigger with one travelling indicator, a raised fill in the default variant and an underline in the line variant.

### Lists

An openable list row is one visual surface. Its primary button fills the row and holds the title, media, descriptions, and passive status. Menus, switches, status popovers, and drag handles are sibling controls with their own hit areas and focus. Hidden actions appear on row hover or visible keyboard focus and stay while their menu is open or their action is busy; retained pointer focus alone does not keep them visible.

An island whose whole content is a list uses the shared panel list body flush in a fill-layout panel: rows keep a small inset so fills stay inside the sheet, hairlines separate rows, and the title bar carries the count. Empty, loading, failed, and no-match states replace the list with an empty state. Rows that open details end in a chevron and keep the selected tone while their island is open; rows whose operations finish in place carry those operations as row actions.

History list rows locate timeline positions rather than duplicating full content views. The host owns the row layout and renders every record through fixed slots: an event-level leading icon, a short event or action title in the primary tone that holds its width, an optional single-line muted landmark detail that yields space first, optional trailing status and execution-cursor marks, and the record source on the second line. Separate slots replace inline punctuation between event type and detail; tooltips carry the plain-text summary and timestamp without introducing a second hover preview surface, and copyable records expose their untruncated plain text through the row action menu. The host folds whitespace and caps character length on read before applying single-line display truncation.

### Empty states

Absent content, whether a list with no items, a view still loading, a read that failed, a search with no match, or content that cannot be shown, uses the shared empty state wherever it appears: one muted icon above one short line of muted body text, centered where the content would be. The line says what will appear here or how it gets here, such as "Add a connection to start using models.", rather than announcing absence in a heading such as "No connections". A file or record that cannot be shown may add a second fact, such as its size and the reason.

An empty state carries an action only when it is the way forward and is not already in view: a retry after a failure, or a destination elsewhere, such as opening settings from a card. An add action that the section header, title bar, or card actions already show is not repeated inside the empty state.

Placement follows the container. In a settings section the empty state takes the list's place on the group tone; in a list panel, card, or dialog it fills the content area with the container's padding. Titled page-level states, such as a workbench read failure or usage statistics without data, are page states rather than empty states.

### Settings and forms

Settings rows and fields sit in groups on the page sheet, with hairlines between rows and the control at the row's end. Related fields and operations share a section, and values that override a baseline expose a reset. Every size-adjustment handle restores the default geometry on double-click and has a keyboard-accessible reset elsewhere.

Choose the provider before opening the connection form. If the connection supports multiple authentication methods, choose between them in the form and show the fields for the selected method. Fields that a choice adds or removes fold in and out with their spacing, so the rest of the form moves instead of jumping.

A form value chosen from a few fixed options stays visible instead of hiding in a select. An extensible list, such as OAuth sources, uses a select even when only a few options are available. Choose the presentation based on the nature of the list, not just its current length:

| Options | Control |
| --- | --- |
| Up to four fixed options with short labels and no explanations | The segmented toggle group across the field width |
| Up to four fixed options that carry an explanation | Choice cards: separate bordered cards with a gap between them, each holding its radio or checkbox and the explanation |
| Extensible lists, or more than four options | A select, with the chosen option's explanation as the field hint |

Choice cards are the shadcn Field composition: a field label around a horizontal field that holds the radio or checkbox and its content. The whole card is the control's hit area, and a checked card keeps its edge and tint while the pointer moves elsewhere. Inside a surface that already carries an edge, the same composition renders as choice rows: no edge, the row fill on hover, and the primary tint when checked.

Text written in place inside a row or sentence, such as a custom answer among choices, uses the embedded input: no box at rest, an underline in the ring tone while it holds focus, and a destructive underline while invalid. Standalone fields keep their box.

### Process blocks and tool views

Tone groups thinking, tool calls, and summaries without a default border. The moving dashed outline is a tool-call cue, not a general process-block style. While thinking streams, the spinner indicates activity; reply text simply streams without a separate in-progress cue. The static outlines in [Edges and state lines](#edges-and-state-lines) mark blocks recorded as `phantom`: red where generation failed and gray on other excluded blocks, including completed thinking left without a usable continuation. A tool execution error changes the fill and result text, not the outline or whether the model receives that result. Focus and disclosure describe interaction; they do not change any block's execution appearance.

A tool whose contract requests the user's attention (`requiresNotice`) carries the ring-tone line on its whole block while it executes, as the composer tray does while focused, so it reads as the one block in the conversation that needs the user. The line belongs to the call rather than its content, so any such tool gets it without drawing its own. An unanswered question's form sits on a raised sheet inside that block without an edge of its own: its choices are choice rows, the custom answer is an embedded input, and spacing rather than a divider separates the actions. Once the call settles, the line goes and the result returns to the ordinary block tone.

Conversation notices describe individual events, independently of the turn's final outcome. A WebSocket failure that switches subsequent requests to HTTP and a failed pruning review that gives way to a compaction attempt are warnings. A retry alone does not lower the severity of a request error. Warnings and errors use the same inline text and optional details link, with distinct status colors and screen reader labels. Informational notices use a muted marker. Adjacent notices share tight spacing across levels, keeping each message and its details together.

A folded process row counts each item once. Errors include error notices, failed maintenance without a fallback, and failed, rejected, or unknown tool calls. Warnings include saved calls with complete input but no recorded outcome. Partial tool results have their own count in the warning color. Completed compactions count as compactions; completed pruning, cancelled maintenance, and other informational notices count as notices. Tool icons list every call regardless of outcome. Allow the summary to wrap so counts remain readable on narrow cards.

A tool header is one line: the operation name, then optional subject, summary, and trailing metadata. The subject is a low-emphasis badge naming the operation's focus, the summary is muted text that yields space first, and metadata stays visible. Resource creation and creation-entry inspection use the resource type as the subject, with an instance title in the summary when one exists; operations on an existing resource use its recorded name and kind icon, with paths, queries, or other details in the summary. Separate slots replace punctuation that would only join an object and its details. Unbounded inputs such as questions and commands appear as a single-line excerpt, with the full text in the body. Input, execution, and result reuse one block, so the reader's place survives each phase; content still being composed shows a bounded tail preview, and stable inputs and controls stay outside any live-output region.

Script, command, and resource wait headers with an optional timeout show elapsed time in whole seconds during execution. Live durations use the runtime clock, not the viewing device’s wall clock. An explicit timeout follows a slash in a quieter tone. It belongs to that call, not to its children. Settled calls show actual duration to one decimal place and keep the limit only if the operation reported a timeout. A timeout ends a wait without implying that the resource stopped, so its observed state stays visible.

A settled result is a snapshot of what the operation observed or produced when it finished. Its view stays still in history: it has no controls and does not refresh from current resource state, and values that depend on elapsed time derive from the recorded finish time rather than the current clock. A result view therefore presents its data as a compact reading, not as a smaller copy of the resource's card. An operation that completes without intermediate output has no execution body; its input and execution phases use the header alone.

Shared controls give code, diffs, Markdown, math, diagrams, and reference chips a consistent presentation. The containing view owns the height budget; a tool body that exceeds it scrolls inside that height. The default tool scroll region supplies a budget when the view does not need its own. A text, diff, or file control may show non-contiguous excerpts of one text: each excerpt keeps its absolute line numbers and a trimmed separator marks the gap, so distant parts of a single result stay reachable in one region rather than becoming separate regions or disappearing behind a count. Outcome feedback sits above the body, outside its scrolling content. It names the outcome and its code when present, with the operation's own explanation unedited and bounded. The body shows valid data regardless of outcome, or the submitted intent when the operation has no result to show.

Markdown prose uses the workbench text roles. Comark UI owns block interactions; the workbench owns the surrounding surfaces and spacing. Comark styles sit in their own cascade layer above the base reset and prose defaults, so a block keeps its own anatomy wherever it appears.

Rendered blocks take a shell by role, so nested blocks stay distinguishable instead of repeating one frame:

| Role | Shell | Blocks |
|---|---|---|
| Artifact | A tint with a quarter-rem inset; a header row carries the label, actions or column names above a raised sheet | Code, diagrams, tables, charts, file viewers, metrics, code groups |
| Headerless artifact | The tint alone | File trees |
| Selector | A segmented track with a raised indicator over panels that stay in the reading flow | Tabs |
| Container | An outline around flow content | Disclosures, accordions, cards |
| Flow | Hairlines between entries, no surface | Steps, fields, properties |
| Status | A status tone | Callouts |

Artifact header rows share one height and caption size, and frame text starts at one inset, so labels, code, table cells and chart titles share a left edge. A table's body draws its sheet behind the cells, and its rows separate with hairlines. A code group's tab list is its header, so its code takes no second frame; a file viewer's source likewise sits inside the viewer's sheet. Markdown code uses the same monospaced font, size and Pierre light and dark palettes as file views. Inline code takes a slightly stronger tint.

Callouts pair a tinted background and border with an icon and title: blue for notes, green for tips, violet for important information, amber for warnings and red for cautions. The body uses the normal foreground for contrast. Inline badges and keys stay in the text line.

Rich rendering enhances the source. When an artifact cannot render, keep its original content readable and copyable in the body. Place a short, localized warning beside the header label. Hovering or focusing the warning reveals the original diagnostic in a tooltip. Parser output never replaces the content or appears in a shared image. A failure belongs to the affected block, not the entire message.

Mermaid fences show source while input is still arriving. An unfinished block is not a rendering failure. Pele draws diagrams locally, with in-place zoom and controls for copying the image or source. If drawing fails, the standard code view presents the source. Both streaming and fallback source use the same Pierre highlighting as ordinary code blocks. Unknown languages remain legible as plain code. Share documents use their own light palette, wrap code and omit code and diagram controls.

Inline widgets use the message column's width and follow their content's height, so tall scenes scroll with the conversation. A widget can define its own scrollable viewport when the interaction calls for one. The widget sits flush with the message and reports failure in its footer beside the expand action.

Links in rendered prose share one face: the label keeps the body color and wraps like text, a leading icon names the destination, and a faint underline turns solid on hover. Web links show the site icon, with a globe while it is unavailable, and an accent underline; references show their kind's icon and tone. The icon and hover card or URL hint distinguish opening in the workbench from opening in the browser. Document presentation, such as a shared image, shows remote images and site icons only as embedded data supplied by its container, so capturing it never depends on the renderer reaching the network.

### Messages

User, Agent, and resource event messages share body rendering, and source presentation has one definition wherever a message appears. Placement, labels, and icons distinguish sources alongside the message tones.

Turn report popovers place the report title on the left and its count on the right. Compact rows pair a leading icon and item name with muted detail, then reserve trailing space for facts such as a trigger time, partial result, or line counts. Sent and scheduled message details use a single-line excerpt: fold whitespace, shorten by character count, then shorten to fit the available width. Secondary text yields before the trailing facts.

### Filter strips on window material

When search and related filters sit directly on the window material, use `FilterStrip` even for search alone. The backdrop can vary behind adjacent controls, especially on Windows Acrylic. A single tinted track gives the whole set a common background on vibrancy, Acrylic and solid windows alike. Standalone form fields on a sheet or in a dialog keep their normal edges.

The strip places an inline search field and any `FilterSelectTrigger` controls at the same height, separated by short dividers rather than individual borders or shadows. Keep the active control identifiable in both color schemes: the search icon changes tone on focus and each select retains its own hover and keyboard focus feedback. Segmented filters keep their own track alongside the strip. Actions such as Refresh and Add stay outside it.

### Inputs

The Agent composer and the Home entry are trays: a shell lifted over the content, holding a raised editor sheet, with configuration on the tray's lower edge. The tray border takes the ring tone while the editor is focused. Send and stop share one round slot so the action row keeps its width across execution states.

In the Agent composer, attachment controls stay at the start of the row. Contextual actions appear next to the fixed primary action. Edit accepts a prediction; Save draft acts on actual text or attachments. Continue addresses unfinished work independently of a draft. On narrow cards the key hints give way before the action labels.

Writing motion distinguishes direct input from restored content. Each insertion rises a few pixels and fades to full color once, without moving the line or the caret vertically. Further typing does not restart an earlier insertion's motion. A nearby insertion can move the visible caret along the line; pointer positioning and line changes take effect immediately. The editor owns the selection throughout. Input method composition and reduced motion use the native caret. Preedit stays under the input method's control. A newly committed replacement enters like typed text, but confirming the visible preedit unchanged does not replay the animation. Paste, undo and draft restoration do not replay typing.

Sections inside the composer tray sit between its edge and the editor sheet: plugin composer panels first, then the Agent's drafts nearest the editor. Each section is one header row with an icon, the title, a count, and a passive summary, followed by its actions and the fold chevron; the whole row except the actions toggles it. An open section's body folds its height and scrolls within a bounded height of its own, so the header never scrolls away. Bodies take caption-sized text, resting rows have no fill, and hover takes the accent tone. Sections separate by spacing, without lines or surfaces of their own, since the tray already carries the edge.

In the conversation, the execution phase and elapsed time appear together at the end of the timeline. The working row and a single line of turn measurements occupy the same height so the reply stays in place when one replaces the other. Measurements can wrap in narrow cards.

As the execution row scrolls out of view, its visibility transfers the activity signal to a single light. By default it travels around **Latest output**. The button keeps its arrow, label and navigation action whether the Agent is working or idle. The composer light uses the tray's top edge instead and retains its position when an overlay hides the tray. In Conversation settings, each choice card previews the actual light on the same passive scene. Visible previews run together; reduced motion keeps the lights still.

### Interface copy

Interface copy serves user understanding and action, not code comments or schema documentation. State only what visuals cannot: encode state with bars, rings, icons, tones, and labeled values rather than explanatory sentences, and mark exceptional states with a short label. Field hints explain what a value represents, where it comes from, and what it affects; omit character rules, validation regexes, and UI conveniences such as prefilling from another field unless a constraint is non-obvious from the domain concept, letting inline validation report invalid input. Omit text that restates inherent domain semantics, describes implementation, or reassures the user; explanations for developers belong in code comments.

### Feedback and status

Status uses the shared status components with text and icons. Use animated progress for ongoing work in live views. A point-in-time result uses a static indicator even when the observed state is running. Feedback stays with the operation it belongs to: field errors with fields, command progress at its entry, and Agent execution errors and warnings inline in the owning conversation, without live announcements. Independent interface command failures use toasts. One failure is never shown both inline and as a toast, and a background reread never becomes a global saving indicator.

Standalone conversation errors align with the left edge of the conversation text. Each message uses red body text without a panel, icon, or badge. Preserve line breaks and wrap long strings. When diagnostics are available, an underlined **View details** action follows the message inline in the same color. Keep HTTP metadata in the details dialog.

**View loading.** When navigation or the new view's frame already signals the change, wait 500 ms before showing a loading placeholder. A brief placeholder would add an unnecessary visual step between the old and new content. Show content or an error as soon as it is available, with no minimum placeholder duration. The workbench and the Agent conversation measure this delay independently, starting when each begins preparing its first view.

**Control feedback.** Asynchronous controls acknowledge an operation at its entry. By default, their busy indicators appear after 150 ms and stay visible for at least 300 ms once shown to avoid flicker. Operations end only when their effect is visible to the initiating view (such as a refreshed configuration snapshot) rather than merely when the backend write returns. Immediate setting controls—switches, selects, and segmented toggles—apply the chosen value optimistically without disabling while pending, serialize rapid changes with latest-wins semantics, and roll back automatically on failure without success badges.

### Buttons

| Variant | Role |
| --- | --- |
| Default | Primary action within its region |
| Outline | Supporting actions and recovery |
| Ghost | Navigation, row actions, compact controls |
| Secondary | Neutral secondary action |
| Selected | Current navigation or opened item where no travelling indicator applies |
| Destructive | Irreversible confirmation |
| Link | An action embedded in text |

Icon-only actions use the shared icon button, which supplies the accessible label, tooltip, and shape. Menu and popover triggers compose inside it rather than recreating its styling. Adjacent icon buttons in a title bar share one size. Destructive entry points and their confirmation remain distinct steps.

Disabled controls still show their tooltips, so a dimmed action can say what it does or why it is unavailable. Hover styling skips disabled elements instead of blocking pointer events.

Asynchronous buttons use the shared stateful button and stateful icon button. Resting content stays in flow inside a single grid cell so button width never shifts while busy or confirming. Busy is distinct from disabled: a busy button keeps its tone and keyboard focus, sets `aria-busy`, and blocks repeated activation. Brief drawn-check success feedback is opt-in and reserved for in-place Save or Apply actions whose surface stays open (interrupted immediately if the form becomes dirty again); dialogs that close on completion, actions whose state change is immediately visible, and switches carry no success check. Reduced motion swaps phases without scale or stroke animation.

### Tooltips and hover surfaces

A tooltip names or briefly explains the element under the pointer or keyboard focus: an icon action's label, a truncated value's full text, a mark's meaning, or the reason an action is unavailable. It is a floating surface like a popover, in the same tone with the same edge and shadow, and it has no arrow. It never holds the only copy of information the user needs to act, and nothing inside it is interactive.

A tooltip that repeats a truncated value's full text appears only while the value is actually cut off at its current width, so a title that fits shows no hint; the shared hint checks this each time it would open. A tooltip that adds information beyond the visible text, such as a path or a creation time, appears whenever its element is hovered or focused.

One rhythm applies everywhere. Hover opens a tooltip after a deliberate pause, and each trigger waits again, so moving the pointer across a toolbar does not set off a run of hints. Keyboard focus opens the hint at once. Focus that returns to a trigger after a pointer interaction, such as closing its menu, does not reopen it. Placement, offset, and a bounded width come from the shared control, so call sites choose only the side and the content.

Because a tooltip shares the popover tone, its content uses the same tokens as content on a sheet: the foreground for primary lines, muted text for secondary lines, and status tones for warnings. Opacity does not stand in for muted text.

A richer preview that the user reads while hovering, such as a reference card or a metric breakdown, uses a hover card. Content the user opens on purpose, scrolls, or acts on, such as a template's object list, uses a popover behind a button. Information shown only on hover stays reachable from the keyboard: either the trigger is focusable, or the same text is part of a focusable element's accessible name.

## Release artwork and reading

An update is an invitation, not an interruption. The titlebar signals progress without opening a surface. The popover gives a reason to read: selected entries for a preview, a dedicated cover and theme for stable. Keep a preview text-first, with no placeholder hero. Stable artwork is editorial content, free to use its own palette and light inside the image. Reuse one 9:4 composition at both scales. Keep surrounding controls, type, status and focus in the workbench theme.

The dialog continues the same story with the full change list. Download progress and the install action stay reachable while the article scrolls. Only this deliberate reading surface starts installation. Neither a download completing nor an edition arriving opens a dialog.

## Branding

The Asterism identity is a triangular constellation of three rounded six-point stars. Application icons pair citron and deep green surfaces; interface marks use the same silhouette in the foreground color. The brand palette is independent of the configurable interface accent, and the mark stays recognizable without material effects. One geometry definition produces interface marks and exported artwork; the icon generator owns platform layouts and produces the committed assets.

## Ownership and extension

The theme owns color values, palettes, radius, density, and fonts. The host stylesheet owns the layer classes, shadow and radius tokens, process-block state lines, motion tokens, and the choice card and choice row styling applied to the registry's field composition, and remains the sole Tailwind v4 stylesheet in the document. The SDK renderer contract defines how plugins contribute views to workbench surfaces, while `@asterism-app/sdk/ui` exposes the unified host-styled UI kit and workbench viewers to both built-in and external plugins alike, backed by the host's single private UI implementation through the renderer import map. Plugins own their domain content and local layout through plugin-scoped CSS Modules and host CSS custom properties, and can compose shared and custom UI in the same view. The window, its native material, and titlebar behavior belong to the main process and window components; island layout belongs to the weave.

Feature code composes these parts instead of creating parallel button, select, border, shadow, or motion styles. Put recurring Asterism-specific appearance in shared theme tokens or styles, and recurring behavior in shared controls composed from upstream primitives. As registry components are revisited, move local design out of them into those shared layers so the upstream source can remain unchanged. Where composition cannot preserve the intended behavior through supported interfaces, let a project-owned control own that behavior explicitly.

When a case reads better outside these recommendations, the improvement updates the shared layer and this document together, so the new practice applies everywhere rather than remaining a local exception. Tables of current uses grow through such revisions.

Visual changes are accepted manually on the actual platform in both schemes. Typechecks and builds support that acceptance; they do not establish appearance.
