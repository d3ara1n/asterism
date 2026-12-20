# Dark elevation and surface tokens

**Disposition (2026-12-20): not implemented.** Review found that swapping the dark sheet and shell tones would invert the composer, peek and command trays (shell tone lifted over a sheet) and make `popover` collide with `secondary` and `muted` fills, which this plan did not cover. A directional top highlight also contradicts a sheet that sits darker than its shell. The existing tones and the uniform light line of the dark sheet shadow are coherent across islands, settings and Markdown frames; the only defect was documentation describing that line as a simulated highlight. The design system, stylesheet and indicator comments now describe it as a boundary line.

Filed 2026-12-20. Deferred to an implementation pass; values below were chosen from rendered comparisons in headless Chromium using the real gray scale and are meant to be applied as written.

## Problem

In the dark scheme a raised sheet reads as a gray outline instead of a lit edge. Two causes:

1. **Inverted tone order.** Dark `card` (sheet) is gray step 2 and `card-shell` is step 3, so the sheet is darker than the shell around it. On dark surfaces a darker plane reads as a recess, and a uniform light ring around a recess reads as an engraved border. Light mode has the correct order (white sheet on a `gray-2` shell).
2. **Uniform ring.** `--shadow-sheet` in dark is `0 0 0 1px rgb(255 255 255 / 0.06)` plus a small shadow. A ring of equal brightness on all four sides has no light direction, so it reads as a stroke.

The Markdown `--surface-tint` has the same issue: it mixes the current text color, which lightens frames in dark mode, so a code frame reads raised while the sheet inside it is raised too.

## Direction

Use tonal elevation in dark mode, as in Material's surface containers and Apple's elevated backgrounds: **higher layers are lighter**. Depth comes from three signals together:

- tone: each raised layer is one gray step lighter than the layer below;
- a top light edge: a hairline of light just above the top edge, as if lit from above;
- a dark contact ring and soft drop shadow that separate the layer from what it sits on.

Light mode keeps shadows only, without borders. Borders stay reserved for shells on the window material and for state (focus ring, selection, drop targets), as the design system already states.

All highlight and ring layers are **outside** box-shadows. An inset highlight was tested and rejected: children that paint their own background edge to edge (panel content, code views, editors) cover it.

## Token changes

### `src/shared/theme.ts` → `themeTokens`

Only dark values change. Light values stay as they are.

| Token | Dark now | Dark new | Why |
|---|---|---|---|
| `card-shell` | `g(3)` | `g(2)` | Shell below the sheet |
| `card` | `g(2)` | `g(3)` | Sheet above the shell |
| `popover` | `g(3)` | `g(4)` | Floating surfaces above sheets |
| `secondary` | `g(4)` | `g(4)` | Unchanged; neutral fill on a `g(3)` sheet |
| `muted` | `g(4)` | `g(4)` | Unchanged |
| `accent` (hover) | `g(5)` | `g(5)` | Unchanged; must stay visible on both `card` (g3) and `popover` (g4) |
| `selected` (graphite) | `g(6)` | `g(6)` | Unchanged |

`background` and `canvas` stay `g(1)`. `surface-group` and `surface-block` keep using `card-shell`, which now correctly reads as a recess on a sheet in both schemes.

Update the comments in `themeTokens` to describe the final order: dark layers rise one step each, canvas g1 → shell g2 → sheet g3 → floating g4; hover (`accent`, g5) sits one step above the highest surface it appears on. Remove the comment saying dark surfaces "shift one step up (card = g2, card-shell/popover = g3)".

### `src/renderer/styles.css`

1. **Static fallback block** (`@media (prefers-color-scheme: dark) { :root { ... } }`): apply the same swap with the default gray: `--card: #222222; --card-shell: #191919; --popover: #2a2a2a;`. Leave the other values.
2. **Light shadows** (`:root`):
   ```css
   --shadow-sheet: 0 0 0 1px rgb(0 0 0 / 0.04), 0 1px 2px 0 rgb(0 0 0 / 0.05), 0 1px 3px 0 rgb(0 0 0 / 0.04);
   --shadow-lift: 0 0 0 1px rgb(0 0 0 / 0.05), 0 2px 4px -1px rgb(0 0 0 / 0.06), 0 12px 32px -12px rgb(0 0 0 / 0.18);
   ```
   The faint 4–5% contact ring gives white sheets a crisp silhouette on white or near-white shells without reading as a border.
3. **Dark shadows** (`:root[data-mode=dark]`):
   ```css
   --shadow-sheet: 0 -0.5px 0 0 rgb(255 255 255 / 0.10), 0 0 0 1px rgb(0 0 0 / 0.35), 0 1px 2px 0 rgb(0 0 0 / 0.45), 0 2px 8px -2px rgb(0 0 0 / 0.4);
   --shadow-lift: 0 -0.5px 0 0 rgb(255 255 255 / 0.12), 0 0 0 1px rgb(0 0 0 / 0.45), 0 2px 4px -1px rgb(0 0 0 / 0.4), 0 12px 32px -8px rgb(0 0 0 / 0.6);
   ```
   Layer order matters: the first layer is the top light edge, the second the contact ring, the rest the drop shadow. Keep this order and these four layers; do not replace the first layer with a full-perimeter white ring.
