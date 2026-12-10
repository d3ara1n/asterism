import type { Json } from "./json.ts";

/** Logical viewport geometry for a host-managed offscreen web surface. */
export interface WebSurfaceViewport {
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
}

export interface WebSurfaceMouseInput {
  readonly action: "move" | "down" | "up" | "wheel";
  readonly x: number;
  readonly y: number;
  readonly button?: "left" | "middle" | "right";
  readonly buttons?: number;
  readonly clickCount?: number;
  readonly deltaX?: number;
  readonly deltaY?: number;
  readonly modifiers?: number;
}

export interface WebSurfaceKeyInput {
  readonly action: "down" | "up" | "insert";
  readonly key?: string;
  readonly code?: string;
  readonly text?: string;
  readonly keyCode?: number;
  readonly modifiers?: number;
  readonly commands?: readonly string[];
}

export type WebSurfaceEditCommand = "copy" | "cut" | "paste" | "selectAll" | "undo" | "redo";

export interface WebSurfaceStreamingOptions {
  /**
   * Delivery target when streaming is active:
   * - "desktop": zero-copy GPU LiveSurface frames to the desktop renderer only.
   * - "encoded": encoded JPEG frames emitted via WebSurfaceEvent ("frame") for remote viewers.
   * - "both": deliver both zero-copy desktop frames and encoded fallback frames.
   * Defaults to "desktop".
   */
  readonly target?: "desktop" | "encoded" | "both";
  readonly frameRate?: number;
}

export type WebSurfaceWaitUntil = "domcontentloaded" | "load";

export interface WebSurfaceNavigateOptions {
  readonly waitUntil?: WebSurfaceWaitUntil;
  readonly timeoutMs?: number;
}

export interface WebSurfaceReloadOptions extends WebSurfaceNavigateOptions {
  readonly ignoreCache?: boolean;
}

export interface WebSurfaceScreenshotClip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
}

export interface WebSurfaceScreenshotOptions {
  readonly fullPage?: boolean;
  readonly clip?: WebSurfaceScreenshotClip;
}

export type WebSurfaceEvent =
  | { readonly kind: "cursor"; readonly cursor: string }
  | { readonly kind: "cdp"; readonly method: string; readonly params: Json }
  | { readonly kind: "navigated"; readonly url: string; readonly canGoBack: boolean; readonly canGoForward: boolean; readonly status?: number | null }
  | { readonly kind: "title"; readonly title: string }
  | { readonly kind: "loading"; readonly loading: boolean }
  | { readonly kind: "popup"; readonly url: string }
  | { readonly kind: "frame"; readonly data: Uint8Array; readonly width: number; readonly height: number }
  | { readonly kind: "closed" };

export interface WebSurfaceCreateOptions {
  /**
   * Optional storage partition suffix (scoped per plugin) for cookies, localStorage, and IndexedDB.
   * Surfaces using the same partition share persistent site state across sessions.
   */
  readonly partition?: string;
  readonly url?: string;
  readonly viewport?: WebSurfaceViewport;
}

/**
 * Host-owned offscreen web rendering surface with isolated web security, LiveSurface GPU frame
 * output, native input/cursor forwarding, and raw Chrome DevTools Protocol (CDP) access.
 */
export interface WebSurface {
  /** Host-issued LiveSurface identifier for desktop renderer zero-copy frame subscriptions. */
  readonly id: string;
  navigate(url: string, options?: WebSurfaceNavigateOptions): Promise<void>;
  goBack(options?: WebSurfaceNavigateOptions): Promise<void>;
  goForward(options?: WebSurfaceNavigateOptions): Promise<void>;
  reload(options?: WebSurfaceReloadOptions): Promise<void>;
  stop(): Promise<void>;
  setViewport(viewport: WebSurfaceViewport): Promise<void>;
  setStreaming(active: boolean, options?: WebSurfaceStreamingOptions): Promise<void>;
  sendMouse(input: WebSurfaceMouseInput): Promise<void>;
  sendKey(input: WebSurfaceKeyInput): Promise<void>;
  edit(command: WebSurfaceEditCommand): Promise<string | void>;
  /** Execute a raw Chrome DevTools Protocol command against this surface's debugger session. */
  cdp<T extends Json = Json>(method: string, params?: Record<string, Json>): Promise<T>;
  screenshot(options?: WebSurfaceScreenshotOptions): Promise<Uint8Array>;
  onEvent(listener: (event: WebSurfaceEvent) => void): () => void;
  close(): Promise<void>;
}

/**
 * Application-wide host capability for creating isolated offscreen web surfaces.
 * Unavailable in headless/server-only runtimes (`available === false`), allowing plugins
 * to fall back to external engines or remote transports cleanly.
 */
export interface WebSurfaceServices {
  readonly available: boolean;
  create(options?: WebSurfaceCreateOptions): Promise<WebSurface>;
  clearPartition(partition?: string): Promise<void>;
  partitionSize(partition?: string): Promise<number>;
}
