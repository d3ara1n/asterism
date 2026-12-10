# SDK shared base UI controls for external plugins

Filed: 2026-12-10. Status: completed (2026-12-10).

## Outcome

Unified built-in and external plugin UI on a single host-bound entry point `@asterism-app/sdk/ui` and optional utilities-only Tailwind theme entry `@asterism-app/sdk/ui/theme.css`:

- Added `@asterism-app/sdk/ui` (`packages/sdk/src/ui.ts`) and `@asterism-app/sdk/ui/theme.css` (`packages/sdk/src/ui-theme.css`), backed by the host module `src/renderer/shared/sdk-ui.tsx` (`satisfies typeof import("@asterism-app/sdk/ui")`) via the renderer import map.
- Removed both legacy mechanisms: `RendererUiProvider` (`packages/sdk/src/renderer-ui.ts`, `src/renderer/shared/renderer-ui.tsx`) and the private `@asterism-app/ui` host backdoor (`sharedUiPackage`, `virtual:asterism/shared-ui`, `scripts/shared-ui-modules.ts`).
- Updated `@asterism-app/plugin-build` to bind `@asterism-app/sdk/ui` as a renderer host module, reject private `@asterism-app/ui/*` imports, and compile Tailwind v4 `@layer utilities` without preflight or `:root` token overrides when a plugin imports `@asterism-app/sdk/ui/theme.css`.
- Removed `@source "../../packages/builtin/src"` from `src/renderer/styles.css`, moved `.surface*` classes to `@layer components`, and migrated all 160 UI files in `packages/builtin` off `@asterism-app/ui` to `@asterism-app/sdk/ui`.
- Migrated `@asterism-plugins/browser` (toolbar, creation form, console/network panels, settings page, dialogs) and `@asterism-plugins/apply-patch` to `@asterism-app/sdk/ui` and verified typecheck, unit tests, and plugin builds across both repositories. Visual host runtime verification across light/dark modes and density remains manual GUI acceptance.

## Background and problem

The closed task [Make the shared UI package internal](archived/todo-2026-11-25-internal-shared-ui.md) kept `@asterism-app/ui` private to the host and `packages/builtin`, while exposing only six workbench-specific presentation controls through `@asterism-app/sdk/renderer` (`HeaderExcerpt`, `StreamingScrollArea`, `ToolHeader`, `ToolResourceSubject`, `ToolScrollArea`, `Diff`) plus unstyled `radix-ui` primitives and CSS custom properties.

That boundary held while the only maintained companion plugin (`@asterism-plugins/apply-patch`) rendered tool text and diffs. Building `@asterism-plugins/browser` exposed the gap immediately:

- **Shadcn + Tailwind is not a runtime CSS skin.** Unlike desktop frameworks where style-less controls pick up a host stylesheet on entering scope, `@asterism-app/ui` encodes control geometry, states, inner DOM structure (such as checkbox checkmarks, switch thumbs, select portals, and tooltip-wrapped icon buttons), focus rings, and `--motion-fast` / `--ease-out` transitions inside component JSX with host-scanned Tailwind utility classes.
- **Unstyled `radix-ui` + color tokens forces visual drift.** External plugins cannot rely on host Tailwind classes (the host scans only `packages/builtin/src` and `packages/ui/src`), and styling every button, text input, checkbox, select, and settings section by hand produces controls that resemble the theme's colors while visibly disagreeing on height, radii, borders, focus rings, animations, and native form rendering.

## Goal

Give separately built plugins a small, stable set of **host-styled base UI controls** so plugin toolbars, creation forms, dialogs, and settings pages look and behave identically to built-in Asterism views—automatically inheriting light/dark themes, density, motion, reduced-motion, focus rings, and layer stacking—without exposing `@asterism-app/ui`'s internal module tree or maintaining a second stylesheet.

## Proposed architecture

Reuse the host's existing **SDK contract + runtime injection** mechanism (`RendererUiProvider` in `packages/sdk/src/renderer-ui.ts`, wired in `src/renderer/shared/renderer-ui.tsx` and `src/renderer/application.tsx`):

1. **Contract in SDK, implementation in host:**
   - The SDK exports thin, typed React wrappers over a host-supplied UI context (no Tailwind dependency, no vendored shadcn source, no CSS build coupling).
   - The host maps each contract directly to its existing `@asterism-app/ui` implementation inside `src/renderer/shared/renderer-ui.tsx`, keeping zero duplicate styling logic.
   - `@asterism-app/ui` stays private (`"private": true`); its 50+ internal modules, utility helpers, and Tailwind config do not become a public SemVer surface.