4. **Floating edge token.** Add `--edge-floating` next to the shadow tokens: `var(--border)` in `:root`, `transparent` in `:root[data-mode=dark]`. In dark mode the lift shadow's contact ring and top light already draw the edge; a gray border on top is the "gray outline" this plan removes.
5. **Floating shadow.** `.surface-floating`: replace `border` + `shadow-md` with `border border-(--edge-floating)` and `shadow-(--shadow-lift)`.
6. **Tint.** Keep `--surface-tint: color-mix(in oklab, currentColor 5%, transparent)` in `:root` and add `--surface-tint: rgb(0 0 0 / 0.22)` under `:root[data-mode=dark]`. A tint is a recessed frame in both schemes: it darkens light surfaces through dark text, and darkens dark surfaces directly. Verified readable on the dark sheet and on the dark violet external-message tone.

### Floating controls (`packages/ui/src/ui`, `src/renderer`)

Overlays currently use `border` + `shadow-md`. Change each to `border-(--edge-floating)` and `shadow-(--shadow-lift)`, keeping `border` width and everything else:

- `packages/ui/src/ui/popover.tsx` (content)
- `packages/ui/src/ui/dropdown-menu.tsx` (content and sub-content)
- `packages/ui/src/ui/context-menu.tsx` (content and sub-content)
- `packages/ui/src/ui/select.tsx` (content)
- `packages/ui/src/ui/hover-card.tsx` (content)
- `packages/ui/src/ui/tooltip.tsx` (content)
- `src/renderer/shared/ui/chart.tsx` (tooltip)
- `src/renderer/features/commands/ApplicationCommands.tsx` (palette surface)

Find any remaining overlay with `rg -n 'shadow-md|shadow-lg' src packages/ui/src packages/builtin/src` and treat floating surfaces the same way. Controls with `shadow-xs` (buttons, inputs, switches) are control anatomy, not elevation; leave them.

These are vendored registry components. Add one entry under "Local differences to preserve on update" in `docs/development/vendored-ui.md`: floating content (`popover`, `dropdown-menu`, `context-menu`, `select`, `hover-card`, `tooltip`, and host `chart` tooltip) uses `--shadow-lift` and the `--edge-floating` border color. Update the existing `tooltip` entry's "(popover tone, border, shadow)" to "(popover tone, floating edge, lift shadow)", and the `toggle-group`, `tabs` entry's "with `--shadow-sheet` in dark mode" wording to say the raised indicator takes `--shadow-sheet` in both schemes.

### Unchanged on purpose

- Shell borders on islands, docks, the composer and Home trays stay `var(--border)` and switch to `var(--ring)` on focus. That border carries state.
- `raisedIndicatorSurface` / `recessedTrackSurface` in `packages/ui/src/travelling-indicator.ts` keep their classes; they pick up the new shadow automatically. Update only the comment that says the shadow "carries the dark scheme's faint light edge" to say it carries the top light edge.
- The share document (`share.css`) is light-only and keeps its own values.
- The widget theme (`packages/builtin/src/widget/theme.ts`) forwards the variables and needs no change.
- Hairlines (`--border`) between rows inside sheets and groups stay.
- Do not add pseudo-element edges, gradients, or new borders anywhere.

## Documentation

Update `docs/development/design-system.md`:

- The layer table: Sheet is `card`, raised by tone and the sheet shadow; Floating surfaces sit one tone above sheets.
- Replace the paragraph "Both schemes express the same material..." with: both schemes express the same material. Light tones show depth through shadow. Dark tones show depth through tone, with each raised layer one step lighter, a hairline of light along its top edge and a dark contact ring with a deeper shadow beneath. Floating surfaces in the dark scheme draw their edge this way instead of with a border. Tints recess in both schemes.
- The line table entry "Light sheet edge in the dark scheme": rename to "Top light edge in the dark scheme" and describe it as the lit top edge of a raised layer.

## Validation

- `npm run typecheck` and `npx electron-vite build`.
- No new tests: the change is token values.
- Manual acceptance by the user in both schemes, with at least the default gray and one tinted gray (`slate` or `mauve`):
  - an island panel: shell, title bar, sheet;
  - a settings page with grouped rows;
  - the conversation: messages, a tool process block, Markdown code / table / chart / tabs, and the composer tray over the conversation;
  - a dropdown menu, a context menu, a select, a tooltip and the command palette over a sheet;
  - the Home entry tray and template cards;
  - the appearance settings preview swatches.
- Check that hover fills remain visible on sheets and in menus, and that the composer tray still reads as lifted over the conversation sheet.
