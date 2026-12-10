# Browser resource surface evolution and generic SDK capabilities

Filed: 2026-12-10. Stage 1 is complete and validated in `@asterism-plugins/browser`; Stages 2–4 are deferred.

## Context

Earlier native embedding experiments ([ref-2026-11-18-electron-browser-embedding.md](ref-2026-11-18-electron-browser-embedding.md)) established that overlaying a native `WebContentsView` onto the React Flow canvas or Weave islands conflicts with canvas zoom, DOM clipping, island animations, dimming, and overlay menus.

Stage 1 validated the pure-DOM companion plugin path in `@asterism-plugins/browser` without touching the host or SDK:

- **Tier 2 hardware video streaming**: Playwright `--headless=new` with an allowlisted MV3 capture extension (`chrome.tabCapture` → hardware `VideoEncoder` `avc1.640033` → loopback binary WebSocket → binary `ObjectChannel` → hardware `VideoDecoder` → `VideoFrame` on `<canvas>`). Manual GUI testing confirmed smooth high-FPS interaction and native-like visual sharpness.
- **Tier 1 fallback**: Pipelined, adaptive-quality CDP `Page.startScreencast` decoded with `ImageDecoder` / `createImageBitmap` when WebCodecs or extension loading is unavailable.
- **Native-feel input**: Dynamic CSS cursor sync, `PointerEvent` + pointer capture, non-passive `rAF`-coalesced wheel forwarding, clipboard/edit shortcut bridging, IME anchor tracking, and removal of the user-facing default viewport setting (using an internal `1280×720` fallback only when no view is mounted).

The goal of the companion plugin is to prove third-party plugin boundaries and browser resource ergonomics before promoting Browser into `packages/builtin`. Breaking SDK contract changes (including harmonizing existing host-backed capabilities such as terminal contracts) are acceptable to keep the SDK clean; no compatibility shims or settings migration are required.

## Stage 2: Narrow Electron OSR + SharedTexture prototype

Before committing new SDK contracts, verify Electron's offscreen shared-texture pipeline (`electron@45.6.1`, where `sharedTexture` is still marked `@experimental`) in one focused desktop prototype:

- Create an offscreen `WebContents` (`offscreen: { useSharedTexture: true }`) in the main process, import each `paint` frame with `sharedTexture.importSharedTexture`, send it to the renderer via `sharedTexture.sendSharedTexture`, and draw `importedSharedTexture.getVideoFrame()` directly onto `<canvas>` with immediate `videoFrame.close()` and `release()`.
- Verify zero-copy frame rate, pixel-exact text crispness, and memory/texture-pool stability under:
  - React Flow canvas zoom/pan and rounded card clipping;
  - Weave island open/close transitions, dimming/opacity changes, and floating menus/dialogs;
  - Multi-monitor DPR changes, rapid container resizes, and system sleep/wake cycles.
- Verify native `webContents.on("cursor-changed")`, trackpad wheel input, CJK IME composition, clipboard commands, and attaching `webContents.debugger` (CDP) for DOM snapshots, screenshots, console, and network capture.

## Stage 3: Generic SDK capabilities (no browser-specific hooks)

Keep host capabilities independent of the Agent paradigm and reusable by future plugins (remote desktop/VNC, mobile screen mirroring, local 3D/CAD viewports, dev-server/Storybook previews, embedded web micro-apps):

- **Renderer capability — `LiveSurface`**:
  - Advertise availability through `RendererApplicationServices.capabilities` (true on desktop Electron when supported, false in Web Access).
  - Allow any renderer plugin view to subscribe to a host-issued `surfaceId` and receive standard `VideoFrame` objects directly, encapsulating Electron's `sharedTexture` receiver completely inside the host.
- **Runtime capability — `WebSurfaces` (optional host service)**:
  - Model alongside `plugin.shell`, `plugin.terminal`, and `plugin.mcp`: the host provides isolated offscreen web engine primitives; plugins own resource schemas, Agent tools, views, and persistence policy.
  - Expose only four domain-neutral primitives:
    1. Isolated page lifecycle scoped by profile/partition with logical viewport and DPR control;
    2. Automatic frame binding to `LiveSurface` on desktop, with encoded-frame fallback for Web Access;
    3. Input forwarding (`sendInputEvent`, edit/clipboard commands) and native UI signals (`cursor-changed`, focus/IME anchor);
    4. Standard CDP transport (`webContents.debugger`) so upper-layer automation and diagnostics stay driver-agnostic.
- **Contract cleanup**:
  - Where existing host-backed SDK contracts (such as terminal sessions/channels) diverge from the newer capability/surface conventions, perform clean breaking updates directly rather than maintaining parallel legacy patterns.

## Stage 4: Tiered backend selection and promotion to `packages/builtin`

- Add a `HostOsrDriver` behind the browser plugin's driver boundary (`driver.ts`):
  - **Desktop with `WebSurfaces` + `LiveSurface` available**: prefer Tier 3 zero-copy GPU textures (zero extra Chromium download, pixel-exact native rendering, native cursor events).
  - **Web Access, headless hosts, or custom external Chromium**: fall back automatically to Tier 2 (Playwright + hardware WebCodecs stream) and Tier 1 (pipelined Screencast).
- Once verified across desktop and Web Access, move `@asterism-plugins/browser` into `packages/builtin` consuming only the public SDK contracts, with no special host lifecycle or coupling.

## Acceptance

- **Stage 2**: Prototype runs continuously across canvas zoom, Weave island dimming/overlays, resize, and sleep/wake with no texture-pool exhaustion, black frames, or crashes on macOS (and any other target desktop platform).
- **Stage 3**: Both a browser plugin and a non-browser consumer (or test harness) can use `LiveSurface` without importing Electron or knowing the underlying texture mechanism; Web Access cleanly detects absence of `LiveSurface` and runs over the encoded stream.
- **Stage 4**: Built-in Browser starts with zero external Chromium download on desktop, matches native rendering sharpness and input fidelity, preserves full Agent tooling (`read`, `see`, `wait`, `browser_navigate`, `browser_act`, `browser_eval`), and passes typecheck, unit tests, and manual GUI acceptance on desktop and Web Access.
