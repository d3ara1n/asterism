# Fit plugin views into the workbench

A plugin's views appear beside the host's own and other plugins' views. The SDK provides Asterism-specific ways to register tool and card views, open islands, and use workbench navigation. Within those views, you choose the controls.

Choose controls that meet your view's requirements. You can use a third-party library, write your own controls, or use the SDK's shared controls. When an SDK control fits and you want the same appearance and interaction as the workbench, it saves you that work. If it doesn't fit, use another control without cutting features to match the SDK. You can mix these choices in the same view.

## Start from the host's containers

The host already draws the outer surface of every plugin view. A resource card has its shell and header, a settings page sits on the settings sheet, and an island opened through the SDK's island panel receives the shared title bar, toolbar slot, and content sheet. Put domain content inside these containers rather than drawing another card, header, or close control around it.

A card's title bar belongs to the object. Render `CardHeader` from the card's `Header` component to add a status, a muted summary, and actions after the title; that component stays mounted while the card is collapsed. A page inside the card, such as an item's details, renders its own `CardHeader` from the body with a page title and a back action, and the host replaces the title bar while that page stays mounted. Put resource operations in the actions as icon buttons, with a destructive one confirmed next to its button; the host already supplies the title bar's overflow menu, so do not add another. Name a status only for a state the reader should notice. The host decides how parts yield when the bar is narrow, so keep each part short and avoid restating it in the body.

The island panel's title bar is where operations on the whole subject go: a primary action such as Save, and icon actions such as delete or restore defaults. Operations on one part of the content belong with that part, for example in a section header. A panel has no bottom action bar, because it is a non-modal workspace rather than a dialog.

## Separate regions by tone, not outlines

Inside a sheet, a region reads as a region because its tone differs, not because something draws around it. The design language has a small set of layers:

- **Shell**: titles, navigation, and toolbars sit on the shell tone.
- **Sheet**: reading and editing content sits on a raised sheet in the card tone.
- **Group**: rows, fields, and repeated items that belong together recede into a group in the shell tone, with hairlines between rows.
- **Floating**: menus, popovers, tooltips, hover cards, and dialogs lift above content and keep their outer edge.

A plugin that needs a group uses the shell tone rather than adding a border; the shared settings layout and list controls already follow this rule. Inside something that is already recessed, such as a tool's output in the conversation, a sub-panel rises back to the card tone instead of adding an outline. When two areas are already separated by tone, adding a border makes the view feel heavier and louder than the rest of the application.

## Use lines only when they mean something

Users learn that a line in Asterism tells them something: where focus is, what is selected, where a drop will land, or the state of a piece of work. Only tool calls use a moving dashed outline, while input is forming or ready to run. A still dashed outline marks content excluded from model continuation; it is red on the block whose generation failed. Hairlines between rows are the one structural line.

Tool views receive their state outline from the host's process block. When showing status within your own content, pair color with an icon or label rather than relying on color alone.

## Let motion explain a change

Motion in the workbench answers a question for the reader: where did this come from, where did it go, or what changed? Selection indicators travel to the new item, deeper pages enter from the side and leave the way they came, arriving content fades in while leaving content clears quickly, lists fold their height as items join or leave, and values animate only when they change.

Plugin views should use the same motion cues and timing. Shared controls already carry their own motion; a segmented toggle's indicator, for example, slides without any plugin code. Avoid motion that decorates a static state, replays when an item merely scrolls into view, or competes with a list's own scrolling. Respect reduced motion in custom transitions as well.

## Choose controls by the kind of choice

Use the same interaction for the same kind of choice, whichever library supplies the controls:

