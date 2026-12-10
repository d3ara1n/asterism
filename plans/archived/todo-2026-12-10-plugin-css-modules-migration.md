# Migrate plugin styling from global Tailwind utilities to CSS Modules

Filed: 2026-12-10.

## Background and problem

Commit `db2c475e` / `24f15ae7` unified built-in and external plugin controls under `@asterism-app/sdk/ui` and introduced `@asterism-app/sdk/ui/theme.css` so plugins (including `packages/builtin` and `@asterism-plugins/browser`) compile their own `@layer utilities` stylesheet via `@tailwindcss/vite` inside `@asterism-app/plugin-build`.

This exposed a fundamental CSS cascade incompatibility: Tailwind v4 assumes **one** unprefixed `@layer utilities` compilation per document, relying on intra-stylesheet rule order for shorthand/longhand precedence (`p-*` < `px-*` < `pl-*`), zero-specificity dark variants (`:where([data-mode=dark], [data-mode=dark] *)`), responsive `@media` / `@container` variants, and equal-specificity pseudo/attribute variants (`focus-visible:` < `aria-invalid:`).

When host CSS and one or more plugin stylesheets each emit independent subsets of `@layer utilities` into the same document, any later stylesheet that re-emits a lower-precedence utility without the corresponding higher-precedence utility overrides earlier stylesheets. Confirmed real defects in the current build:

- `SearchInput` (`packages/ui/src/ui/search-input.tsx`): `.px-3` emitted by `packages/builtin` and `@asterism-plugins/browser` overrides host `.pl-9`, causing the search icon to overlap placeholder text across the app.
- Dark-mode control surfaces (`Input`, `Textarea`, `SelectTrigger`, `NumberInput`, `RadioGroup`, `Tabs`, `Button variant="outline"`): `.bg-transparent` / `.bg-background` / `.border-input` in `packages/builtin` override host `.dark:bg-input/30` and `.dark:border-input`.
- `AboutSettings`: `.hidden` in `packages/builtin` and `@asterism-plugins/browser` overrides host `.dark:block`, hiding the dark application icon.
- Hover and validation states (`ListRow`, `IslandNavigationBar`, `Button`, `Input`): `.hover:bg-accent` overrides host `.dark:hover:bg-accent/50`, and `.focus-visible:ring-ring/50` overrides host `.aria-invalid:ring-destructive/20`.

### Rejected alternatives

- **Custom cross-stylesheet sub-layer partitioning in `@asterism-app/plugin-build` / host**: Re-implementing Tailwind's specificity, variant, and property ordering as custom CSS `@layer` buckets (~700+ lines of custom CSS parser and classifier) is non-standard, couples the host permanently to Tailwind v4 internals, and creates unpredictable behavior whenever Tailwind adds variants or utilities.
- **Tailwind `prefix(...)` for plugins**: Two third-party plugins choosing the same short prefix still collide with each other; globally unique prefixes (e.g., full plugin IDs) hurt readability and ergonomics; prefixed classes are not deduplicated by host `tailwind-merge` when passed into `@asterism-app/sdk/ui` controls; and `@asterism-app/plugin-build` remains permanently coupled to Tailwind's version and `@theme` semantics.
- **Temporary `@source "../../packages/builtin/src"` in `src/renderer/styles.css`**: Violates the architectural invariant that the host has no build-time coupling or special privileges for `packages/builtin`, and still leaves external plugins broken.

## Target architecture

Establish one clean, permanent, Tailwind-free styling contract for **all** plugins (built-in and external):

1. **Host-styled controls**: Import interactive and workbench controls from `@asterism-app/sdk/ui`. The host remains the sole Tailwind v4 consumer in the document (`src/renderer/styles.css` scanning `src/renderer` and `packages/ui/src`).
2. **Plugin-owned layout and custom surfaces**: Use standard **CSS Modules** (`*.module.css`). `@asterism-app/plugin-build` already scopes every class name by `sha256(pluginId + relativePath + className)`, guaranteeing zero collisions across the host and all plugins—including inside Radix portals mounted on `document.body`.
3. **Deterministic control overrides**: Because CSS Module classes are unlayered, passing `className={styles.xxx}` to an `@asterism-app/sdk/ui` component deterministically overrides host `@layer utilities` rules without relying on `tailwind-merge`.
4. **Shared visual tokens and semantic host classes**: Plugins style CSS Modules with documented host CSS custom properties (`--card`, `--card-shell`, `--popover`, `--foreground`, `--muted-foreground`, `--primary`, `--primary-foreground`, `--primary-text`, `--accent`, `--accent-foreground`, `--selected`, `--selected-foreground`, `--secondary`, `--muted`, `--border`, `--input`, `--ring`, `--success`, `--warning`, `--destructive`, `--destructive-surface`, `--radius`, `--radius-sm`, `--radius-md`, `--radius-inset`, `--shadow-sheet`, `--shadow-lift`, `--font-sans`, `--font-mono`, `--motion-fast`, `--motion-layout`, `--ease-out`, `--folder-*`, `--chart-*`) and documented host layer/type classes (`.surface`, `.surface-inset`, `.surface-group`, `.surface-tint`, `.surface-floating`, `.surface-block`, `.type-display`, `.type-page`, `.type-section`, `.type-body`, `.type-caption`, `.type-label`, `.type-code`).
5. **Decommission plugin Tailwind**: Remove `@asterism-app/sdk/ui/theme.css`, remove `hostStylesheets`, `@tailwindcss/vite`, and `tailwindcss` from `@asterism-app/plugin-build`, and delete `packages/builtin/src/styles.css`.

