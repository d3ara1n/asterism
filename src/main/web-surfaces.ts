import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { BrowserWindow, screen, session, sharedTexture, type ProxyConfig, type WebFrameMain } from "electron";
import type { Json } from "@asterism-app/sdk/contracts";
import type {
  WebSurfaceEditCommand,
  WebSurfaceEvent,
  WebSurfaceKeyInput,
  WebSurfaceMouseInput,
  WebSurfaceNavigateOptions,
  WebSurfaceReloadOptions,
  WebSurfaceScreenshotOptions,
  WebSurfaceStreamingOptions,
  WebSurfaceViewport,
} from "@asterism-app/sdk/runtime";
import {
  mapElectronCursorToCss,
  type WebSurfaceAction,
  type WebSurfaceEventMessage,
  type WebSurfaceRequestMessage,
  type WebSurfaceResponseMessage,
} from "@asterism-app/runtime/shared/web-surfaces.ts";

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 720;
const DEFAULT_FRAME_RATE = 60;
const SCREENCAST_QUALITY = 80;
const NAVIGATE_TIMEOUT_MS = 30_000;

interface ManagedSurface {
  readonly id: string;
  readonly window: BrowserWindow;
  width: number;
  height: number;
  dpr: number;
  streamingDesktop: boolean;
  streamingEncoded: boolean;
  pendingScreenshots: number;
  sendingTexture: boolean;
  debuggerAttached: boolean;
  screencastActive: boolean;
  closed: boolean;
}

/**
 * Electron main-process host for generic offscreen web surfaces.
 * Uses GPU SharedTexture zero-copy delivery to the desktop renderer (`LiveSurface`),
 * optional encoded screencast fallback for Web Access viewers, strict web isolation,
 * inherited application proxy settings, and standard CDP via `webContents.debugger`.
 */
export class WebSurfaceHost {
  private readonly surfaces = new Map<string, ManagedSurface>();
  private readonly configuredPartitions = new Set<string>();
  private readonly getTargetFrame: () => WebFrameMain | null;
  private readonly getProxyConfig: () => ProxyConfig | null;
  private readonly emitEvent: (message: WebSurfaceEventMessage) => void;

  constructor(options: {
    getTargetFrame: () => WebFrameMain | null;
    getProxyConfig?: () => ProxyConfig | null;
    emitEvent: (message: WebSurfaceEventMessage) => void;
  }) {
    this.getTargetFrame = options.getTargetFrame;
    this.getProxyConfig = options.getProxyConfig ?? (() => null);
    this.emitEvent = options.emitEvent;
  }

  async handleRequest(request: WebSurfaceRequestMessage): Promise<WebSurfaceResponseMessage> {
    try {
      const value = await this.dispatch(request.action);
      return { kind: "web-surface.response", id: request.id, ok: true, value };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { kind: "web-surface.response", id: request.id, ok: false, error: message };
    }
  }

  async closeAll(): Promise<void> {
    const all = [...this.surfaces.values()];
    this.surfaces.clear();
    for (const surface of all) {
      this.destroySurface(surface, false);
    }
  }

  private async dispatch(action: WebSurfaceAction): Promise<unknown> {
    if (action.type === "create") {
      return this.createSurface(action.partition, action.options);
    }
    if (action.type === "clear-partition") {
      await this.clearPartition(action.partition);
      return null;
    }
    if (action.type === "partition-size") {
      return this.partitionSize(action.partition);
    }
    const surface = this.surfaces.get(action.surfaceId);
    if (!surface || surface.closed || surface.window.isDestroyed()) {
      throw new Error(`Web surface "${action.surfaceId}" is not available.`);
    }
    switch (action.type) {
      case "close":
        this.surfaces.delete(surface.id);
        this.destroySurface(surface, true);
        return null;
      case "navigate":
        await this.navigate(surface, action.url, action.options);
        return null;
      case "nav":
        await this.nav(surface, action.action, action.options);
        return null;
      case "viewport":
        await this.setViewport(surface, action.viewport);
        return null;
      case "streaming":
        await this.setStreaming(surface, action.active, action.options);
        return null;
      case "mouse":
        await this.sendMouse(surface, action.input);
        return null;
      case "key":
        await this.sendKey(surface, action.input);
        return null;
      case "edit":
        return this.performEdit(surface, action.command);
      case "cdp":
        return this.sendCdp(surface, action.method, action.params);
      case "screenshot":
        return this.captureScreenshot(surface, { fullPage: action.fullPage, clip: action.clip });
    }
  }

