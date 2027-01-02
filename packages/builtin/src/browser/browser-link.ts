import { useEffect, useState, useSyncExternalStore } from "react";
import { useIsPresent } from "motion/react";
import type { ChannelContract, ChannelEnd, ResourceRef } from "@asterism-app/sdk/contracts";
import { useCardPresentationActive, type RendererChannel, type RendererResourceContext } from "@asterism-app/sdk/renderer";
import {
  BrowserChannel,
  inactiveBrowserStatus,
  type BrowserDown,
  type BrowserLogFrame,
  type BrowserResourceState,
  type BrowserUp,
  type ConsoleEntry,
  type NetworkEntry,
  type PageStatus,
} from "./contract.ts";
import { applyLogFrame } from "./log.ts";
import type { ImeAnchor } from "./page-interaction.ts";

export interface BrowserFrame {
  data: Uint8Array;
  width: number;
  height: number;
}

export type FrameListener = (frame: BrowserFrame) => void;

export interface ViewerRegistration {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly active: boolean;
  readonly liveSurface: boolean;
  readonly updatedAt: number;
}

const DEFAULT_IME: ImeAnchor = { active: false, x: 0, y: 0, width: 0, height: 0 };

class BrowserLink {
  status: PageStatus;
  cursor = "default";
  ime: ImeAnchor = DEFAULT_IME;
  surfaceId: string | null = null;
  end: ChannelEnd | null = null;
  lastFrame: BrowserFrame | null = null;

  private readonly listeners = new Set<() => void>();
  private readonly frameListeners = new Set<FrameListener>();
  private readonly viewers = new Map<symbol, ViewerRegistration>();
  private lastEmittedViewerKey = "";
  private users = 0;
  private readonly channel: RendererChannel<BrowserUp, BrowserDown>;

  constructor(
    initial: BrowserResourceState,
    open: RendererResourceContext["openChannel"],
    private readonly released: () => void,
  ) {
    this.status = inactiveBrowserStatus(initial, true);
    this.channel = open(BrowserChannel);
    this.channel.onMessage(frame => this.receive(frame));
    void this.channel.closed.then(end => {
      this.released();
      if (end.reason !== "closed") {
        this.end = end;
        this.notify();
      }
    });
  }