- A single choice among a few short options is a segmented toggle group.
- An immediate on/off setting is a switch; a choice inside a form or a multi-selection is a checkbox; an explained single choice is a radio group.
- A choice among many options, or one that needs search, uses a searchable picker in a popover.
- Icon-only actions have an accessible label and a tooltip.
- A short name or explanation on hover is a tooltip; a preview read while hovering is a hover card; content the user opens on purpose, scrolls, or acts on is a popover behind a button.
- Button variants carry roles: one default button for the primary action in a region, outline for supporting actions, ghost for compact and row actions, destructive for irreversible confirmation.

Tooltips share the popover tone. Keep their delay, placement, and width consistent. If a tooltip explains why an action is unavailable, make the explanation reachable even when the control is disabled.

## Use `@asterism-app/sdk/ui` for host-styled controls

Import shared workbench and base controls from `@asterism-app/sdk/ui`. Built-in and external plugins share this exact entry point, supplied by the host through the renderer import map so controls inherit the active light/dark theme, accent, radius, density, motion, reduced-motion, focus rings, and Radix layer stack with no duplicate styling code:

- **Actions and feedback**: `Button`, `IconButton`, `StatefulButton`, `StatefulIconButton`, `Toggle`, `ToggleGroup`, `Alert`, `Badge`, `Kbd`, `StatusIcon`, `StatusBadge`, `StatusText`, `Spinner`, `Progress`, `ProgressRing`, `Skeleton`, `EmptyState`, `PageState`, `Avatar` (`AvatarImage`, `AvatarFallback`, `AvatarBadge`, `AvatarGroup`, `AvatarGroupCount`), `NumberFlow`.
- **Forms and settings**: `Input`, `InputGroup`, `Textarea`, `NumberInput`, `SearchInput`, `Checkbox`, `Switch`, `OptimisticSwitch`, `RadioGroup`, `Select`, `Label`, `Field` (`FieldSet`, `FieldGroup`, `FieldLabel`, `FieldDescription`, `FieldError`), `CreationForm`, `SettingsSection`, `SettingsGroup`, `SettingsRow`.
- **Overlays, navigation, and lists**: `Tooltip`, `TooltipHint`, `HoverCard`, `Popover`, `Dialog`, `AlertDialog`, `DropdownMenu`, `ContextMenu`, `ActionMenu`, `Command`, `Tabs`, `Collapsible`, `Item` (`ItemGroup`, `ItemSeparator`), `ListRow`, `PanelList`, `ScrollArea`, `VirtualList`, `Separator`.
- **Workbench viewers**: `ToolHeader`, `ToolResourceSubject`, `HeaderExcerpt`, `ToolScrollArea`, `StreamingScrollArea`, `StreamingPreview`, `ToolOutcomeNotice`, `Diff`, `CodeRows`, `CodeText`, `CodeSections`, `JsonView`, `Markdown`, `ReferenceChip`, `ResourceSource`, `ResourceLocationActions`.

### Dialogs

Choose `FormDialog` for a short submission or `ConfirmDialog` for an explicit decision. Provide a title, action label, and `onClose` to clear the open state. A confirmation also needs a description of the consequence; set `destructive` for irreversible actions. Pass fields or details as children, or use a function of `busy` to disable editable controls during submission.

Return `true` from the asynchronous `onSubmit` or `onConfirm` to request closure, `false` to keep working (for instance after cancelling a native file picker), or `UiText` to display an inline failure. If an existing mutation hook owns the failure, pass it as `error` and return `false`. The host handles repeated activation, dismissal during submission, focus restoration, and animation. Supply `onRestoreFocus` when a transient menu opens the dialog and a different element should regain focus.

For a persistent owner, render the component with `open={open}`. For a draft created on demand, keep `<DialogSlot>{target && <EditTarget target={target} />}</DialogSlot>` mounted in a stable parent. `EditTarget` renders one `FormDialog` or `ConfirmDialog` without an `open` prop. Clearing the target closes the dialog; the slot keeps the draft through the exit and releases it when the content unmounts. Removing the slot itself removes the dialog immediately.