  private async ensurePartitionProxy(partition: string): Promise<void> {
    if (this.configuredPartitions.has(partition)) return;
    const proxy = this.getProxyConfig();
    if (!proxy) return;
    try {
      await session.fromPartition(partition).setProxy(proxy);
      this.configuredPartitions.add(partition);
    } catch (error) {
      console.error(`Failed to apply proxy configuration to web surface partition "${partition}".`, error);
    }
  }

  private async createSurface(
    partition: string,
    options?: { readonly url?: string; readonly viewport?: WebSurfaceViewport },
  ): Promise<{ id: string }> {
    await this.ensurePartitionProxy(partition);

    const id = randomUUID();
    const width = clampInt(options?.viewport?.width ?? DEFAULT_WIDTH, 200, 3840);
    const height = clampInt(options?.viewport?.height ?? DEFAULT_HEIGHT, 160, 2160);
    const defaultDpr = screen.getPrimaryDisplay()?.scaleFactor || 1;
    const dpr = clampDpr(options?.viewport?.dpr ?? defaultDpr);

    const win = new BrowserWindow({
      width,
      height,
      useContentSize: true,
      frame: false,
      show: false,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      enableLargerThanScreen: true,
      webPreferences: {
        partition,
        offscreen: { useSharedTexture: true, deviceScaleFactor: dpr },
        backgroundThrottling: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    });
    win.setContentSize(width, height);
    win.webContents.setFrameRate(DEFAULT_FRAME_RATE);
    // Avoid producing and discarding offscreen frames until streaming or a screenshot requests them.
    if (win.webContents.isPainting()) win.webContents.stopPainting();

    const surface: ManagedSurface = {
      id,
      window: win,
      width,
      height,
      dpr,
      streamingDesktop: false,
      streamingEncoded: false,
      pendingScreenshots: 0,
      sendingTexture: false,
      debuggerAttached: false,
      screencastActive: false,
      closed: false,
    };
    this.surfaces.set(id, surface);
    this.bindSurfaceEvents(surface);

    // Always bootstrap quickly on about:blank so debugger & streaming attach before remote navigation begins.
    await win.loadURL("about:blank").catch(() => {});
    this.ensureDebuggerAttached(surface);

    const initialUrl = options?.url?.trim();
    if (initialUrl && initialUrl !== "about:blank") {
      void this.navigate(surface, initialUrl).catch(() => {});
    }
    return { id };
  }

  private bindSurfaceEvents(surface: ManagedSurface): void {
    const wc = surface.window.webContents;

    wc.on("paint", event => {
      const tex = event.texture;
      if (!tex) return;
      if (surface.closed || !surface.streamingDesktop || surface.sendingTexture || tex.textureInfo.widgetType === "popup") {
        try { tex.release(); } catch { /* already released */ }
        return;
      }
      const targetFrame = this.getTargetFrame();
      if (!targetFrame || targetFrame.isDestroyed()) {
        try { tex.release(); } catch { /* already released */ }
        return;
      }
      const visible = tex.textureInfo.visibleRect;
      const frameWidth = visible && visible.width > 0
        ? Math.max(1, Math.round(visible.width / surface.dpr))
        : surface.width;
      const frameHeight = visible && visible.height > 0
        ? Math.max(1, Math.round(visible.height / surface.dpr))
        : surface.height;
      surface.sendingTexture = true;
      let imported: Electron.SharedTextureImported;
      try {
        imported = sharedTexture.importSharedTexture({
          textureInfo: tex.textureInfo,
          allReferencesReleased: () => {
            try { tex.release(); } catch { /* already released */ }
          },
        });
      } catch (error) {
        console.error("Failed to import shared texture for web surface.", error);
        try { tex.release(); } catch { /* ignore */ }
        surface.sendingTexture = false;
        return;
      }
      void sharedTexture.sendSharedTexture(
        { frame: targetFrame, importedSharedTexture: imported },
        surface.id,
        frameWidth,
        frameHeight,
      ).catch(error => {
        if (!surface.closed && !targetFrame.isDestroyed()) {
          console.error("Failed to send shared texture to renderer.", error);
        }
      }).finally(() => {
        try { imported.release(); } catch { /* already released */ }
        surface.sendingTexture = false;
      });
    });

    wc.on("cursor-changed", (_event, type) => {
      if (!surface.closed) {
        this.publish(surface.id, { kind: "cursor", cursor: mapElectronCursorToCss(type) });
      }
    });

    wc.on("did-navigate", (_event, url, httpResponseCode) => {
      const status = typeof httpResponseCode === "number" && httpResponseCode > 0 ? httpResponseCode : null;
      this.publishNavigation(surface, url, status);
    });
    wc.on("did-navigate-in-page", (_event, url) => this.publishNavigation(surface, url));
    wc.on("page-title-updated", (_event, title) => {
      if (!surface.closed) this.publish(surface.id, { kind: "title", title });
    });
    wc.on("did-start-loading", () => {
      if (!surface.closed) this.publish(surface.id, { kind: "loading", loading: true });
    });
    wc.on("dom-ready", () => {
      if (!surface.closed) {
        this.publishNavigation(surface, wc.getURL());
        if (surface.streamingDesktop) wc.invalidate();
      }
    });
    wc.on("did-finish-load", () => {
      if (!surface.closed) {
        this.publish(surface.id, { kind: "loading", loading: false });
        this.publishNavigation(surface, wc.getURL());
        if (surface.streamingDesktop) wc.invalidate();
      }
    });
    wc.on("did-stop-loading", () => {
      if (!surface.closed) {
        this.publish(surface.id, { kind: "loading", loading: false });
        this.publishNavigation(surface, wc.getURL());
      }
    });
    wc.on("did-fail-load", (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
      if (!surface.closed && isMainFrame && errorCode !== -3) {
        this.publish(surface.id, { kind: "loading", loading: false });
      }
    });

    wc.setWindowOpenHandler(({ url }) => {
      if (!surface.closed && url && url !== "about:blank") {
        this.publish(surface.id, { kind: "popup", url });
      }
      return { action: "deny" };
    });

    wc.on("destroyed", () => {
      if (this.surfaces.get(surface.id) === surface) {
        this.surfaces.delete(surface.id);
      }
      if (!surface.closed) {
        surface.closed = true;
        this.publish(surface.id, { kind: "closed" });
      }
    });
  }

  private ensureDebuggerAttached(surface: ManagedSurface): void {
    if (surface.debuggerAttached || surface.closed || surface.window.isDestroyed()) return;
    const dbg = surface.window.webContents.debugger;
    try {
      if (!dbg.isAttached()) dbg.attach("1.3");
      surface.debuggerAttached = true;
      dbg.on("message", (_event, method, params) => {
        if (surface.closed) return;
        if (method === "Page.screencastFrame" && params && typeof params === "object") {
          const payload = params as { data?: string; sessionId?: number; metadata?: { deviceWidth?: number; deviceHeight?: number } };
          if (typeof payload.sessionId === "number") {
            void dbg.sendCommand("Page.screencastFrameAck", { sessionId: payload.sessionId }).catch(() => {});
          }
          if (surface.streamingEncoded && typeof payload.data === "string") {
            const buf = Buffer.from(payload.data, "base64");
            const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
            this.publish(surface.id, {
              kind: "frame",
              data: bytes,
              width: payload.metadata?.deviceWidth || surface.width,
              height: payload.metadata?.deviceHeight || surface.height,
            });
          }
          return;
        }
        this.publish(surface.id, { kind: "cdp", method, params: (params ?? {}) as Json });
      });
      dbg.on("detach", () => {
        surface.debuggerAttached = false;
        surface.screencastActive = false;
      });
    } catch {
      /* Debugger attach may fail if webContents is closing. */
    }
  }

  private publishNavigation(surface: ManagedSurface, url: string, status?: number | null): void {
    if (surface.closed || surface.window.isDestroyed()) return;
    const history = surface.window.webContents.navigationHistory;
    this.publish(surface.id, {
      kind: "navigated",
      url,
      canGoBack: history.canGoBack(),
      canGoForward: history.canGoForward(),
      ...(status !== undefined ? { status } : {}),
    });
  }

  private publish(surfaceId: string, event: WebSurfaceEvent): void {
    try {
      this.emitEvent({ kind: "web-surface.event", surfaceId, event });
    } catch {
      /* Runtime process may have exited. */
    }
  }

  private async awaitNavigation(
    surface: ManagedSurface,
    options: WebSurfaceNavigateOptions | undefined,
    allowInPage: boolean,
    trigger: () => Promise<void> | void,
  ): Promise<void> {
    const wc = surface.window.webContents;
    const waitUntil = options?.waitUntil ?? "domcontentloaded";
    const timeoutMs = clampInt(options?.timeoutMs ?? NAVIGATE_TIMEOUT_MS, 500, 120_000);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        wc.off("dom-ready", onDomReady);
        wc.off("did-finish-load", onLoad);
        wc.off("did-navigate-in-page", onInPage);
        wc.off("did-fail-load", onFail);
        wc.off("destroyed", onDestroyed);
        if (error) reject(error);
        else resolve();
      };
      const onDomReady = () => {
        if (waitUntil === "domcontentloaded") done();
      };
      const onLoad = () => done();
      const onInPage = () => {
        if (allowInPage) done();
      };
      const onFail = (_e: Electron.Event, errorCode: number, errorDescription: string, _url: string, isMainFrame: boolean) => {
        if (!isMainFrame || errorCode === -3) return;
        done(new Error(errorDescription || `Navigation failed (${errorCode}).`));
      };
      const onDestroyed = () => done(new Error("Web surface closed during navigation."));
      const timer = setTimeout(() => done(new Error(`Navigation timed out after ${Math.round(timeoutMs / 1000)}s.`)), timeoutMs);

      wc.on("dom-ready", onDomReady);
      wc.on("did-finish-load", onLoad);
      wc.on("did-navigate-in-page", onInPage);
      wc.on("did-fail-load", onFail);
      wc.on("destroyed", onDestroyed);

      Promise.resolve().then(trigger).catch(err => {
        const code = (err as { code?: string } | null)?.code;
        if (code === "ERR_ABORTED") return;
        done(err instanceof Error ? err : new Error(String(err)));
      });
    });

    this.ensureDebuggerAttached(surface);
    this.publishNavigation(surface, wc.getURL());
    if (surface.streamingDesktop) wc.invalidate();
  }

  private async navigate(surface: ManagedSurface, url: string, options?: WebSurfaceNavigateOptions): Promise<void> {
    await this.awaitNavigation(surface, options, false, () => surface.window.loadURL(url));
  }

  private async nav(
    surface: ManagedSurface,
    action: "back" | "forward" | "reload" | "stop",
    options?: WebSurfaceReloadOptions,
  ): Promise<void> {
    const wc = surface.window.webContents;
    if (action === "stop") {
      wc.stop();
      return;
    }
    if (action === "back") {
      if (!wc.navigationHistory.canGoBack()) return;
      await this.awaitNavigation(surface, { timeoutMs: 15_000, ...options }, true, () => {
        wc.navigationHistory.goBack();
      });
      return;
    }
    if (action === "forward") {
      if (!wc.navigationHistory.canGoForward()) return;
      await this.awaitNavigation(surface, { timeoutMs: 15_000, ...options }, true, () => {
        wc.navigationHistory.goForward();
      });
      return;
    }
    await this.awaitNavigation(surface, options, false, () => {
      if (options?.ignoreCache) wc.reloadIgnoringCache();
      else wc.reload();
    });
  }

  private async setViewport(surface: ManagedSurface, viewport: WebSurfaceViewport): Promise<void> {
    const width = clampInt(viewport.width, 200, 3840);
    const height = clampInt(viewport.height, 160, 2160);
    const dpr = clampDpr(viewport.dpr ?? surface.dpr);
    const changed = width !== surface.width || height !== surface.height || dpr !== surface.dpr;
    surface.width = width;
    surface.height = height;
    surface.dpr = dpr;
    if (!changed) return;
    surface.window.setContentSize(width, height);
    if (surface.streamingDesktop) {
      surface.window.webContents.invalidate();
    }
    if (surface.streamingEncoded) {
      await this.syncEncodedScreencast(surface, true);
    }
  }

  private async setStreaming(surface: ManagedSurface, active: boolean, options?: WebSurfaceStreamingOptions): Promise<void> {
    const target = options?.target ?? "desktop";
    const wantDesktop = active && (target === "desktop" || target === "both");
    const wantEncoded = active && (target === "encoded" || target === "both");
    const frameRate = clampInt(options?.frameRate ?? DEFAULT_FRAME_RATE, 1, 120);

    surface.streamingDesktop = wantDesktop;
    surface.streamingEncoded = wantEncoded;

    const wc = surface.window.webContents;
    wc.setFrameRate(frameRate);
    this.syncPainting(surface, wantDesktop || wantEncoded);

    await this.syncEncodedScreencast(surface, false);
  }

  private syncPainting(surface: ManagedSurface, invalidate = false): void {
    if (surface.closed || surface.window.isDestroyed()) return;
    const wc = surface.window.webContents;
    const wantPainting = surface.streamingDesktop || surface.streamingEncoded || surface.pendingScreenshots > 0;
    if (wantPainting) {
      if (!wc.isPainting()) wc.startPainting();
      if (invalidate) wc.invalidate();
    } else if (wc.isPainting()) {
      wc.stopPainting();
    }
  }

  private async syncEncodedScreencast(surface: ManagedSurface, forceRestart: boolean): Promise<void> {
    this.ensureDebuggerAttached(surface);
    if (!surface.debuggerAttached) return;
    const dbg = surface.window.webContents.debugger;
    if (!surface.streamingEncoded) {
      if (surface.screencastActive) {
        surface.screencastActive = false;
        await dbg.sendCommand("Page.stopScreencast").catch(() => {});
      }
      return;
    }
    if (surface.screencastActive && !forceRestart) return;
    surface.screencastActive = true;
    await dbg.sendCommand("Page.stopScreencast").catch(() => {});
    await dbg.sendCommand("Page.startScreencast", {
      format: "jpeg",
      quality: SCREENCAST_QUALITY,
      maxWidth: clampInt(Math.round(surface.width * surface.dpr), 200, 4096),
      maxHeight: clampInt(Math.round(surface.height * surface.dpr), 160, 4096),
      everyNthFrame: 1,
    }).catch(() => {
      surface.screencastActive = false;
    });
  }

  private async sendMouse(surface: ManagedSurface, input: WebSurfaceMouseInput): Promise<void> {
    this.ensureDebuggerAttached(surface);
    const type =
      input.action === "move"
        ? "mouseMoved"
        : input.action === "down"
          ? "mousePressed"
          : input.action === "up"
            ? "mouseReleased"
            : "mouseWheel";
    await surface.window.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type,
      x: input.x,
      y: input.y,
      button: input.button ?? "none",
      buttons: input.buttons ?? 0,
      clickCount: input.clickCount ?? 1,
      deltaX: input.deltaX ?? 0,
      deltaY: input.deltaY ?? 0,
      modifiers: input.modifiers ?? 0,
    }).catch(() => {});
  }

  private async sendKey(surface: ManagedSurface, input: WebSurfaceKeyInput): Promise<void> {
    this.ensureDebuggerAttached(surface);
    const dbg = surface.window.webContents.debugger;
    if (input.action === "insert") {
      if (input.text) {
        await dbg.sendCommand("Input.insertText", { text: input.text }).catch(() => {});
      }
      return;
    }

    // Execute explicit editing commands directly on WebContents rather than bubbling Meta chords through AppKit menus.
    if (input.action === "down" && input.commands?.length) {
      for (const cmd of input.commands) {
        if (cmd === "selectAll" || cmd === "undo" || cmd === "redo" || cmd === "copy" || cmd === "cut" || cmd === "paste") {
          await this.performEdit(surface, cmd);
        }
      }
      return;
    }

    // Never forward bare Meta or raw Meta-modified chords into an in-process Electron BrowserWindow:
    // on macOS, unhandled Meta events bubble into Cocoa's default application menu (About/Fullscreen/Quit).
    const modifiers = input.modifiers ?? 0;
    if (input.key === "Meta" || input.key === "OS" || (modifiers & 4) !== 0) {
      return;
    }

    const type = input.action === "down" ? "keyDown" : "keyUp";
    await dbg.sendCommand("Input.dispatchKeyEvent", {
      type,
      key: input.key,
      code: input.code,
      text: input.action === "down" ? input.text : undefined,
      unmodifiedText: input.action === "down" ? input.text : undefined,
      windowsVirtualKeyCode: input.keyCode,
      modifiers,
    }).catch(() => {});
  }

  private async performEdit(surface: ManagedSurface, command: WebSurfaceEditCommand): Promise<string | void> {
    const wc = surface.window.webContents;
    if (command === "copy" || command === "cut") {
      const selected: unknown = await wc.executeJavaScript(`(() => {
        const el = document.activeElement;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
          const start = el.selectionStart ?? 0;
          const end = el.selectionEnd ?? 0;
          if (end > start) {
            const text = el.value.slice(start, end);
            if (${command === "cut" ? "true" : "false"} && !el.disabled && !el.readOnly) {
              el.setRangeText("", start, end, "start");
              el.dispatchEvent(new Event("input", { bubbles: true }));
            }
            return text;
          }
        }
        const sel = window.getSelection();
        return sel ? sel.toString() : "";
      })()`, true).catch(() => "");
      if (command === "cut") wc.cut();
      else wc.copy();
      return typeof selected === "string" ? selected : "";
    }
    if (command === "paste") { wc.paste(); return; }
    if (command === "selectAll") { wc.selectAll(); return; }
    if (command === "undo") { wc.undo(); return; }
    if (command === "redo") { wc.redo(); return; }
  }

  private async sendCdp(surface: ManagedSurface, method: string, params?: Record<string, Json>): Promise<Json> {
    this.ensureDebuggerAttached(surface);
    const result: unknown = await surface.window.webContents.debugger.sendCommand(method, params ?? {});
    return (result ?? null) as Json;
  }

  private async captureScreenshot(surface: ManagedSurface, options?: WebSurfaceScreenshotOptions): Promise<Uint8Array> {
    this.ensureDebuggerAttached(surface);
    const clip = options?.clip;
    const wasPainting = surface.window.webContents.isPainting();
    surface.pendingScreenshots++;
    if (!wasPainting) this.syncPainting(surface, true);
    try {
      const result = await surface.window.webContents.debugger.sendCommand("Page.captureScreenshot", {
        format: "png",
        ...(clip
          ? {
              clip: {
                x: Math.max(0, clip.x),
                y: Math.max(0, clip.y),
                width: Math.max(1, clip.width),
                height: Math.max(1, clip.height),
                scale: clip.scale ?? 1,
              },
            }
          : options?.fullPage
            ? { captureBeyondViewport: true }
            : {}),
      }) as { data?: string };
      const buf = Buffer.from(result?.data ?? "", "base64");
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } finally {
      surface.pendingScreenshots = Math.max(0, surface.pendingScreenshots - 1);
      if (surface.pendingScreenshots === 0 && !surface.streamingDesktop && !surface.streamingEncoded) {
        this.syncPainting(surface);
      }
    }
  }

  private async clearPartition(partition: string): Promise<void> {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
  }

  private async partitionSize(partition: string): Promise<number> {
    const storagePath = session.fromPartition(partition).getStoragePath();
    if (!storagePath) return 0;
    return directorySize(storagePath);
  }

  private destroySurface(surface: ManagedSurface, notify: boolean): void {
    if (surface.closed) return;
    surface.closed = true;
    surface.streamingDesktop = false;
    surface.streamingEncoded = false;
    if (!surface.window.isDestroyed()) {
      try {
        if (surface.debuggerAttached && surface.window.webContents.debugger.isAttached()) {
          surface.window.webContents.debugger.detach();
        }
      } catch { /* ignore */ }
      try { surface.window.destroy(); } catch { /* ignore */ }
    }
    if (notify) {
      this.publish(surface.id, { kind: "closed" });
    }
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampDpr(value: number): number {
  return Math.max(1, Math.min(3, Number.isFinite(value) ? value : 1));
}

async function directorySize(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) total += await directorySize(full);
      else if (entry.isFile()) {
        const info = await stat(full).catch(() => null);
        if (info) total += info.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}