## CSS Modules authoring guidelines

Follow these conventions throughout the migration so migrated code stays readable, maintainable, and consistent with the design system:

- **Semantic class names, not atomic utility translations**: Write meaningful component/feature rules (e.g., `.toolbar`, `.row`, `.headerMeta`, `.emptyHint`) rather than recreating `.flex`, `.gap2`, `.px3` utility classes in CSS Modules.
- **Co-locate stylesheets by feature**: Prefer one `*.module.css` per feature directory (or per large component) rather than one tiny CSS file per 20-line component. Where a layout pattern repeats across many built-in views (e.g., tool-view header/body layout or key-value metadata grids), extract a small shared module under `packages/builtin/src/shared/`.
- **Keep host semantic classes where they already exist**: Continue using `.surface-group`, `.surface-inset`, `.surface-tint`, `.type-section`, `.type-body`, `.type-caption`, `.type-label`, `.type-code` directly alongside CSS Module classes (`cn("type-caption", styles.meta)`).
- **Use semantic tokens instead of `dark:` overrides**: Derive colors from host CSS custom properties and `color-mix(in oklab, var(--token) N%, transparent)` so light/dark modes, accents, and gray scales adapt automatically. Only use `:global([data-mode="dark"])` when a genuine dark-only adjustment is unavoidable.
- **Preserve interaction and accessibility semantics**:
  - Hover rules: wrap in `@media (hover: hover) { .foo:where(:not(:disabled)):hover { ... } }` to match the host's disabled-tooltip hover contract.
  - Reduced motion: respect `@media (prefers-reduced-motion: reduce)` on custom transitions and animations.
  - Truncation in flex/grid containers: preserve `min-width: 0`, `overflow: hidden`, `text-overflow: ellipsis`, `white-space: nowrap`, and `flex-shrink: 0` on icons/badges.
  - Container queries: preserve `container-type: inline-size` / named `container:` rules and `@container` thresholds verbatim.
  - Portals: CSS Modules style portal content normally via `className={styles.xxx}` on `<DialogContent>`, `<PopoverContent>`, `<DropdownMenuContent>`, etc.
- **Keep `packages/builtin` TypeScript clean**: Root `tsconfig.renderer.json` includes `vite/client` (which types `*.module.css`); external plugins without `vite/client` declare `declare module "*.module.css"` as in `packages/sdk/examples/counter/src/styles.d.ts`.

## Scope inventory

Measured across both repositories on 2026-12-10:

- **`asterism-plugins/plugins/browser/src`**: 3 files (`BrowserCard.tsx`, `BrowserSettings.tsx`, `renderer.tsx`) + `styles.css`. (`@asterism-plugins/apply-patch` has 0 Tailwind files.)
- **`packages/builtin/src`**: 162 files, 2,422 `className=` occurrences across 29 feature directories + `styles.css` (imported in `renderer.ts`). Note that `packages/builtin/src/agent/conversation/execution.css` and `share/share.css` are plain feature CSS files that do not depend on Tailwind.

## Staged roadmap

Migrate cleanly in stages without adding temporary host workarounds. Complete typecheck, unit tests, and plugin build verification after each stage.

### Stage 1: External plugin pilot (`asterism-plugins` repository)

Validate the CSS Modules contract on the smallest real external plugin first:

- Migrate the 3 files in `plugins/browser/src/`:
  - `BrowserSettings.tsx`
  - `renderer.tsx`
  - `BrowserCard.tsx`
- Replace `plugins/browser/src/styles.css` (`@import "@asterism-app/sdk/ui/theme.css";`) with feature `*.module.css` file(s) and typed `styles.d.ts` (`declare module "*.module.css"`).
- Verify `npm run typecheck`, `npm test`, and `npm run build` in `asterism-plugins`, and inspect the emitted CSS bundle to confirm zero `@layer utilities` rules remain.

### Stage 2: Built-in lightweight modules (Batch 1 — 17 directories, 38 files, ~431 `className`s)

Migrate the smaller built-in modules and establish any shared layout CSS Module under `packages/builtin/src/shared/`:

