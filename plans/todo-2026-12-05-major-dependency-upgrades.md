# Major dependency upgrades

Filed on 2026-12-05. Status: `undici` (`8.14.1`) and `motion` (`15.0.1`) completed and accepted on 2026-12-05; two major upgrades remain (`pnpm` and `@xyflow/react`). Track them separately so each breaking boundary can be adapted and verified in isolation instead of letting them accumulate as long-term technical debt.

## Remaining order

1. `pnpm` (`10.34.9` -> `12.x`) — actionable now, but requires native-binary packaging and launcher updates; accept via the automated and packaged gates below.
2. `@xyflow/react` (`12.12.0` -> `13.x`) — blocked upstream until `@tisoap/react-flow-smart-edge` drops its top-level `useStore` import for v13 compatibility.

## Completed

- [x] `undici` (`7.30.1` -> `8.14.1`) — upgraded with `engines.node` bumped to `>=22.19.0`. Verified `Agent`/`ProxyAgent` default to `allowH2: true` with `preferH2: false` (ALPN `['http/1.1', 'h2']`) and `Socks5ProxyAgent` stays HTTP/1.1; passed `typecheck`, network/model unit tests, build, and manual acceptance.
- [x] `motion` (`14.7.1` -> `15.0.1`) — upgraded root dependency and `packages/builtin` `peerDependencies`. Confirmed no `motion.*` SVG animations or synchronous test assertions affected; passed `typecheck`, build, `test:plugins`, and manual acceptance.

## 1. `pnpm` (10 -> 12)

### Motivation

Keep the bundled plugin installer on a supported pnpm major line and adopt the Rust-based v12 installation engine.

### Adaptation tasks

- [ ] Adapt `src/plugins/npm-launcher.ts`, `src/plugins/npm-process.ts`, and `scripts/release-layout.ts` for pnpm 12's native executable layout (`@pnpm/exe.<platform>-<arch>` optionalDependencies, ~46 MB unpacked on darwin-arm64 vs ~22 MB for pnpm 10 JS; ~29 MB net package size increase). Ensure the runtime launches the unpacked platform binary directly without falling back to network downloads or requiring system Node/npm.
- [ ] Audit `pnpm-workspace.yaml` generation and parsing in `src/plugins/npm-installation.ts`, `src/plugins/npm-records.ts`, and their tests against pnpm 12 strict workspace schema validation (`allowBuilds`, `strictDepBuilds`, lockfile format, and `ERR_PNPM_IGNORED_BUILDS` behavior).
- [ ] Add an integration test case verifying existing user plugin installations upgraded from pnpm 10 records (`pnpm-lock.yaml` v9 + `pnpm-workspace.yaml`) can still reinstall (`--frozen-lockfile`) and update cleanly.

### Validation and acceptance

- [ ] Isolated end-to-end installer check: run `npm run test:plugin-install` (`src/plugins/npm-installation.integration.test.ts`) with no system `node`/`npm`/`pnpm` on `PATH`, covering preview, `ERR_PNPM_IGNORED_BUILDS` approval gating, approved build execution, and pnpm 10 record compatibility.
- [ ] Real ASAR offline launch check: run `npm run test:plugins` (`scripts/plugin-runtime.integration.test.ts`), confirming `app.asar` + `app.asar.unpacked` executes the bundled native `@pnpm/exe.*` binary with `PATH=""` and no network fallback.
- [ ] Local macOS package and signature check: run `npm run package` (`afterPack` / `verifyPackagedPlugins`), run `codesign --verify --deep --strict out/mac-arm64/Asterism.app`, confirm only the host platform's `@pnpm/exe.*` is unpacked, and manually preview/install/uninstall a real npm plugin from the packaged app.
- [ ] Cross-platform CI check: verify Windows (`x64`) and Linux (`x64`) native runner builds in `.github/workflows/release.yml` pass `afterPack` and produce valid distributables.

## 2. `@xyflow/react` (12 -> 13)

### Motivation

React Flow 13 splits the monolithic internal store into fine-grained stores (`useNodesStore`, `useEdgesStore`, `useViewportStore`, `useSelectionStore`, etc.), adds per-item selectors (`useNode`, `useEdge`), ships React Compiler output, and wraps default styles in `@layer xyflow`. This reduces unnecessary rerenders when dragging, resizing, or panning dense workbenches.

### Current blocker

- `@tisoap/react-flow-smart-edge` `5.0.1` (latest as of 2026-12-05) declares `peerDependencies: { "@xyflow/react": ">=12" }`, but its single entry bundle (`dist/index.mjs`, with no subpath exports) has a top-level named import of `useStore` (used inside `SmartFloatingConnectionLine`). `@xyflow/react@13.0.3` removed `useStore`, which breaks ESM/Vite bundling. Wait for an upstream `@tisoap/react-flow-smart-edge` release compatible with v13 before starting this migration.

### Adaptation tasks

- [ ] Replace removed `applyNodeChanges` and `applyEdgeChanges` usage in `src/renderer/features/workbench/Workbench.tsx` with the v13 `NodeChangeset` / `EdgeChangeset` API.
- [ ] Migrate `useStore` in `src/renderer/features/workbench/canvas.ts` to the specialized v13 store hooks (using `useShallow` where multi-field selection is needed instead of inline equality functions).
- [ ] Audit `fitView` / `fitBounds` padding behavior (v13 changes default padding to `5%` and interprets unitless numbers as pixels) and drag threshold options (`paneDragThreshold`).
- [ ] Verify `.react-flow` cursor and layout overrides in `src/renderer/styles.css` against v13's `@layer xyflow` and default system color mode.
- [ ] Verify runtime compatibility with the updated `@tisoap/react-flow-smart-edge` release.

### Validation

- [ ] Run `npm run typecheck`, focused workbench tests, and `npm run build`.
- [ ] Manually accept canvas panning, zooming, box selection, node dragging/resizing, link creation, smart-edge routing, and light/dark appearance switching.
