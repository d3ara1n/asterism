# Major dependency upgrades

Filed on 2026-12-05. Implementation completed on 2026-12-12. React Flow interaction and appearance await manual acceptance.

## Completed

- [x] `undici` (`7.30.1` -> `8.14.1`) — upgraded with `engines.node` bumped to `>=22.19.0`. Verified `Agent`/`ProxyAgent` default to `allowH2: true` with `preferH2: false` (ALPN `['http/1.1', 'h2']`) and `Socks5ProxyAgent` stays HTTP/1.1; passed `typecheck`, network/model unit tests, build, and manual acceptance.
- [x] `motion` (`14.7.1` -> `15.0.1`) — upgraded root dependency and `packages/builtin` `peerDependencies`. Confirmed no `motion.*` SVG animations or synchronous test assertions affected; passed `typecheck`, build, `test:plugins`, and manual acceptance.
- [x] `pnpm` (`10.34.9` -> `12.26.0`) — switched the bundled plugin installer to launch the unpacked `@pnpm/exe.<platform>-<arch>` native binary directly without bundling the `pnpm` JS wrapper, updated `--ignore-scripts=false` to `--no-ignore-scripts`, and added pnpm 10 record (`lockfileVersion: '9.0'`) reinstall coverage. Passed `typecheck`, `npm test`, `test:plugins` (real ASAR launch), `test:plugin-install`, local macOS `npm run package` + `codesign --verify --deep --strict`, and dev plugin verification. Acceptance caveat: Windows (`x64`) and Linux (`x64`) native runner packaging will be verified on the next CI/release build.

## 1. `@xyflow/react` (12 -> 13)

### Motivation

React Flow 13 splits the monolithic internal store into fine-grained stores (`useNodesStore`, `useEdgesStore`, `useViewportStore`, `useSelectionStore`, etc.), adds per-item selectors (`useNode`, `useEdge`), ships React Compiler output, and wraps default styles in `@layer xyflow`. This reduces unnecessary rerenders when dragging, resizing, or panning dense workbenches.

### Smart Edge compatibility

`@tisoap/react-flow-smart-edge@5.0.1` declares `@xyflow/react >=12`, but its ESM entry imports the removed `useStore` hook. The source map identifies the only consumer as `SmartEdge/ControlPoint.tsx`, which reads `domNode`. The npm patch switches that import to `useOptionsStore`. Remove the patch when upgrading to an upstream version with native v13 support.

### Adaptation tasks

- [x] Upgrade to `@xyflow/react@13.1.0` and use changesets and scoped store selectors. Separate topology, measured geometry, selection, and content; preserve unchanged node identities and reuse sampled curves.
- [x] Preserve the proportional viewport margin with percentage padding, use the default one-pixel pane drag threshold, and adapt cursor, stacking and color mode handling.
- [x] Use npm `12.2.3` in root CI and release jobs for native patches and lockfile v4.

### Validation

- [x] Passed `npm run typecheck`, 45 workbench tests, and `npm run build`. An isolated `npm ci --ignore-scripts` restored the patch and both Smart Edge ESM imports loaded. Remote CI and release jobs were not run.
- [ ] Manually accept canvas panning, zooming, box selection, node dragging/resizing, link creation, smart-edge routing, and light/dark appearance switching.