2. **Semantic props, not styling pass-throughs:**
   - Controls expose semantic props (`variant`, `size`, `disabled`, `checked`, `label`, `hint`, etc.) rather than internal Tailwind class conventions or Radix implementation leaks.
   - Layout spacing around controls remains plugin-owned (ordinary flexbox/grid in plugin CSS Modules); control internals remain host-owned.
3. **Escape hatch stays intact:**
   - Shared `radix-ui` peer access and documented CSS custom properties (`packages/sdk/docs/visual-language.md`) remain available for specialized content surfaces (such as a browser `<canvas>`, terminal viewport, or custom data visualizations).

## Initial control set

Keep the surface intentionally small and driven by real plugin surfaces (card toolbars, creation dialogs, settings pages, confirmation prompts):

### Actions and hints
- `Button` (`variant`: `"default" | "secondary" | "outline" | "ghost" | "destructive"`, `size`: `"xs" | "sm" | "default"`, `type`, `disabled`, `onClick`, `children`)
- `IconButton` (wraps host `Tooltip` + accessible `label` so toolbar icons match host hit targets, hover states, and tooltip delay)
- `Tooltip` (for non-button hints sharing the host `TooltipProvider`)

### Forms and inputs
- `Input` (text/number/password/search styling, invalid state, host focus ring)
- `Textarea`
- `Checkbox` (host-styled Radix checkbox with checkmark indicator and motion)
- `Switch` (host-styled Radix switch)
- `Select` (host-styled trigger, portal popover, items, keyboard navigation)
- `Field`, `FieldLabel`, `FieldDescription`, `FieldError` (consistent form spacing and typography)

### Feedback and overlays
- `Spinner`
- `Progress` (determinate/indeterminate bar, e.g., downloads and background tasks)
- `AlertDialog` (destructive confirmations such as clearing data or closing active instances)
- `Popover` / `DropdownMenu` (optional second wave once a plugin needs toolbar menus)

### Settings layout
- `SettingsSection` (`title`, `hint`, `action`, `children`) and `SettingsRow` (`label`, `hint`, `children`), wired directly to `@asterism-app/ui/settings-layout` (`Section` / `Row`) so plugin settings pages match host settings geometry, card grouping, and row dividers verbatim.

## Non-goals

- Do not publish `@asterism-app/ui` or expose arbitrary `@asterism-app/ui/*` subpaths to external plugins.
- Do not force `packages/builtin` to migrate away from internal `@asterism-app/ui` components where host-internal sharing makes sense (preserving the decision in `archived/todo-2026-11-25-internal-shared-ui.md`).
- Do not make Tailwind CSS a required build tool for external plugins.

## Open decisions to settle before implementation

1. **Import entry point:** Export these controls directly from `@asterism-app/sdk/renderer` (alongside `ToolHeader`, `Diff`, etc.) or add a dedicated `@asterism-app/sdk/ui` subpath backed by the same `RendererUiProvider`?
2. **Host-side compatibility and versioning:** Decide whether all initial controls land in one `@asterism-app/sdk` minor release (breaking nothing for existing plugins) and how missing optional controls behave if a newer plugin loads on an older host.
3. **Minimal layout props:** Decide whether SDK controls accept a restricted `className` for sizing/positioning (`w-full`, flex growth) or keep positioning strictly on wrapper containers to prevent Tailwind-conflict assumptions.
4. **Validation consumer:** Migrate `@asterism-plugins/browser` (toolbar, creation form, settings page, console/network clear controls) to the new SDK controls as the first real end-to-end acceptance check across light/dark modes and density settings.

## Acceptance criteria

- An external plugin built independently in `asterism-plugins` renders a toolbar, creation form, confirmation dialog, and settings page using only SDK controls (no custom button/input/checkbox CSS), visually indistinguishable from host and built-in views in light and dark modes.
- Host theme, motion, and density updates take effect in external plugins without rebuilding the plugin.
- `packages/sdk/docs/visual-language.md` and `packages/sdk/docs/views-and-settings.md` document the promoted controls and when to fall back to `radix-ui` + custom properties.
- Existing plugins using only `@asterism-app/sdk/renderer` continue to build and run unchanged.
