import type { LiveSurfaceFrame, LiveSurfaceServices } from "@asterism-app/sdk/renderer";
import { liveSurfaceFrameMessage } from "@asterism-app/runtime/shared/live-surface";

type Listener = (frame: LiveSurfaceFrame) => void;

const MAX_CACHED_SURFACES = 16;
const listeners = new Map<string, Set<Listener>>();
const latestFrames = new Map<string, LiveSurfaceFrame>();
let attached = false;

function cacheFrame(surfaceId: string, frame: VideoFrame, width: number, height: number): void {
  const prev = latestFrames.get(surfaceId);
  if (prev) {
    try { prev.frame.close(); } catch { /* already closed */ }
    latestFrames.delete(surfaceId);
  }
  while (latestFrames.size >= MAX_CACHED_SURFACES) {
    const oldestKey = latestFrames.keys().next().value;
    if (!oldestKey) break;
    const oldest = latestFrames.get(oldestKey);
    if (oldest) {
      try { oldest.frame.close(); } catch { /* already closed */ }
    }
    latestFrames.delete(oldestKey);
  }
  latestFrames.set(surfaceId, { frame, width, height });
}

function ensureAttached(): void {
  if (attached || typeof window === "undefined") return;
  attached = true;
  window.addEventListener("message", event => {
    if (event.source !== window) return;
    const data = event.data as {
      type?: unknown;
      surfaceId?: unknown;
      width?: unknown;
      height?: unknown;
      frame?: unknown;
    } | null;
    if (!data || data.type !== liveSurfaceFrameMessage || typeof data.surfaceId !== "string") return;
    const frame = data.frame;
    if (typeof VideoFrame === "undefined" || !(frame instanceof VideoFrame)) return;

    const width = typeof data.width === "number" && data.width > 0 ? data.width : frame.displayWidth;
    const height = typeof data.height === "number" && data.height > 0 ? data.height : frame.displayHeight;
    const targets = listeners.get(data.surfaceId);
    if (!targets || targets.size === 0) {
      // Keep the latest frame so a subscriber mounting right after the initial paint draws immediately.
      cacheFrame(data.surfaceId, frame, width, height);
      return;
    }

    // Cache a clone so card <-> island transitions never flash blank on static pages.
    try {
      cacheFrame(data.surfaceId, frame.clone(), width, height);
    } catch {
      /* Ignore clone errors on closed frames. */
    }

    const list = [...targets];
    for (let i = 0; i < list.length; i++) {
      const target = list[i]!;
      const isLast = i === list.length - 1;
      const delivered = isLast ? frame : frame.clone();
      try {
        target({ frame: delivered, width, height });
      } catch (error) {
        try { delivered.close(); } catch { /* already closed */ }
        console.error("LiveSurface subscriber failed.", error);
      }
    }
  });
}

/** Desktop LiveSurface receiver backed by Electron SharedTexture VideoFrames transferred from preload. */
export const desktopLiveSurface: LiveSurfaceServices = {
  subscribe(surfaceId, onFrame) {
    ensureAttached();
    let set = listeners.get(surfaceId);
    if (!set) {
      set = new Set();
      listeners.set(surfaceId, set);
    }
    set.add(onFrame);

    const cached = latestFrames.get(surfaceId);
    if (cached) {
      try {
        const clone = cached.frame.clone();
        try {
          onFrame({ frame: clone, width: cached.width, height: cached.height });
        } catch (error) {
          try { clone.close(); } catch { /* already closed */ }
          console.error("LiveSurface cached frame delivery failed.", error);
        }
      } catch {
        latestFrames.delete(surfaceId);
      }
    }

    return () => {
      const current = listeners.get(surfaceId);
      if (!current) return;
      current.delete(onFrame);
      if (current.size === 0) listeners.delete(surfaceId);
    };
  },
};