Compose `Dialog` or `AlertDialog` directly for viewers, custom actions, or genuinely cancellable workflows. The slot also supports these roots with `open` set to true while present. `FormDialog` and `DialogContent` accept `size` for compact fields, larger forms, wide detail views, and media previews.

## Layout and custom styling

For plugin layout and custom surfaces (such as a canvas, terminal, or specialized visualization), use **CSS Modules** (`*.module.css`) with the documented host CSS custom properties below and host layer/type classes (`.surface`, `.surface-inset`, `.surface-group`, `.surface-tint`, `.surface-floating`, `.surface-block`, `.type-display`, `.type-page`, `.type-section`, `.type-body`, `.type-caption`, `.type-label`, `.type-code`).

`@asterism-app/plugin-build` scopes every CSS Module class name by plugin ID and relative file path, keeping plugin styles isolated from the host and from other plugins—including inside Radix portals mounted on `document.body`. Because CSS Module rules are unlayered, passing a scoped class to an `@asterism-app/sdk/ui` control overrides its default layout utilities deterministically; prefer adjusting control appearance through component props (such as `variant` and `size`) or CSS custom properties rather than overriding control backgrounds or borders directly, and restate hover, focus, and dark-mode rules whenever an override is intentional.

When you need custom overlay primitives not covered by `@asterism-app/sdk/ui`, declare `radix-ui` as a peer dependency and compose the application-supplied Radix primitives so popovers, menus, and dialogs still share the host's layer stack and tooltip provider.

The application defines CSS custom properties on the document root. They follow the user's accent, gray, radius, font, and color scheme settings, so styles written with them stay in place across themes:

| Property | Use |
| --- | --- |
| `--foreground`, `--muted-foreground` | Main labels and icons; supporting text, secondary icons and placeholders |
| `--card`, `--card-shell`, `--popover` | Sheet, shell, and floating surface tones; `--card-foreground` and `--popover-foreground` are their text |
| `--primary`, `--primary-foreground` | Solid primary fills, such as a checked checkbox, and the text on them |
| `--primary-text` | Accent text and icons on ordinary surfaces |
| `--accent`, `--accent-foreground` | Hover and keyboard highlight only |
| `--selected`, `--selected-foreground` | Persistent selection |
| `--secondary`, `--muted` | Neutral chip fills and recessed tracks |
| `--border`, `--input`, `--ring` | Hairlines; control edges at rest; the focus ring |
| `--success`, `--warning`, `--destructive` | Status text and icons, each with a `-foreground` pair for solid fills; `--destructive-surface` is the light failure fill |
| `--radius`, `--radius-sm`, `--radius-md`, `--radius-lg`, `--radius-xl`, `--radius-inset` | Card and derived control corner radii following the radius setting |
| `--shadow-sheet`, `--shadow-lift` | Inset sheet and floating overlay shadows, adapting automatically to light and dark modes |
| `--font-sans`, `--font-mono` | Interface and monospace font families following appearance settings |
| `--motion-fast`, `--motion-layout`, `--ease-out` | Durations and curve for state and layout transitions |

Text inherits the user's interface font. Type sizes are relative to the root font size, which follows the density setting, so size text in `rem` or inherit it from the host container.

Set background and foreground together on a custom control. Let its label inherit the color and use `currentColor` for the main icon, including icons provided to host navigation. Reserve separate colors for secondary details, status and identity marks. Status color pairs with an icon or label.

Resting list rows have no fill and separate by spacing or hairlines. Use `--accent` with `--accent-foreground` for temporary hover and keyboard highlight. A persistently selected row keeps `--selected` and `--selected-foreground` even while hovered or focused. Keep keyboard focus visible independently of selection.

CSS Modules keep plugin styles local, while global styles share the document cascade with the host and every other plugin. Avoid global selectors that would restyle shared controls or another plugin's views.

Check a view in light and dark modes, at each density, and with reduced motion before release. A typecheck cannot tell whether a view belongs in the workbench; looking at it beside the host's own views can.
