# Major dependency upgrades

Filed on 2026-12-05. Status: deferred after completing the non-major dependency refresh. Track these four major upgrades separately so each breaking boundary can be adapted and verified in isolation instead of letting them accumulate as long-term technical debt.

## Suggested order

1. `@xyflow/react` (`12.12.0` -> `13.x`) — highest user-facing canvas performance value; isolated to workbench renderer files.
2. `undici` (`7.30.1` -> `8.x`) — small code surface, but default HTTP/2 changes live network and proxy behavior.
3. `motion` (`14.7.1` -> `15.x`) — wait for initial `15.x` patch stabilization; shared with plugins via host module sharing.
4. `pnpm` (`10.34.9` -> `12.x`) — affects bundled ASAR packaging, workspace manifest validation, and plugin installation.

## 1. `@xyflow/react` (12 -> 13)

### Motivation

React Flow 13 splits the monolithic internal store into fine-grained stores (`useNodesStore`, `useEdgesStore`, `useViewportStore`, `useSelectionStore`, etc.), adds per-item selectors (`useNode`, `useEdge`), ships React Compiler output, and wraps default styles in `@layer xyflow`. This reduces unnecessary rerenders when dragging, resizing, or panning dense workbenches.

### Adaptation tasks

- [ ] Replace removed `applyNodeChanges` and `applyEdgeChanges` usage in `src/renderer/features/workbench/Workbench.tsx` with the v13 change-handling API.
- [ ] Migrate `useStore` in `src/renderer/features/workbench/canvas.ts` to the specialized v13 store hooks (using `useShallow` where multi-field selection is needed instead of inline equality functions).
- [ ] Audit `fitView` / `fitBounds` padding behavior (v13 changes default padding to `5%` and interprets unitless numbers as pixels) and drag threshold options (`paneDragThreshold`).
- [ ] Verify `.react-flow` cursor and layout overrides in `src/renderer/styles.css` against v13's `@layer xyflow` and default system color mode.
- [ ] Verify runtime compatibility with `@tisoap/react-flow-smart-edge` (`peerDependencies` allows `>=12`, but edge routing should be tested against v13 internals).

### Validation

- [ ] Run `npm run typecheck`, focused workbench tests, and `npm run build`.
- [ ] Manually accept canvas panning, zooming, box selection, node dragging/resizing, link creation, smart-edge routing, and light/dark appearance switching.

## 2. `undici` (7 -> 8)

### Motivation

Undici 8 drops legacy v1 dispatcher wrapper overhead and aligns with Node 22.19+ / modern HTTP transport features, including default HTTP/2 support (`allowH2: true`).

### Adaptation tasks

- [ ] Audit `src/runtime/network.ts` (`createProxyAgent`, `createNetworkDispatcher`, `Socks5ProxyAgent`) and tests (`src/runtime/network.test.ts`, `src/runtime/proxy-agent.test.ts`) for v8 dispatcher and `MockAgent` changes. Note that `network.ts` already calls the v2 `handler.onResponseError` hook.
- [ ] Evaluate whether `allowH2` should remain enabled by default or be configurable/disabled for `Agent`, `ProxyAgent`, and `Socks5ProxyAgent`, since some third-party LLM relays and local HTTP/SOCKS5 proxies mishandle HTTP/2 upgrades or long-lived SSE streams.
- [ ] Check for any non-native `Blob` / `FormData` assumptions across runtime network and model upload paths.

### Validation

- [ ] Run `npm run typecheck`, `src/runtime/network.test.ts`, `src/runtime/proxy-agent.test.ts`, and `src/model/ai-sdk.test.ts`.
- [ ] Manually test direct connections, HTTP proxy, and SOCKS5 proxy against real streaming model endpoints and web fetch tools.

## 3. `motion` (14 -> 15)

### Motivation

Stay current with React 19 animation improvements and avoid multi-major jump drift across 40+ renderer and built-in call sites.

### Conditions and adaptation tasks

- [ ] Wait for `15.x` patch releases to settle and review the upstream `15.0.0` changelog for breaking API or `MotionConfig` / `AnimatePresence` / `useIsPresent` changes.
- [ ] Audit `src/renderer/modules/shared-modules.ts` (which exposes `motion/react` to plugins) and `packages/builtin/package.json` `peerDependencies` (`motion`), assessing compatibility with installed third-party plugins.
- [ ] Check all `motion/react` and `motion` (`cubicBezier` in `Workbench.tsx`) imports across `src/` and `packages/builtin/`.

### Validation

- [ ] Run `npm run typecheck`, `npm run build`, and `npm run test:plugins`.
- [ ] Manually accept conversation timeline entrance/exit animations, folding transitions, disclosure ripples, dock/weave transitions, and reduced-motion behavior.

## 4. `pnpm` (10 -> 12)

### Motivation

Keep the bundled plugin installer on a supported pnpm major line and benefit from v12's faster installation engine.

### Adaptation tasks

- [ ] Inspect pnpm 12 package layout and verify whether `src/plugins/npm-launcher.ts` (`bin/pnpm.cjs`), Electron ASAR unpacking (`electron-builder.config.ts`), and cross-platform packaging (macOS/Windows/Linux, including any native/Rust binaries shipped by pnpm 12) remain compatible without requiring a system Node or npm.
- [ ] Audit `pnpm-workspace.yaml` generation and parsing in `src/plugins/npm-installation.ts`, `src/plugins/npm-records.ts`, and their tests against pnpm 11/12 strict workspace schema validation (`allowBuilds`, `strictDepBuilds`, lockfile format).
- [ ] Verify existing user plugin installations upgraded from pnpm 10 lockfiles can still preview, install, approve scripts, and update cleanly.

### Validation

- [ ] Run `npm run typecheck`, `npm test`, `npm run test:plugins`, and `npm run test:plugin-install`.
- [ ] Manually verify installing, updating, and running native-script approval for a plugin in a packaged desktop build.
