import type { Json } from "@asterism-app/sdk/contracts";

export { liveSurfaceFrameMessage } from "./live-surface.ts";

export interface WebSurfaceViewportWire {
  readonly width: number;
  readonly height: number;
  readonly dpr?: number;
}

export interface WebSurfaceMouseInputWire {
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

export interface WebSurfaceKeyInputWire {
  readonly action: "down" | "up" | "insert";
  readonly key?: string;
  readonly code?: string;
  readonly text?: string;
  readonly keyCode?: number;
  readonly modifiers?: number;
  readonly commands?: readonly string[];
}

export type WebSurfaceEditCommandWire = "copy" | "cut" | "paste" | "selectAll" | "undo" | "redo";

export interface WebSurfaceStreamingOptionsWire {
  readonly target?: "desktop" | "encoded" | "both";
  readonly frameRate?: number;
}

export interface WebSurfaceCreateOptionsWire {
  readonly partition?: string;
  readonly url?: string;
  readonly viewport?: WebSurfaceViewportWire;
}

export interface WebSurfaceNavigateOptionsWire {
  readonly waitUntil?: "domcontentloaded" | "load";
  readonly timeoutMs?: number;
}

export interface WebSurfaceReloadOptionsWire extends WebSurfaceNavigateOptionsWire {
  readonly ignoreCache?: boolean;
}

export interface WebSurfaceScreenshotClipWire {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale?: number;
}

export type WebSurfaceEventWire =
  | { readonly kind: "cursor"; readonly cursor: string }
  | { readonly kind: "cdp"; readonly method: string; readonly params: Json }
  | { readonly kind: "navigated"; readonly url: string; readonly canGoBack: boolean; readonly canGoForward: boolean; readonly status?: number | null }
  | { readonly kind: "title"; readonly title: string }
  | { readonly kind: "loading"; readonly loading: boolean }
  | { readonly kind: "popup"; readonly url: string }
  | { readonly kind: "frame"; readonly data: Uint8Array; readonly width: number; readonly height: number }
  | { readonly kind: "closed" };

/** Map Electron WebContents `cursor-changed` names to standard CSS cursor keywords. */
const ELECTRON_CURSOR_MAP: Readonly<Record<string, string>> = {
  default: "default",
  crosshair: "crosshair",
  pointer: "pointer",
  hand: "pointer",
  text: "text",
  ibeam: "text",
  wait: "wait",
  help: "help",
  "e-resize": "e-resize",
  eastresize: "e-resize",
  "n-resize": "n-resize",
  northresize: "n-resize",
  "ne-resize": "ne-resize",
  northeastresize: "ne-resize",
  "nw-resize": "nw-resize",
  northwestresize: "nw-resize",
  "s-resize": "s-resize",
  southresize: "s-resize",
  "se-resize": "se-resize",
  southeastresize: "se-resize",
  "sw-resize": "sw-resize",
  southwestresize: "sw-resize",
  "w-resize": "w-resize",
  westresize: "w-resize",
  "ns-resize": "ns-resize",
  northsouthresize: "ns-resize",
  "ew-resize": "ew-resize",
  eastwestresize: "ew-resize",
  "nesw-resize": "nesw-resize",
  northeastsouthwestresize: "nesw-resize",
  "nwse-resize": "nwse-resize",
  northwestsoutheastresize: "nwse-resize",
  "col-resize": "col-resize",
  columnresize: "col-resize",
  "row-resize": "row-resize",
  rowresize: "row-resize",
  "m-panning": "all-scroll",
  middlepanning: "all-scroll",
  "e-panning": "e-resize",
  "n-panning": "n-resize",
  "ne-panning": "ne-resize",
  "nw-panning": "nw-resize",
  "s-panning": "s-resize",
  "se-panning": "se-resize",
  "sw-panning": "sw-resize",
  "w-panning": "w-resize",
  move: "move",
  "vertical-text": "vertical-text",
  verticaltext: "vertical-text",
  cell: "cell",
  "context-menu": "context-menu",
  contextmenu: "context-menu",
  alias: "alias",
  progress: "progress",
  nodrop: "no-drop",
  "no-drop": "no-drop",
  copy: "copy",
  none: "none",
  "not-allowed": "not-allowed",
  notallowed: "not-allowed",
  "zoom-in": "zoom-in",
  zoomin: "zoom-in",
  "zoom-out": "zoom-out",
  zoomout: "zoom-out",
  grab: "grab",
  grabbing: "grabbing",
};

export function mapElectronCursorToCss(type: string): string {
  const normalized = type.trim().toLowerCase();
  return ELECTRON_CURSOR_MAP[normalized] ?? "default";
}

/** Build a deterministic, isolated Chromium persistent partition name scoped to a plugin. */
export function webSurfacePartitionName(pluginId: string, partition?: string): string {
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 64) || "default";
  const scope = safe(pluginId);
  const suffix = partition?.trim() ? safe(partition.trim()) : "default";
  return `persist:asterism-ws-${scope}-${suffix}`;
}

export type WebSurfaceAction =
  | { readonly type: "create"; readonly partition: string; readonly options?: WebSurfaceCreateOptionsWire }
  | { readonly type: "close"; readonly surfaceId: string }
  | { readonly type: "navigate"; readonly surfaceId: string; readonly url: string; readonly options?: WebSurfaceNavigateOptionsWire }
  | { readonly type: "nav"; readonly surfaceId: string; readonly action: "back" | "forward" | "reload" | "stop"; readonly options?: WebSurfaceReloadOptionsWire }
  | { readonly type: "viewport"; readonly surfaceId: string; readonly viewport: WebSurfaceViewportWire }
  | { readonly type: "streaming"; readonly surfaceId: string; readonly active: boolean; readonly options?: WebSurfaceStreamingOptionsWire }
  | { readonly type: "mouse"; readonly surfaceId: string; readonly input: WebSurfaceMouseInputWire }
  | { readonly type: "key"; readonly surfaceId: string; readonly input: WebSurfaceKeyInputWire }
  | { readonly type: "edit"; readonly surfaceId: string; readonly command: WebSurfaceEditCommandWire }
  | { readonly type: "cdp"; readonly surfaceId: string; readonly method: string; readonly params?: Record<string, Json> }
  | { readonly type: "screenshot"; readonly surfaceId: string; readonly fullPage?: boolean; readonly clip?: WebSurfaceScreenshotClipWire }
  | { readonly type: "clear-partition"; readonly partition: string }
  | { readonly type: "partition-size"; readonly partition: string };

export interface WebSurfaceRequestMessage {
  readonly kind: "web-surface.request";
  readonly id: string;
  readonly action: WebSurfaceAction;
}

export type WebSurfaceResponseMessage =
  | { readonly kind: "web-surface.response"; readonly id: string; readonly ok: true; readonly value: unknown }
  | { readonly kind: "web-surface.response"; readonly id: string; readonly ok: false; readonly error: string };

export interface WebSurfaceEventMessage {
  readonly kind: "web-surface.event";
  readonly surfaceId: string;
  readonly event: WebSurfaceEventWire;
}