  private receive(message: BrowserDown): void {
    if (message.type === "status") {
      this.status = message.status;
      if (message.status.state === "inactive") {
        this.lastFrame = null;
        this.cursor = "default";
        this.ime = DEFAULT_IME;
        this.surfaceId = null;
      }
      this.notify();
      return;
    }
    if (message.type === "surface") {
      if (this.surfaceId !== message.surfaceId) {
        this.surfaceId = message.surfaceId;
        this.notify();
      }
      return;
    }
    if (message.type === "cursor") {
      if (this.cursor !== message.cursor) {
        this.cursor = message.cursor;
        this.notify();
      }
      return;
    }
    if (message.type === "ime") {
      this.ime = { active: message.active, x: message.x, y: message.y, width: message.width, height: message.height };
      this.notify();
      return;
    }
    if (message.type === "clipboard") {
      if (message.text && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(message.text).catch(() => {});
      }
      return;
    }
    const frame: BrowserFrame = {
      data: message.data,
      width: message.width,
      height: message.height,
    };
    this.lastFrame = frame;
    for (const listener of this.frameListeners) {
      listener(frame);
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  send(message: BrowserUp): void {
    try {
      this.channel.send(message);
    } catch {
      /* Channel ended. */
    }
  }

  /**
   * Arbitrate multiple mounted BrowserCard instances (e.g. canvas card + Detail Island)
   * sharing one BrowserLink so the largest active surface always owns the viewport/stream
   * and unmounting a smaller card never overwrites or pauses an open Detail Island.
   */
  updateViewer(id: symbol, next: Omit<ViewerRegistration, "updatedAt">): void {
    if (!next.active) {
      this.viewers.delete(id);
    } else {
      this.viewers.set(id, { ...next, updatedAt: Date.now() });
    }
    this.emitBestViewer();
  }

  private emitBestViewer(): void {
    let best: ViewerRegistration | null = null;
    for (const entry of this.viewers.values()) {
      if (!entry.active || entry.width <= 0 || entry.height <= 0) continue;
      if (!best) {
        best = entry;
        continue;
      }
      const area = entry.width * entry.height;
      const bestArea = best.width * best.height;
      if (area > bestArea || (area === bestArea && entry.updatedAt > best.updatedAt)) {
        best = entry;
      }
    }
    const payload: BrowserUp = best
      ? {
          type: "viewer",
          width: best.width,
          height: best.height,
          dpr: best.dpr,
          active: true,
          liveSurface: best.liveSurface,
        }
      : { type: "viewer", width: 0, height: 0, dpr: 1, active: false, liveSurface: false };
    const key = `${payload.active}:${payload.width}x${payload.height}@${payload.dpr}:${payload.liveSurface}`;
    if (key === this.lastEmittedViewerKey) return;
    this.lastEmittedViewerKey = key;
    this.send(payload);
  }

  attachFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener);
    if (this.lastFrame) listener(this.lastFrame);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  acquire(): void {
    this.users++;
  }

  release(): void {
    if (--this.users > 0) return;
    queueMicrotask(() => {
      if (this.users === 0) {
        this.channel.close();
        this.released();
      }
    });
  }
}

const links = new Map<string, BrowserLink>();
const keyOf = (ref: ResourceRef) => `${ref.sessionId}\n${ref.id}`;

function getLink(object: RendererResourceContext, initial: BrowserResourceState): BrowserLink {
  const id = keyOf(object.ref);
  let current = links.get(id);
  if (!current) {
    const created: BrowserLink = new BrowserLink(initial, object.openChannel, () => {
      if (links.get(id) === created) links.delete(id);
    });
    links.set(id, current = created);
  }
  return current;
}

function useBrowserLink(object: RendererResourceContext, initial: BrowserResourceState) {
  const current = getLink(object, initial);
  useEffect(() => {
    current.acquire();
    return () => current.release();
  }, [current]);
  return current;
}

export function useBrowserHeader(object: RendererResourceContext, initial: BrowserResourceState) {
  const current = useBrowserLink(object, initial);
  const state = useSyncExternalStore(current.subscribe, () => current.status.state);
  const title = useSyncExternalStore(current.subscribe, () => current.status.title);
  const url = useSyncExternalStore(current.subscribe, () => current.status.url);
  return { state, title, url };
}

export function useBrowserAlive(object: RendererResourceContext, initial: BrowserResourceState) {
  const current = useBrowserLink(object, initial);
  return useSyncExternalStore(current.subscribe, () => current.status.state === "ready" || current.status.state === "navigating");
}

export function useBrowserView(object: RendererResourceContext, initial: BrowserResourceState) {
  const current = useBrowserLink(object, initial);
  const status = useSyncExternalStore(current.subscribe, () => current.status);
  const cursor = useSyncExternalStore(current.subscribe, () => current.cursor);
  const ime = useSyncExternalStore(current.subscribe, () => current.ime);
  const surfaceId = useSyncExternalStore(current.subscribe, () => current.surfaceId);
  const end = useSyncExternalStore(current.subscribe, () => current.end);
  return { link: current, status, cursor, ime, surfaceId, end };
}

/** Each active panel owns its subscription, independently of the page's image stream.
 * Fold every change in order, publishing at most one immutable list per paint. */
export function useBrowserLog<T extends ConsoleEntry | NetworkEntry>(
  { openChannel }: RendererResourceContext, contract: ChannelContract<never, BrowserLogFrame<T>>,
) {
  const presenting = useCardPresentationActive();
  const present = useIsPresent();
  const [entries, setEntries] = useState<readonly T[]>([]);
  const [error, setError] = useState<ChannelEnd | null>(null);
  // A suspended panel resumes from a fresh snapshot. Keep the last rows only during a visible exit.
  if (!presenting) {
    if (entries.length) setEntries([]);
    if (error) setError(null);
  }
  useEffect(() => {
    if (!presenting || !present) return;
    const channel = openChannel(contract);
    const buffer: T[] = [];
    let pending: number | undefined;
    setError(null);
    channel.onMessage(frame => {
      applyLogFrame(buffer, frame);
      pending ??= requestAnimationFrame(() => {
        pending = undefined;
        setEntries(buffer.slice());
      });
    });
    void channel.closed.then(end => {
      if (end.reason !== "closed") setError(end);
    });
    return () => {
      if (pending !== undefined) cancelAnimationFrame(pending);
      channel.close();
    };
  }, [openChannel, contract, presenting, present]);
  return { entries, error };
}
