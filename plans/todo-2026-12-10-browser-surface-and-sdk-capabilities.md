# Browser resource surface evolution and generic SDK capabilities

Filed: 2026-12-10. Stages 1–3 and Stage 4 built-in Browser promotion (`packages/builtin/src/browser/`, host-only `WebSurfaces` + `LiveSurface` with `@asterism-plugins/browser` removed) are complete; only the optional review of harmonizing legacy host-backed SDK contracts (such as `terminal`) remains deferred.

## Context

Earlier native embedding experiments ([ref-2026-11-18-electron-browser-embedding.md](ref-2026-11-18-electron-browser-embedding.md)) established that overlaying a native `WebContentsView` onto the React Flow canvas or Weave islands conflicts with canvas zoom, DOM clipping, island animations, dimming, and overlay menus.

Stage 1 validated the pure-DOM companion plugin path in `@asterism-plugins/browser` without touching the host or SDK:

- **Tier 2 hardware video streaming**: Playwright `--headless=new` with an allowlisted MV3 capture extension (`chrome.tabCapture` → hardware `VideoEncoder` `avc1.640033` → loopback binary WebSocket → binary `ObjectChannel` → hardware `VideoDecoder` → `VideoFrame` on `<canvas>`). Manual GUI testing confirmed smooth high-FPS interaction and native-like visual sharpness.
- **Tier 1 fallback**: Pipelined, adaptive-quality CDP `Page.startScreencast` decoded with `ImageDecoder` / `createImageBitmap` when WebCodecs or extension loading is unavailable.
- **Native-feel input**: Dynamic CSS cursor sync, `PointerEvent` + pointer capture, non-passive `rAF`-coalesced wheel forwarding, clipboard/edit shortcut bridging, IME anchor tracking, and removal of the user-facing default viewport setting (using an internal `1280×720` fallback only when no view is mounted).

The goal of the companion plugin is to prove third-party plugin boundaries and browser resource ergonomics before promoting Browser into `packages/builtin`. Breaking SDK contract changes (including harmonizing existing host-backed capabilities such as terminal contracts) are acceptable to keep the SDK clean; no compatibility shims or settings migration are required.

## Stage 2 & Stage 3 status (completed 2026-12-10)

- **Stage 2 prototype verified**: Confirmed `electron@45.6.1` `offscreen: { useSharedTexture: true }` → `sharedTexture.importSharedTexture` / `sendSharedTexture` → sandboxed preload `window.postMessage([VideoFrame])` → `<canvas>` runs at 60fps with zero-copy GPU frames, native `cursor-changed`, and `webContents.debugger` CDP.
- **Stage 3 generic SDK & host capabilities implemented**:
  - Added `LiveSurfaceServices` and `capabilities.liveSurface` to `RendererApplicationServices` (`@asterism-app/sdk/renderer`), backed by `src/preload/index.ts` and `src/renderer/live-surface.ts` (with latest-frame caching to avoid static-page mount races and multi-subscriber cloning).
  - Added `WebSurfaceServices` (`plugin.webSurfaces`) to `@asterism-app/sdk/runtime`, backed by `src/main/web-surfaces.ts` (strictly isolated offscreen `BrowserWindow`s inheriting `ApplicationNetwork.proxyConfig()`, non-blocking `dom-ready` navigation, native cursor mapping, safe macOS `Meta`-key isolation, encoded screencast fallback for Web Access, and raw CDP via `webContents.debugger`) and `src/runtime/web-surfaces-client.ts`.
- **Companion plugin wired**: `@asterism-plugins/browser` now prefers Tier 3 host `WebSurfaces` + `LiveSurface` on desktop (zero extra Chromium download) and automatically falls back to Tier 2 WebCodecs / Tier 1 pipelined screencast on Web Access or custom external browser binaries. Manual desktop GUI acceptance passed.

## Stage 4 status (2026-12-14)

- **Built-in promotion completed**: Browser now ships inside `packages/builtin/src/browser/` as `asterism.builtin/browser` consuming only public `@asterism-app/sdk` (`plugin.webSurfaces` + `LiveSurface`) and `@asterism-app/builtin-api` contracts, with zero `playwright-core` or external Chromium dependencies. Desktop renders via zero-copy GPU `LiveSurface` and Web Access falls back automatically to host-encoded `Page.startScreencast`. `@asterism-plugins/browser` has been removed from `asterism-plugins`.
- **Remaining optional follow-up**: Review whether existing host-backed SDK contracts (such as `terminal` sessions/channels) should be harmonized with the newer capability conventions before stabilizing the next major SDK line.

## Acceptance

- **Stage 2**: Prototype runs continuously across canvas zoom, Weave island dimming/overlays, resize, and sleep/wake with no texture-pool exhaustion, black frames, or crashes on macOS (and any other target desktop platform).
- **Stage 3**: Both a browser plugin and a non-browser consumer (or test harness) can use `LiveSurface` without importing Electron or knowing the underlying texture mechanism; Web Access cleanly detects absence of `LiveSurface` and runs over the encoded stream.
- **Stage 4**: Built-in Browser starts with zero external Chromium download on desktop, matches native rendering sharpness and input fidelity, preserves full Agent tooling (`read`, `see`, `wait`, `browser_navigate`, `browser_act`, `browser_eval`), and passes typecheck, unit tests, and manual GUI acceptance on desktop and Web Access.
