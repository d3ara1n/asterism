# Major dependency upgrades

Filed on 2026-12-05. Status: `undici` (`8.14.1`), `motion` (`15.0.1`), and `pnpm` (`12.26.0`) completed on 2026-12-05; only `@xyflow/react` remains deferred while waiting on an upstream `@tisoap/react-flow-smart-edge` v13 release.

## Completed

- [x] `undici` (`7.30.1` -> `8.14.1`) — upgraded with `engines.node` bumped to `>=22.19.0`. Verified `Agent`/`ProxyAgent` default to `allowH2: true` with `preferH2: false` (ALPN `['http/1.1', 'h2']`) and `Socks5ProxyAgent` stays HTTP/1.1; passed `typecheck`, network/model unit tests, build, and manual acceptance.
- [x] `motion` (`14.7.1` -> `15.0.1`) — upgraded root dependency and `packages/builtin` `peerDependencies`. Confirmed no `motion.*` SVG animations or synchronous test assertions affected; passed `typecheck`, build, `test:plugins`, and manual acceptance.
- [x] `pnpm` (`10.34.9` -> `12.26.0`) — switched the bundled plugin installer to launch the unpacked `@pnpm/exe.<platform>-<arch>` native binary directly without bundling the `pnpm` JS wrapper, updated `--ignore-scripts=false` to `--no-ignore-scripts`, and added pnpm 10 record (`lockfileVersion: '9.0'`) reinstall coverage. Passed `typecheck`, `npm test`, `test:plugins` (real ASAR launch), `test:plugin-install`, local macOS `npm run package` + `codesign --verify --deep --strict`, and dev plugin verification. Acceptance caveat: Windows (`x64`) and Linux (`x64`) native runner packaging will be verified on the next CI/release build.

## 1. `@xyflow/react` (12 -> 13)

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