- `naming` (2 files, 3)
- `manual` (1 file, 6)
- `saved-text` (1 file, 7)
- `settings` (1 file, 8)
- `editor` (7 files, 9)
- `usage` (1 file, 16)
- `shell` (1 file, 16)
- `skills` (2 files, 23)
- root `text-view.tsx` (1 file, 25)
- `notes` (5 files, 27)
- `terminal` (2 files, 36)
- `web` (2 files, 38)
- `mesh` (2 files, 38)
- `configuration` (4 files, 40)
- `home` (1 file, 43)
- `shared` (7 files, 45)
- `resources` (1 file, 48)

### Stage 3: Built-in mid-size modules (Batch 2 — 8 directories, 31 files, ~620 `className`s)

- `models` (3 files, 57)
- `questions` (5 files, 59)
- `sessions` (2 files, 65)
- `mcp` (3 files, 81)
- `schedules` (6 files, 83)
- `room` (2 files, 83)
- `subagents` (5 files, 89)
- `messaging` (2 files, 106)

### Stage 4: Built-in interactive workbench cards (Batch 3 — 3 directories, 36 files, ~655 `className`s)

- `todo` (8 files, 115)
- `filesystem` (19 files, 235)
- `board` (9 files, 305)

### Stage 5: Built-in agent & conversation module (Batch 4 — 1 directory, 57 files, ~716 `className`s)

- `agent` (57 files, 716 `className`s across `command/`, `context/`, `conversation/`, `peek/`, and root files).
- Audit `packages/builtin/src/` with a grep/scan for any remaining Tailwind utility classes in `className` props (allowing only documented host classes `.surface*`, `.type-*`, `.markdown-content`, and CSS Module references).

### Stage 6: Decommission plugin Tailwind and update docs

1. Delete `packages/builtin/src/styles.css` and remove `import "./styles.css";` from `packages/builtin/src/renderer.ts`.
2. Remove `@asterism-app/sdk/ui/theme.css`:
   - Delete `packages/sdk/src/ui-theme.css`.
   - Remove the `"./ui/theme.css"` export from `packages/sdk/package.json`.
3. Remove Tailwind integration from `@asterism-app/plugin-build`:
   - Remove `hostStylesheets` from `packages/plugin-build/src/artifact.ts` and its handling in `packages/plugin-build/src/index.ts`.
   - Remove `@tailwindcss/vite` and `tailwindcss` from `packages/plugin-build/package.json` and `packages/plugin-build/src/index.ts` (and run `npm install` to refresh `package-lock.json`).
   - Replace the `@asterism-app/sdk/ui/theme.css` integration test in `packages/plugin-build/test/build.integration.test.mjs` with a check verifying that CSS Modules + host CSS custom properties build cleanly and rejecting `@asterism-app/sdk/ui/theme.css` (or verifying no `@layer utilities` is emitted).
4. Update documentation to describe the unified `@asterism-app/sdk/ui` + CSS Modules + CSS custom properties styling model:
   - `packages/sdk/docs/visual-language.md`
   - `packages/plugin-build/docs/building-plugins.md`
   - `docs/development/architecture.md`
   - `docs/development/design-system.md`
5. Note on release commit scopes: removing `./ui/theme.css` from `@asterism-app/sdk` and `hostStylesheets` / Tailwind compilation from `@asterism-app/plugin-build` is a breaking change for those public packages—split `feat(sdk,plugin-build)!:` (or `refactor(sdk,plugin-build)!:`) from compatible `refactor(app):` / `fix(app):` commits per `AGENTS.md`.

## Verification and acceptance criteria

### Automated checks (each stage and final)

- `npm run typecheck`
- `npm test` (focused unit suites during intermediate stages; full suite before final completion)
- `npm run test:plugins` and `npm run pack:check --workspace @asterism-app/plugin-build` (required in Stage 6)
- `npm run build`
- Confirm compiled `packages/builtin/dist/renderer/assets/*.css` and external plugin CSS bundles contain **zero** `@layer utilities` blocks.

### Manual GUI acceptance (final)

Verify across both light and dark modes, all density settings, and reduced motion:

- `SearchInput` (e.g., Home templates strip, History, FileTree, GitBranchPopover, Plugins/Skills settings, Dashboard) shows proper left padding with no icon/placeholder overlap.
- Dark-mode control backgrounds (`Input`, `Textarea`, `SelectTrigger`, `Button variant="outline"`, `Tabs`) display their `dark:bg-input/30` fill rather than transparent.
- `AboutSettings` displays the dark application icon in dark mode.
- Hover states (`ListRow`, `IslandNavigationBar`, `Button variant="ghost"`) and invalid focused inputs (`aria-invalid` destructive ring) render accurately in light and dark modes.
- Migrated built-in cards and views (`home`, `agent`, `board`, `filesystem`, `todo`, `messaging`, `room`, `schedules`, `mcp`, `sessions`, `questions`, `models`, `subagents`, `terminal`, `web`, `notes`, `editor`, `settings`) and `@asterism-plugins/browser` retain layout fidelity, truncation, container breakpoints, and Radix portal styling.
