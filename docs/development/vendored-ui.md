# Vendored UI maintenance

Shared registry components live in `packages/ui/src/ui/` alongside project-owned controls. Host-only registry components such as `sonner` and `chart` live in `src/renderer/shared/ui/` so plugins do not receive them through the shared UI modules.

## Import or update a registry component

1. Check the registry and inspect its source before replacing a file. Run `npx shadcn@latest add <name>` from the repository root; the `packages/ui` config cannot resolve its workspace aliases. If alias validation rejects `lib` or `hooks`, use `npx shadcn@latest add <name> --view` to inspect the source and apply it locally.
2. Normalize the imports after an add or overwrite. The root config can rewrite the `cn` helper import to the npm package `cn`. Remove that unintended dependency if added. Restore relative imports for shared components (such as `../utils` and `./button`); host-only components import `cn` from `@asterism-app/ui/utils`.
3. Compare the new source with the local differences below. Drop fixes the registry now supplies, preserve the differences still needed, and remove entries when a customization moves out of the registry file. Keep the shared import paths and behavior stable for the host and plugins.

`orb` and `orb-core` come from the Thinking Orbs registry (`https://thinkingorbs.com/r/orb.json`). Copy the published files from the registry item into `packages/ui/src/ui/` because the CLI cannot resolve the package's aliases; `orb` remains unchanged while `orb-core` carries the animation-loop patch below.

## Local differences to preserve on update

- `input-group`: `InputGroupAddon` click focuses `[data-slot=input-group-control]` instead of the first `input`, so textareas receive focus and hidden file inputs are skipped.
- `button`, `badge`: `destructive` uses `text-destructive-foreground` without dark overrides; `button` uses `text-primary-text` for `link`, adds the `selected` variant and an `inline` size (default for `link`, inheriting text size/line-height and aligning icons on `self-center` while exporting the text baseline), matches `[data-slot=button-content]>svg` for icon padding in `StatefulButton`, uses `rounded-sm` on `icon-xs`, and emits `data-button=""` alongside `data-variant` and `data-size` after spread props so container sizing rules survive `asChild` trigger composition; `badge` adds `success` and `warning`.
- `button`, `toggle`: disabled state drops `pointer-events-none` so tooltips still open on disabled controls; the host `hover` variant skips disabled elements instead.
- `empty`: adds `import type * as React from "react"` because the upstream source references `React.ComponentProps` without importing `React`.
- `dialog`, `popover`: accept a `motionPreset="command"` opt-in for shared command-surface motion; dialog applies matching scrim timing.
- `dialog`, `alert-dialog`: content uses `surface-floating`, reserves a viewport gutter, wraps long text in a shrinkable grid column, and scrolls at a viewport-relative maximum height by default. Callers that own inner scrolling can override the overflow. `DialogContent` takes its maximum width from `--dialog-width` with a standard fallback; host styles supply the size presets and reserve header space for the close control.
- `dialog`, `alert-dialog`: roots read the closing state from `DialogSlot`. Keep `DialogBody` inside the Radix content so the actual content lifetime releases the retained owner and nested dialogs are independent. Both primitives use the shared panel and scrim animation utilities with distinct enter and exit names for Radix Presence.
- `command`: `CommandList` animates content height by default and accepts `animateHeight={false}` when a parent owns sizing.
- `dialog`, `spinner`: built-in labels come from `useI18n()` and `commonMessages`; `DialogContent` accepts `closeLabel`.
- `tooltip`: Provider defaults to a 700 ms hover delay with no skip-delay window; explicit timing props remain supported. Content uses the floating surface (popover tone, border, shadow) without an arrow, with a 4px side offset, 8px collision padding, and a bounded maximum width. For focus-triggered hints, the trigger opens only on keyboard focus, so focus restored after a pointer interaction does not show the hint. When `asChild` is set, the trigger omits `data-slot="tooltip-trigger"` so wrapped controls keep their own `data-slot`.
- `hover-card`, `tooltip`: use the shared command-surface motion from the trigger-facing edge, with travel shortened below the default side offset so the surface never covers its trigger.
- `progress`: forwards `value` to the Radix root so the value attributes are exposed.
- `toggle-group`: adds the `segmented` variant, a recessed track whose single indicator travels to the selected item; items then use the default toggle styling without their own selected fill.
- `tabs`: `TabsList` renders one indicator that travels to the trigger with `aria-selected=true`, a raised fill for the default variant and an underline for `line`; triggers drop their own active fill and underline.
- `toggle-group`, `tabs`: indicator placement and the shared recessed-track / raised-indicator surfaces (`recessedTrackSurface`, `raisedIndicatorSurface`, recessed to `background` and raised to `secondary` with `--shadow-sheet` in dark mode) come from `packages/ui/src/travelling-indicator.ts`.
- `radio-group`, `checkbox`: indicators use `forceMount` so the radio dot scales between states and the check draws its stroke, state transitions use `--motion-fast` with `--ease-out`, and the checked radio takes the primary border.
- `collapsible`: `CollapsibleContent` applies the host `disclosure-motion` utility, which folds height, padding, and opacity on open and close.
- `alert`: `destructive` uses `destructive-surface` with a faint destructive edge.
- `chart` (host): the dark theme selector is `[data-mode=dark]`; the tooltip uses the popover surface with sans tabular figures.
- `sonner` (host): derives `theme` from `useScheme()` instead of `next-themes`, colors status icons with semantic tokens (`text-success`, `text-warning`, `text-destructive`), and top-aligns the icon with the title line.
- `orb-core`: cancels `requestAnimationFrame` whenever the SVG is offscreen (`IntersectionObserver`) or the document is hidden (`visibilitychange`) so occluded or hidden orbs do not wake the renderer every vsync.
- `scroll-area`: heavily customized around Radix `ScrollAreaPrimitive` (exposes viewport refs/props and content styling; supports both axes; uses an explicit Radix content element with caller-controlled display, a transparent track, and a semantic overlay thumb; normalizes Radix pointer coordinates for scaled canvases).
- `message-scroller`: the jump button's screen-reader label comes from `commonMessages`; a nested Radix root preserves the primitive root's ref registration, while Viewport and Content compose through `asChild` so the same viewport owns scrolling and an overlay scrollbar; the viewport drops `scroll-fade-b` and native scrollbar styling.
