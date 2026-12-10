import { randomUUID } from "node:crypto";
import type { Json } from "@asterism-app/sdk/contracts";
import type {
  WebSurface,
  WebSurfaceCreateOptions,
  WebSurfaceEditCommand,
  WebSurfaceEvent,
  WebSurfaceKeyInput,
  WebSurfaceMouseInput,
  WebSurfaceServices,
  WebSurfaceStreamingOptions,
  WebSurfaceViewport,
} from "@asterism-app/sdk/runtime";
import {
  webSurfacePartitionName,
  type WebSurfaceAction,
  type WebSurfaceEventMessage,
  type WebSurfaceResponseMessage,
} from "../shared/web-surfaces.ts";

/** Runtime-side WebSurfaceServices unavailable sentinel (used in tests and headless non-Electron runs). */
export const unavailableWebSurfaces: WebSurfaceServices = {
  available: false,
  async create() {
    throw new Error("Host offscreen web surfaces are unavailable in this environment.");
  },
  async clearPartition() {
    /* Nothing to clear when host surfaces are unavailable. */
  },
  async partitionSize() {
    return 0;
  },
};

/**
 * Utility-process client bridging SDK WebSurfaceServices to Electron main-process WebSurfaceHost
 * over `process.parentPort`.
 */
export class WebSurfaceClient {
  private readonly pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private readonly eventListeners = new Map<string, Set<(event: WebSurfaceEvent) => void>>();
  private closed = false;

  constructor(private readonly send: (message: unknown) => void) {}

  get available(): boolean {
    return !this.closed;
  }

  forPlugin(pluginId: string): WebSurfaceServices {
    const client = this;
    return {
      get available(): boolean {
        return !client.closed;
      },
      create: options => client.create(pluginId, options),
      clearPartition: partition => client.clearPartition(pluginId, partition),
      partitionSize: partition => client.partitionSize(pluginId, partition),
    };
  }

  async create(pluginId: string, options?: WebSurfaceCreateOptions): Promise<WebSurface> {
    const partition = webSurfacePartitionName(pluginId, options?.partition);
    const result = await this.invoke({ type: "create", partition, options }) as { id: string };
    const surfaceId = result.id;

    const listeners = new Set<(event: WebSurfaceEvent) => void>();
    this.eventListeners.set(surfaceId, listeners);

    let isClosed = false;
    const surface: WebSurface = {
      id: surfaceId,
      navigate: async (url, navOptions) => { await this.invoke({ type: "navigate", surfaceId, url, options: navOptions }); },
      goBack: async navOptions => { await this.invoke({ type: "nav", surfaceId, action: "back", options: navOptions }); },
      goForward: async navOptions => { await this.invoke({ type: "nav", surfaceId, action: "forward", options: navOptions }); },
      reload: async reloadOptions => { await this.invoke({ type: "nav", surfaceId, action: "reload", options: reloadOptions }); },
      stop: async () => { await this.invoke({ type: "nav", surfaceId, action: "stop" }); },
      setViewport: async (viewport: WebSurfaceViewport) => { await this.invoke({ type: "viewport", surfaceId, viewport }); },
      setStreaming: async (active: boolean, streamOptions?: WebSurfaceStreamingOptions) => {
        await this.invoke({ type: "streaming", surfaceId, active, options: streamOptions });
      },
      sendMouse: async (input: WebSurfaceMouseInput) => { await this.invoke({ type: "mouse", surfaceId, input }); },
      sendKey: async (input: WebSurfaceKeyInput) => { await this.invoke({ type: "key", surfaceId, input }); },
      edit: async (command: WebSurfaceEditCommand) => {
        const res = await this.invoke({ type: "edit", surfaceId, command });
        return typeof res === "string" ? res : undefined;
      },
      cdp: async <T extends Json = Json>(method: string, params?: Record<string, Json>) => {
        return await this.invoke({ type: "cdp", surfaceId, method, params }) as T;
      },
      screenshot: async opts => {
        const bytes = await this.invoke({ type: "screenshot", surfaceId, fullPage: opts?.fullPage, clip: opts?.clip });
        if (bytes instanceof Uint8Array) return bytes;
        if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return new Uint8Array(0);
      },
      onEvent: listener => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
      close: async () => {
        if (isClosed) return;
        isClosed = true;
        this.eventListeners.delete(surfaceId);
        listeners.clear();
        if (!this.closed) {
          await this.invoke({ type: "close", surfaceId }).catch(() => {});
        }
      },
    };
    return surface;
  }

  async clearPartition(pluginId: string, partition?: string): Promise<void> {
    const name = webSurfacePartitionName(pluginId, partition);
    await this.invoke({ type: "clear-partition", partition: name });
  }

  async partitionSize(pluginId: string, partition?: string): Promise<number> {
    const name = webSurfacePartitionName(pluginId, partition);
    const size = await this.invoke({ type: "partition-size", partition: name });
    return typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : 0;
  }

  receive(raw: unknown): boolean {
    if (!raw || typeof raw !== "object") return false;
    const msg = raw as { kind?: unknown };
    if (msg.kind === "web-surface.response") {
      const response = raw as WebSurfaceResponseMessage;
      const entry = this.pending.get(response.id);
      if (!entry) return true;
      this.pending.delete(response.id);
      if (response.ok) entry.resolve(response.value);
      else entry.reject(new Error(response.error));
      return true;
    }
    if (msg.kind === "web-surface.event") {
      const eventMsg = raw as WebSurfaceEventMessage;
      const listeners = this.eventListeners.get(eventMsg.surfaceId);
      if (listeners) {
        for (const listener of [...listeners]) {
          try { listener(eventMsg.event); } catch { /* listener error isolated */ }
        }
        if (eventMsg.event.kind === "closed") {
          this.eventListeners.delete(eventMsg.surfaceId);
          listeners.clear();
        }
      }
      return true;
    }
    return false;
  }

  close(): void {
    this.closed = true;
    for (const entry of this.pending.values()) {
      entry.reject(new Error("Host web surface bridge has closed."));
    }
    this.pending.clear();
    for (const listeners of this.eventListeners.values()) {
      for (const listener of [...listeners]) {
        try { listener({ kind: "closed" }); } catch { /* ignore */ }
      }
    }
    this.eventListeners.clear();
  }

  private invoke(action: WebSurfaceAction): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("Host web surface bridge has closed."));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.send({ kind: "web-surface.request", id, action });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
}
