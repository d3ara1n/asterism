import type { Json } from "@asterism-app/sdk/contracts";
import type { WebSurface, WebSurfaceEvent, WebSurfaceServices } from "@asterism-app/sdk/runtime";
import type { z } from "zod";
import {
  inactiveBrowserStatus,
  VIEWPORT_PRESETS,
  type BrowserAct,
  type BrowserDown,
  type BrowserNavigate,
  type BrowserRead,
  type BrowserResourceState,
  type BrowserStatus,
  type BrowserUp,
  type BrowserViewportConfig,
  type BrowserWait,
  type ColorScheme,
  type ConsoleEntry,
  type NetworkDetail,
  type NetworkEntry,
  type Viewport,
  type ViewportMode,
  type browserActArgsSchema,
  type browserNavigateArgsSchema,
  type browserReadTargetSchema,
  type browserSeeTargetSchema,
  type browserWaitTargetSchema,
} from "./contract.ts";
import {
  actOnSurface,
  BrowserError,
  evalOnSurface,
  evalUserScriptOnSurface,
  screenshotElementOnSurface,
  waitOnSurface,
  type NetworkIdleSnapshot,
} from "./host-surface.ts";
import { IME_BINDING, PAGE_INTERACTION_SCRIPT, type ImeAnchor } from "./page-interaction.ts";
import {
  buildDomInspectScript,
  buildExtractSnapshotScript,
  buildExtractTextScript,
  clipText,
  formatCdpRemoteObject,
  formatConsoleLogs,
  formatDomInspect,
  formatNetworkDetail,
  formatNetworkLogs,
  formatSnapshot,
  type CdpRemoteObject,
  type DomInspectData,
  type SnapshotNode,
} from "./snapshot.ts";
import { normalizeUrl } from "./url.ts";

const MAX_LOG_ENTRIES = 200;
const MAX_REQUEST_BODY_CHARS = 32_000;
const MAX_RESPONSE_BODY_CHARS = 64_000;
const NETWORK_IDLE_QUIET_MS = 500;
const SHARED_PARTITION = "shared";

const TEXT_MIME_RE = /^(text\/|application\/(json|javascript|ecmascript|xml|xhtml\+xml|x-www-form-urlencoded|graphql|ld\+json)|.*\+json|.*\+xml)/i;

export interface BrowserViewer {
  send(frame: BrowserDown): void;
}

interface ViewerState {
  width: number;
  height: number;
  dpr: number;
  active: boolean;
  liveSurface: boolean;
  updatedAt: number;
}

interface PendingDialogPolicy {
  action: "accept" | "dismiss";
  text?: string;
}

interface InternalNetworkDetail {
  cdpRequestId: string;
  statusText: string | null;
  mimeType: string | null;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  bodyTruncated: boolean;
  bodyFetched: boolean;
}

interface NetworkWaiter {
  predicate: (entry: { url: string; status: number | null; ok: boolean | null; error: string | null }) => boolean;
  resolve: (hit: { url: string; status: number | null }) => void;
}

function isStreamingResourceType(resourceType: string): boolean {
  const lower = resourceType.toLowerCase();
  return lower === "websocket" || lower === "eventsource";
}

function normalizeHeaders(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === undefined || v === null) continue;
    out[k] = String(v).slice(0, 2000);
  }
  return out;
}

function isTextMime(mimeType: string | null, resourceType: string): boolean {
  if (mimeType && TEXT_MIME_RE.test(mimeType)) return true;
  const rt = resourceType.toLowerCase();
  return !mimeType && (rt === "fetch" || rt === "xhr" || rt === "document" || rt === "script" || rt === "stylesheet");
}

function formatCdpLocation(stackTrace: unknown): string | null {
  if (!stackTrace || typeof stackTrace !== "object") return null;
  const frames = (stackTrace as { callFrames?: Array<{ url?: string; lineNumber?: number; columnNumber?: number }> }).callFrames;
  if (!Array.isArray(frames) || frames.length === 0) return null;
  const first = frames.find(f => f.url) ?? frames[0];
  if (!first?.url) return null;
  const line = typeof first.lineNumber === "number" ? first.lineNumber + 1 : null;
  const col = typeof first.columnNumber === "number" ? first.columnNumber + 1 : null;
  return line !== null ? `${first.url}:${line}${col !== null ? `:${col}` : ""}` : first.url;
}

export class BrowserPageSession {
  private surface: WebSurface | null = null;
  private surfaceUnsub: (() => void) | null = null;
  private hostRequestMap = new Map<string, { id: number; start: number; resourceType: string }>();
  private lastMainFrameStatus: number | null = null;
  private startPromise: Promise<void> | null = null;
  private disposed = false;

  private _status: BrowserStatus;
  private dpr = 2;
  private readonly viewers = new Map<BrowserViewer, ViewerState>();
  private streamTarget: "none" | "desktop" | "encoded" | "both" = "none";

  private lastCursor = "default";
  private lastIme: ImeAnchor = { active: false, x: 0, y: 0, width: 0, height: 0 };

  private logSeq = 0;
  private consoleEntries: ConsoleEntry[] = [];
  private networkEntries: NetworkEntry[] = [];
  private networkDetails = new Map<number, InternalNetworkDetail>();
  private readonly inFlightRequests = new Map<string, string>();
  private lastNetworkActivityAt = Date.now();
  private readonly networkWaiters = new Set<NetworkWaiter>();
  private nextDialog: PendingDialogPolicy | null = null;
  private lastActDialog: string | null = null;

  constructor(
    readonly id: string,
    private readonly initialConfig: BrowserResourceState,
    private readonly webSurfaces: WebSurfaceServices,
    private readonly onAliveChanged: (alive: boolean) => void,
    private readonly logError: (message: string, error?: unknown) => void,
  ) {
    this._status = inactiveBrowserStatus(initialConfig, webSurfaces.available);
  }

  get status(): BrowserStatus {
    return this._status;
  }

  get alive(): boolean {
    return this.surface !== null;
  }

  attachViewer(viewer: BrowserViewer): (message: BrowserUp) => void {
    this.viewers.set(viewer, { width: 0, height: 0, dpr: 1, active: false, liveSurface: false, updatedAt: 0 });
    const available = this.webSurfaces.available;
    if (this._status.available !== available) {
      this._status = { ...this._status, available };
    }
    viewer.send({ type: "status", status: this._status });
    viewer.send({ type: "logs", console: this.consoleEntries, network: this.networkEntries });
    viewer.send({ type: "cursor", cursor: this.lastCursor });
    viewer.send({ type: "ime", ...this.lastIme });
    viewer.send({ type: "surface", surfaceId: this.surface?.id ?? null });
    return message => {
      void this.handleViewerMessage(viewer, message).catch(error => {
        this.logError("Browser viewer message failed.", error);
      });
    };
  }

  detachViewer(viewer: BrowserViewer): void {
    this.viewers.delete(viewer);
    void this.syncViewportFromViewers();
  }

  async start(): Promise<BrowserStatus> {
    if (this.disposed) throw new BrowserError("page_removed", "The browser resource is no longer available.");
    if (this.surface) return this._status;
    if (this.startPromise) {
      await this.startPromise;
      return this._status;
    }

    const work = this.launchPage();
    this.startPromise = work;
    try {
      await work;
      return this._status;
    } finally {
      if (this.startPromise === work) this.startPromise = null;
    }
  }

  async close(): Promise<void> {
    const surface = this.surface;
    const surfaceUnsub = this.surfaceUnsub;
    if (surface && this.streamTarget !== "none") {
      this.streamTarget = "none";
      await surface.setStreaming(false).catch(() => {});
    }
    this.surface = null;
    this.surfaceUnsub = null;
    this.streamTarget = "none";
    this.hostRequestMap.clear();
    this.inFlightRequests.clear();
    surfaceUnsub?.();
    if (surface) {
      await surface.close().catch(() => {});
      this.onAliveChanged(false);
    }
    this.broadcastSurfaceId(null);
    this._status = {
      ...this._status,
      state: "inactive",
      error: null,
      canGoBack: false,
      canGoForward: false,
      available: this.webSurfaces.available,
    };
    this.broadcastStatus();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.viewers.clear();
    await this.close();
  }

  clearLogs(kind: "console" | "network" | "all"): void {
    if (kind === "console" || kind === "all") this.consoleEntries = [];
    if (kind === "network" || kind === "all") {
      this.networkEntries = [];
      this.networkDetails.clear();
    }
    this.syncLogCounts();
    this.broadcastLogs();
  }

  async getNetworkDetail(id: number): Promise<NetworkDetail | null> {
    const entry = this.networkEntries.find(item => item.id === id);
    if (!entry) return null;
    const detail = this.networkDetails.get(id);
    if (!detail) {
      return {
        ...entry,
        statusText: null,
        mimeType: null,
        requestHeaders: {},
        requestBody: null,
        responseHeaders: {},
        responseBody: null,
        bodyTruncated: false,
      };
    }

    if (this.surface && detail.cdpRequestId && !detail.bodyFetched && entry.error === null && entry.status !== null) {
      detail.bodyFetched = true;
      if (isTextMime(detail.mimeType, entry.resourceType)) {
        try {
          const res = await this.surface.cdp<{ body?: string; base64Encoded?: boolean }>("Network.getResponseBody", {
            requestId: detail.cdpRequestId,
          });
          if (typeof res?.body === "string" && !res.base64Encoded) {
            if (res.body.length > MAX_RESPONSE_BODY_CHARS) {
              detail.responseBody = res.body.slice(0, MAX_RESPONSE_BODY_CHARS);
              detail.bodyTruncated = true;
            } else {
              detail.responseBody = res.body;
            }
          }
        } catch {
          /* Body may be evicted or unavailable for redirects/204s. */
        }
      }
    }

    return {
      ...entry,
      statusText: detail.statusText,
      mimeType: detail.mimeType,
      requestHeaders: { ...detail.requestHeaders },
      requestBody: detail.requestBody,
      responseHeaders: { ...detail.responseHeaders },
      responseBody: detail.responseBody,
      bodyTruncated: detail.bodyTruncated,
    };
  }

  async evalForConsole(expression: string): Promise<{ value: string; isError: boolean; truncated: boolean }> {
    const controller = new AbortController();
    try {
      const res = await this.evaluate(expression, controller.signal);
      this.pushConsole({
        id: ++this.logSeq,
        timestamp: Date.now(),
        level: "log",
        text: `> ${expression}\n${res.value}`.slice(0, 2000),
        location: "console",
      });
      return { value: res.value, isError: false, truncated: res.truncated };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.pushConsole({
        id: ++this.logSeq,
        timestamp: Date.now(),
        level: "error",
        text: `> ${expression}\n${message}`.slice(0, 2000),
        location: "console",
      });
      return { value: message, isError: true, truncated: false };
    }
  }

  // -------------------------------------------------------------------------
  // Model tool operations
  // -------------------------------------------------------------------------

  async read(
    target: z.infer<typeof browserReadTargetSchema>,
    signal: AbortSignal,
  ): Promise<z.infer<typeof BrowserRead.schema>> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);
    const source = target?.source ?? "snapshot";
    const maxChars = target?.maxChars ?? 24_000;

    const meta = await this.collectPageMeta(surface);

    if (source === "console") {
      const formatted = formatConsoleLogs(this.consoleEntries, {
        onlyErrors: target?.onlyErrors,
        sinceId: target?.sinceId,
        filter: target?.filter,
        limit: target?.limit,
      });
      return {
        source,
        ...meta,
        content: formatted.content,
        truncated: formatted.truncated,
        totalCount: formatted.totalCount,
        lastId: formatted.lastId,
      };
    }

    if (source === "network") {
      if (target?.requestId !== undefined) {
        const detail = await this.getNetworkDetail(target.requestId);
        if (!detail) {
          throw new BrowserError("not_found", `Network request #${target.requestId} is not in the retained buffer (last ${MAX_LOG_ENTRIES} requests).`);
        }
        const formatted = formatNetworkDetail(detail, maxChars);
        return {
          source,
          ...meta,
          content: formatted.content,
          truncated: formatted.truncated,
          lastId: detail.id,
        };
      }
      const formatted = formatNetworkLogs(this.networkEntries, {
        onlyErrors: target?.onlyErrors,
        sinceId: target?.sinceId,
        resourceType: target?.resourceType,
        filter: target?.filter,
        limit: target?.limit,
      });
      return {
        source,
        ...meta,
        content: formatted.content,
        truncated: formatted.truncated,
        totalCount: formatted.totalCount,
        lastId: formatted.lastId,
      };
    }

    if (source === "dom") {
      const script = buildDomInspectScript({
        ref: target?.ref,
        selector: target?.selector,
        includeStyles: target?.includeStyles,
        maxHtmlChars: maxChars,
      });
      const info = await this.evalInternalScript<DomInspectData>(surface, script, target?.ref);
      const formatted = formatDomInspect(info, maxChars);
      return { source, ...meta, content: formatted.content, truncated: formatted.truncated };
    }

    if (source === "text") {
      const script = buildExtractTextScript({ ref: target?.ref, selector: target?.selector });
      const rawText = await this.evalInternalScript<string>(surface, script, target?.ref);
      const formatted = clipText(String(rawText ?? ""), maxChars);
      return { source, ...meta, content: formatted.content, truncated: formatted.truncated };
    }

    const script = buildExtractSnapshotScript({ ref: target?.ref, selector: target?.selector });
    const extracted = await this.evalInternalScript<{ nodes: SnapshotNode[]; refCount: number }>(surface, script, target?.ref);
    const formatted = formatSnapshot(extracted?.nodes ?? [], maxChars);
    return {
      source: "snapshot",
      ...meta,
      content: formatted.content,
      truncated: formatted.truncated,
      refCount: extracted?.refCount ?? 0,
    };
  }

  async see(
    target: z.infer<typeof browserSeeTargetSchema>,
    signal: AbortSignal,
  ): Promise<{ png: Uint8Array; url: string; title: string; viewport: Viewport; viewportMode: ViewportMode; fullPage: boolean; target?: string }> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);
    const targetLabel = target?.ref ?? target?.selector;
    const fullPage = !targetLabel && (target?.fullPage ?? false);

    const png = targetLabel
      ? await screenshotElementOnSurface(surface, target?.ref, target?.selector, signal)
      : await surface.screenshot({ fullPage });
    return {
      png,
      url: await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url),
      title: await evalOnSurface<string>(surface, "document.title").catch(() => this._status.title),
      viewport: { ...this._status.viewport },
      viewportMode: this._status.viewportMode,
      fullPage,
      ...(targetLabel ? { target: targetLabel } : {}),
    };
  }

  async wait(
    target: z.infer<typeof browserWaitTargetSchema>,
    timeoutSeconds: number | undefined,
    signal: AbortSignal,
  ): Promise<z.infer<typeof BrowserWait.schema>> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);
    const started = Date.now();
    const timeoutMs = timeoutSeconds !== undefined ? Math.round(timeoutSeconds * 1000) : 30_000;

    if (target) {
      const specified = [
        target.selector ? "selector" : null,
        target.text ? "text" : null,
        target.url ? "url" : null,
        target.requestUrl ? "requestUrl" : null,
        target.expression ? "expression" : null,
      ].filter(Boolean);
      if (specified.length > 1) {
        throw new BrowserError("invalid_argument", `Specify at most one wait condition; received: ${specified.join(", ")}.`);
      }
    }

    const matched = await waitOnSurface(
      surface,
      target,
      timeoutMs,
      signal,
      () => this.getNetworkIdleSnapshot(),
      (predicate, ms, sig) => this.waitForNetworkRequest(predicate, ms, sig),
    );
    const url = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    const title = await evalOnSurface<string>(surface, "document.title").catch(() => this._status.title);
    this.patchStatus({ url, title });
    return { url, title, elapsedMs: Date.now() - started, matched };
  }

  async navigate(
    args: z.infer<typeof browserNavigateArgsSchema>,
    signal: AbortSignal,
  ): Promise<z.infer<typeof BrowserNavigate.schema>> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);

    if (args.viewport !== undefined) {
      await this.applyViewportConfig(args.viewport);
    }
    if (args.colorScheme !== undefined) {
      await this.setColorScheme(args.colorScheme);
    }

    const action = args.action ?? (
      args.url
        ? "goto"
        : (args.viewport !== undefined || args.colorScheme !== undefined)
          ? "resize"
          : (args.clearTarget === "console" || args.clearTarget === "network")
            ? "clear_logs"
            : (args.clearTarget === "cookies" || args.clearTarget === "storage")
              ? "clear_storage"
              : "reload"
    );

    if (action === "resize") {
      return this.buildNavigateResult("resize", null);
    }

    if (action === "clear_logs") {
      const target = args.clearTarget === "console" || args.clearTarget === "network" ? args.clearTarget : "all";
      this.clearLogs(target);
      return this.buildNavigateResult("clear_logs", null);
    }

    if (action === "clear_storage") {
      const target = args.clearTarget === "cookies" || args.clearTarget === "storage" ? args.clearTarget : "all";
      await this.clearCurrentOriginStorage(surface, target);
      return this.buildNavigateResult("clear_storage", null);
    }

    const waitUntil = args.waitUntil ?? "domcontentloaded";
    const surfaceWaitUntil = waitUntil === "domcontentloaded" ? "domcontentloaded" : "load";
    this.lastMainFrameStatus = null;
    this.patchStatus({ state: "navigating", error: null });
    try {
      await this.withAbort(signal, async () => {
        if (action === "goto") {
          if (!args.url) throw new BrowserError("invalid_argument", "Provide args.url for goto navigation.");
          await surface.navigate(normalizeUrl(args.url), { waitUntil: surfaceWaitUntil, timeoutMs: 30_000 });
        } else if (action === "back") {
          await surface.goBack({ waitUntil: surfaceWaitUntil, timeoutMs: 15_000 });
        } else if (action === "forward") {
          await surface.goForward({ waitUntil: surfaceWaitUntil, timeoutMs: 15_000 });
        } else {
          await surface.reload({ waitUntil: surfaceWaitUntil, ignoreCache: args.ignoreCache, timeoutMs: 30_000 });
        }
        if (waitUntil === "networkidle") {
          await this.waitForNonStreamingIdle(15_000, signal);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.patchStatus({ state: "ready", error: message });
      throw error instanceof BrowserError ? error : new BrowserError("navigation_failed", message);
    }

    const url = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    const title = await evalOnSurface<string>(surface, "document.title").catch(() => this._status.title);
    this.patchStatus({ state: "ready", error: null, url, title });
    return this.buildNavigateResult(action, this.lastMainFrameStatus);
  }

  async act(
    args: z.infer<typeof browserActArgsSchema>,
    signal: AbortSignal,
  ): Promise<z.infer<typeof BrowserAct.schema>> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);

    const beforeUrl = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    const beforeConsoleId = this.consoleEntries.at(-1)?.id ?? 0;
    const beforeNetworkId = this.networkEntries.at(-1)?.id ?? 0;
    this.lastActDialog = null;
    if (args.dialog) {
      this.nextDialog = { action: args.dialog, text: args.dialogText };
    }
    try {
      await this.withAbort(signal, () => actOnSurface(surface, args, this._status.viewport, signal));
      await new Promise(resolve => setTimeout(resolve, 120));
    } catch (error) {
      if (error instanceof BrowserError) throw error;
      throw new BrowserError("action_failed", error instanceof Error ? error.message : String(error));
    } finally {
      this.nextDialog = null;
    }

    const url = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    const title = await evalOnSurface<string>(surface, "document.title").catch(() => this._status.title);
    this.patchStatus({ url, title });
    return this.buildActResult(args.action, beforeUrl, url, title, beforeConsoleId, beforeNetworkId);
  }

  async evaluate(expression: string, signal: AbortSignal): Promise<{ url: string; value: string; truncated: boolean }> {
    signal.throwIfAborted();
    const surface = await this.ensureSurface(signal);
    const raw = await this.withAbort(signal, () => evalUserScriptOnSurface(surface, expression));
    const clipped = clipText(raw, 16_000);
    const url = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    return { url, value: clipped.content, truncated: clipped.truncated };
  }

  async setViewport(viewport: Viewport, dpr?: number, mobile?: boolean): Promise<void> {
    const clamped: Viewport = {
      width: Math.max(200, Math.min(3840, Math.round(viewport.width))),
      height: Math.max(160, Math.min(2160, Math.round(viewport.height))),
    };
    const nextDpr = dpr !== undefined ? Math.max(1, Math.min(3, dpr)) : this.dpr;
    const nextMobile = mobile !== undefined ? mobile : this._status.mobile;
    const sizeChanged = this._status.viewport.width !== clamped.width || this._status.viewport.height !== clamped.height;
    const dprChanged = this.dpr !== nextDpr;
    const mobileChanged = this._status.mobile !== nextMobile;
    this.dpr = nextDpr;
    if (sizeChanged || mobileChanged) {
      this.patchStatus({ viewport: clamped, mobile: nextMobile });
    }
    if (this.surface) {
      if (sizeChanged || dprChanged) {
        await this.surface.setViewport({ width: clamped.width, height: clamped.height, dpr: nextDpr });
      }
      if (mobileChanged || sizeChanged) {
        await this.surface.cdp("Emulation.setTouchEmulationEnabled", { enabled: nextMobile }).catch(() => {});
      }
      await this.syncStream(sizeChanged || dprChanged);
    }
  }

  async setViewportMode(
    mode: "auto" | "fixed",
    options?: { width: number; height: number; mobile?: boolean; dpr?: number },
  ): Promise<void> {
    if (mode === "auto") {
      this.patchStatus({ viewportMode: "auto", mobile: false });
      const primary = this.primaryActiveViewer();
      if (primary) {
        await this.setViewport({ width: primary.width, height: primary.height }, primary.dpr, false);
      } else {
        await this.setViewport(this.initialConfig.viewport, 2, false);
      }
      return;
    }
    if (!options) return;
    this.patchStatus({ viewportMode: "fixed" });
    await this.setViewport(
      { width: options.width, height: options.height },
      options.dpr ?? 2,
      options.mobile ?? false,
    );
  }

  async setColorScheme(colorScheme: ColorScheme): Promise<void> {
    if (this._status.colorScheme !== colorScheme) {
      this.patchStatus({ colorScheme });
    }
    await this.applyColorScheme(colorScheme);
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  private async ensureSurface(signal: AbortSignal): Promise<WebSurface> {
    signal.throwIfAborted();
    if (!this.surface) {
      await this.start();
    }
    if (!this.surface) {
      throw new BrowserError("page_unavailable", "The browser page could not be started.");
    }
    return this.surface;
  }

  private async applyViewportConfig(config: BrowserViewportConfig): Promise<void> {
    if (config === null) {
      await this.setViewportMode("auto");
      return;
    }
    const preset = config.preset ? VIEWPORT_PRESETS[config.preset] : null;
    const width = config.width ?? preset?.width;
    const height = config.height ?? preset?.height;
    if (width === undefined || height === undefined) {
      throw new BrowserError("invalid_argument", "Provide either viewport.preset or both viewport.width and viewport.height.");
    }
    const mobile = config.mobile ?? preset?.mobile ?? false;
    const dpr = config.deviceScaleFactor ?? preset?.dpr ?? 2;
    await this.setViewportMode("fixed", { width, height, mobile, dpr });
  }

  private async applyColorScheme(colorScheme: ColorScheme): Promise<void> {
    if (!this.surface) return;
    const features = colorScheme === "no-preference"
      ? []
      : [{ name: "prefers-color-scheme", value: colorScheme }];
    await this.surface.cdp("Emulation.setEmulatedMedia", { features }).catch(() => {});
  }

  private async clearCurrentOriginStorage(surface: WebSurface, target: "cookies" | "storage" | "all"): Promise<void> {
    const currentUrl = this._status.url;
    let origin: string | null = null;
    try {
      const parsed = new URL(currentUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") origin = parsed.origin;
    } catch {
      /* about:blank or invalid */
    }
    if (!origin) return;

    const sendCdp = async <T = unknown>(method: string, params: Record<string, Json> = {}): Promise<T | null> => {
      try {
        return (await surface.cdp(method, params)) as unknown as T;
      } catch {
        return null;
      }
    };

    if (target === "storage" || target === "all") {
      await sendCdp("Storage.clearDataForOrigin", {
        origin,
        storageTypes: "appcache,cache_storage,indexeddb,local_storage,service_workers,websql",
      });
      await this.evalInternalScript(surface, "(() => { try { sessionStorage.clear(); } catch {} return true; })()").catch(() => {});
    }
    if (target === "cookies" || target === "all") {
      const res = await sendCdp<{ cookies?: Array<{ name: string; domain?: string; path?: string }> }>("Network.getCookies", { urls: [currentUrl] });
      for (const cookie of res?.cookies ?? []) {
        await sendCdp("Network.deleteCookies", {
          name: cookie.name,
          url: currentUrl,
          ...(cookie.domain ? { domain: cookie.domain } : {}),
          ...(cookie.path ? { path: cookie.path } : {}),
        });
      }
    }
  }

  private async collectPageMeta(surface: WebSurface): Promise<{
    url: string;
    title: string;
    viewport: Viewport;
    viewportMode: ViewportMode;
    consoleErrors: number;
    networkErrors: number;
    lastDialog: string | null;
  }> {
    const url = await evalOnSurface<string>(surface, "location.href").catch(() => this._status.url);
    const title = await evalOnSurface<string>(surface, "document.title").catch(() => this._status.title);
    return {
      url,
      title,
      viewport: { ...this._status.viewport },
      viewportMode: this._status.viewportMode,
      consoleErrors: this._status.errorCount,
      networkErrors: this._status.networkErrorCount,
      lastDialog: this._status.lastDialog,
    };
  }

  private async evalInternalScript<T>(surface: WebSurface, script: string, refForError?: string): Promise<T> {
    try {
      return await evalOnSurface<T>(surface, script);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes("STALE_REF:")) {
        throw new BrowserError("stale_ref", `Element ref "${refForError ?? ""}" is not available or detached. Call read to obtain fresh refs.`);
      }
      if (error instanceof BrowserError) throw error;
      throw new BrowserError("action_failed", msg);
    }
  }

  private buildNavigateResult(action: string, status: number | null): z.infer<typeof BrowserNavigate.schema> {
    return {
      action,
      url: this._status.url,
      title: this._status.title,
      status,
      viewport: { ...this._status.viewport },
      viewportMode: this._status.viewportMode,
      mobile: this._status.mobile,
      colorScheme: this._status.colorScheme,
      canGoBack: this._status.canGoBack,
      canGoForward: this._status.canGoForward,
      consoleErrors: this._status.errorCount,
      networkErrors: this._status.networkErrorCount,
    };
  }

  private buildActResult(
    action: string,
    beforeUrl: string,
    url: string,
    title: string,
    beforeConsoleId: number,
    beforeNetworkId: number,
  ): z.infer<typeof BrowserAct.schema> {
    const newConsoleErrors = this.consoleEntries
      .filter(entry => entry.id > beforeConsoleId && (entry.level === "error" || entry.level === "pageerror"))
      .slice(-5)
      .map(entry => entry.text);
    const newNetworkErrors = this.networkEntries
      .filter(entry => entry.id > beforeNetworkId && (entry.error !== null || (entry.status !== null && entry.status >= 400)))
      .slice(-5)
      .map(entry => `[#${entry.id}] ${entry.method} ${entry.error ?? entry.status} ${entry.url}`);
    return {
      action,
      url,
      title,
      navigated: url !== beforeUrl,
      dialog: this.lastActDialog,
      newConsoleErrors,
      newNetworkErrors,
    };
  }

  private getNetworkIdleSnapshot(): NetworkIdleSnapshot {
    let inFlight = 0;
    for (const type of this.inFlightRequests.values()) {
      if (!isStreamingResourceType(type)) inFlight++;
    }
    return { inFlight, lastActivityAt: this.lastNetworkActivityAt };
  }

  private async waitForNonStreamingIdle(timeoutMs: number, signal: AbortSignal): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      signal.throwIfAborted();
      const snap = this.getNetworkIdleSnapshot();
      if (snap.inFlight === 0 && Date.now() - snap.lastActivityAt >= NETWORK_IDLE_QUIET_MS) {
        return;
      }
      if (Date.now() >= deadline) {
        throw new BrowserError("timeout", `Timed out after ${timeoutMs}ms waiting for network idle.`);
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        }, 100);
        const onAbort = () => {
          clearTimeout(timer);
          reject(new BrowserError("cancelled", "The browser operation was cancelled."));
        };
        signal.addEventListener("abort", onAbort, { once: true });
      });
    }
  }

  private waitForNetworkRequest(
    predicate: (entry: { url: string; status: number | null; ok: boolean | null; error: string | null }) => boolean,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<{ url: string; status: number | null }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        this.networkWaiters.delete(waiter);
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      };
      const waiter: NetworkWaiter = {
        predicate,
        resolve: hit => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(hit);
        },
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new BrowserError("cancelled", "The browser operation was cancelled."));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new BrowserError("timeout", `Timed out after ${timeoutMs}ms waiting for matching network request.`));
      }, timeoutMs);

      this.networkWaiters.add(waiter);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  private notifyNetworkWaiters(entry: NetworkEntry): void {
    if (this.networkWaiters.size === 0) return;
    for (const waiter of [...this.networkWaiters]) {
      if (waiter.predicate(entry)) {
        waiter.resolve({ url: entry.url, status: entry.status });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Host WebSurface lifecycle, CDP bindings & streaming
  // -------------------------------------------------------------------------

  private async launchPage(): Promise<void> {
    if (!this.webSurfaces.available) {
      const message = "Built-in browser surfaces are not available in this host environment.";
      this.patchStatus({ state: "error", error: message, available: false });
      throw new BrowserError("unavailable", message);
    }

    const activeViewer = this.primaryActiveViewer();
    const initialViewport: Viewport = this._status.viewportMode === "fixed"
      ? this._status.viewport
      : activeViewer
        ? {
            width: Math.max(200, Math.min(3840, activeViewer.width)),
            height: Math.max(160, Math.min(2160, activeViewer.height)),
          }
        : this._status.viewport;
    if (this._status.viewportMode === "auto" && activeViewer) {
      this.dpr = Math.max(1, Math.min(3, activeViewer.dpr));
    }
    this.patchStatus({ state: "starting", error: null, viewport: initialViewport });

    const targetUrl = this._status.url || this.initialConfig.url;
    const initialUrl = targetUrl && targetUrl !== "about:blank" ? normalizeUrl(targetUrl) : "about:blank";
    let surface: WebSurface;
    try {
      surface = await this.webSurfaces.create({
        partition: SHARED_PARTITION,
        url: "about:blank",
        viewport: { width: initialViewport.width, height: initialViewport.height, dpr: this.dpr },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.patchStatus({ state: "error", error: message, available: this.webSurfaces.available });
      throw error;
    }

    if (this.disposed) {
      await surface.close().catch(() => {});
      return;
    }

    this.surface = surface;
    this.onAliveChanged(true);
    this.surfaceUnsub = surface.onEvent(event => this.handleHostSurfaceEvent(event));

    await surface.cdp("Runtime.enable").catch(() => {});
    await surface.cdp("Network.enable").catch(() => {});
    await surface.cdp("Page.enable").catch(() => {});
    await surface.cdp("Runtime.addBinding", { name: IME_BINDING }).catch(() => {});
    await surface.cdp("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_INTERACTION_SCRIPT }).catch(() => {});
    await surface.cdp("Runtime.evaluate", { expression: PAGE_INTERACTION_SCRIPT }).catch(() => {});
    if (this._status.mobile) {
      await surface.cdp("Emulation.setTouchEmulationEnabled", { enabled: true }).catch(() => {});
    }
    if (this._status.colorScheme !== "no-preference") {
      await this.applyColorScheme(this._status.colorScheme);
    }

    this.broadcastSurfaceId(surface.id);
    await this.syncStream(true);

    if (initialUrl !== "about:blank") {
      this.patchStatus({ state: "navigating", url: initialUrl, error: null, available: true });
      try {
        await surface.navigate(initialUrl, { waitUntil: "domcontentloaded", timeoutMs: 30_000 });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.patchStatus({ state: "ready", error: message, available: true });
        return;
      }
    }

    const url = await evalOnSurface<string>(surface, "location.href").catch(() => initialUrl);
    const title = await evalOnSurface<string>(surface, "document.title").catch(() => "");
    this.patchStatus({ state: "ready", url, title, error: null, available: true });
  }

  private handleHostSurfaceEvent(event: WebSurfaceEvent): void {
    switch (event.kind) {
      case "cursor":
        if (event.cursor !== this.lastCursor) {
          this.lastCursor = event.cursor;
          for (const viewer of this.viewers.keys()) {
            try { viewer.send({ type: "cursor", cursor: event.cursor }); } catch { /* closed */ }
          }
        }
        return;
      case "navigated":
        if (typeof event.status === "number") {
          this.lastMainFrameStatus = event.status;
        }
        this.patchStatus({ url: event.url, canGoBack: event.canGoBack, canGoForward: event.canGoForward });
        return;
      case "title":
        this.patchStatus({ title: event.title });
        return;
      case "loading":
        this.patchStatus({ state: event.loading ? "navigating" : "ready" });
        return;
      case "popup":
        if (this.surface && event.url && event.url !== "about:blank") {
          void this.surface.navigate(event.url).catch(() => {});
        }
        return;
      case "frame":
        for (const [viewer, state] of this.viewers.entries()) {
          if (!state.active || state.liveSurface) continue;
          try {
            viewer.send({ type: "frame", data: event.data, width: event.width, height: event.height });
          } catch { /* closed */ }
        }
        return;
      case "closed":
        if (this.surface) {
          this.surface = null;
          this.surfaceUnsub?.();
          this.surfaceUnsub = null;
          this.streamTarget = "none";
          this.hostRequestMap.clear();
          this.inFlightRequests.clear();
          this.onAliveChanged(false);
          this.broadcastSurfaceId(null);
          if (!this.disposed) {
            this.patchStatus({ state: "inactive", canGoBack: false, canGoForward: false });
          }
        }
        return;
      case "cdp":
        this.handleHostCdpEvent(event.method, event.params);
        return;
    }
  }

  private handleHostCdpEvent(method: string, rawParams: unknown): void {
    const params = (rawParams && typeof rawParams === "object" ? rawParams : {}) as Record<string, unknown>;
    if (method === "Runtime.bindingCalled") {
      if (params.name === IME_BINDING && typeof params.payload === "string") {
        this.handleImeBinding(params.payload);
      }
      return;
    }
    if (method === "Page.javascriptDialogOpening") {
      const dialogType = typeof params.type === "string" ? params.type : "alert";
      const message = typeof params.message === "string" ? params.message : "";
      const label = `[${dialogType}] ${message}`;
      this.lastActDialog = label;
      this.patchStatus({ lastDialog: label });
      const policy = this.nextDialog;
      this.nextDialog = null;
      void this.surface?.cdp("Page.handleJavaScriptDialog", {
        accept: policy?.action === "accept",
        ...(policy?.text !== undefined ? { promptText: policy.text } : {}),
      }).catch(() => {});
      return;
    }
    if (method === "Runtime.consoleAPICalled") {
      const type = typeof params.type === "string" ? params.type : "log";
      const args = Array.isArray(params.args) ? params.args : [];
      const text = args
        .map(item => formatCdpRemoteObject(item as CdpRemoteObject))
        .join(" ")
        .slice(0, 2000);
      const location = formatCdpLocation(params.stackTrace);
      this.pushConsole({ id: ++this.logSeq, timestamp: Date.now(), level: type, text, location });
      return;
    }
    if (method === "Runtime.exceptionThrown") {
      const details = params.exceptionDetails as {
        text?: string;
        url?: string;
        lineNumber?: number;
        columnNumber?: number;
        stackTrace?: unknown;
        exception?: { description?: string };
      } | undefined;
      const text = (details?.exception?.description || details?.text || "Uncaught exception").slice(0, 2000);
      let location = formatCdpLocation(details?.stackTrace);
      if (!location && details?.url) {
        const line = typeof details.lineNumber === "number" ? details.lineNumber + 1 : null;
        const col = typeof details.columnNumber === "number" ? details.columnNumber + 1 : null;
        location = line !== null ? `${details.url}:${line}${col !== null ? `:${col}` : ""}` : details.url;
      }
      this.pushConsole({ id: ++this.logSeq, timestamp: Date.now(), level: "pageerror", text, location });
      return;
    }
    if (method === "Network.requestWillBeSent") {
      const requestId = typeof params.requestId === "string" ? params.requestId : "";
      const req = params.request as { method?: string; url?: string; headers?: unknown; postData?: string } | undefined;
      if (!requestId || !req) return;
      const resourceType = typeof params.type === "string" ? params.type.toLowerCase() : "other";
      const id = ++this.logSeq;
      this.hostRequestMap.set(requestId, { id, start: Date.now(), resourceType });
      this.inFlightRequests.set(requestId, resourceType);
      this.lastNetworkActivityAt = Date.now();
      if (this.hostRequestMap.size > MAX_LOG_ENTRIES * 2) {
        const oldest = this.hostRequestMap.keys().next().value;
        if (oldest) {
          this.hostRequestMap.delete(oldest);
          this.inFlightRequests.delete(oldest);
        }
      }
      const postData = typeof req.postData === "string" ? req.postData.slice(0, MAX_REQUEST_BODY_CHARS) : null;
      this.pushNetwork(
        {
          id,
          timestamp: Date.now(),
          method: req.method ?? "GET",
          url: (req.url ?? "").slice(0, 2000),
          resourceType,
          status: null,
          ok: null,
          error: null,
          durationMs: null,
        },
        {
          cdpRequestId: requestId,
          statusText: null,
          mimeType: null,
          requestHeaders: normalizeHeaders(req.headers),
          requestBody: postData,
          responseHeaders: {},
          responseBody: null,
          bodyTruncated: false,
          bodyFetched: false,
        },
      );
      return;
    }
    if (method === "Network.responseReceived") {
      const requestId = typeof params.requestId === "string" ? params.requestId : "";
      const info = this.hostRequestMap.get(requestId);
      const res = params.response as { status?: number; statusText?: string; headers?: unknown; mimeType?: string } | undefined;
      if (!info || !res || typeof res.status !== "number") return;
      const status = res.status;
      if (info.resourceType === "document" && this.lastMainFrameStatus === null) {
        this.lastMainFrameStatus = status;
      }
      const detail = this.networkDetails.get(info.id);
      if (detail) {
        detail.statusText = typeof res.statusText === "string" ? res.statusText : null;
        detail.mimeType = typeof res.mimeType === "string" ? res.mimeType : null;
        detail.responseHeaders = normalizeHeaders(res.headers);
      }
      this.updateNetwork(info.id, entry => ({
        ...entry,
        status,
        ok: status >= 200 && status < 400,
        durationMs: Date.now() - info.start,
      }));
      return;
    }
    if (method === "Network.loadingFinished") {
      const requestId = typeof params.requestId === "string" ? params.requestId : "";
      if (requestId) {
        this.inFlightRequests.delete(requestId);
        this.lastNetworkActivityAt = Date.now();
        const info = this.hostRequestMap.get(requestId);
        if (info) {
          const entry = this.networkEntries.find(item => item.id === info.id);
          if (entry) this.notifyNetworkWaiters(entry);
        }
      }
      return;
    }
    if (method === "Network.loadingFailed") {
      const requestId = typeof params.requestId === "string" ? params.requestId : "";
      this.inFlightRequests.delete(requestId);
      this.lastNetworkActivityAt = Date.now();
      const info = this.hostRequestMap.get(requestId);
      if (!info) return;
      const errorText = typeof params.errorText === "string" ? params.errorText : "failed";
      const canceled = params.canceled === true || errorText === "net::ERR_ABORTED";
      const updated = this.updateNetwork(info.id, entry => ({
        ...entry,
        ok: canceled ? null : false,
        error: errorText,
        durationMs: Date.now() - info.start,
      }));
      if (updated) this.notifyNetworkWaiters(updated);
    }
  }

  private handleImeBinding(payload: string): void {
    try {
      const parsed = JSON.parse(payload) as ImeAnchor;
      this.lastIme = {
        active: !!parsed.active,
        x: Math.max(0, Math.round(parsed.x || 0)),
        y: Math.max(0, Math.round(parsed.y || 0)),
        width: Math.max(0, Math.round(parsed.width || 0)),
        height: Math.max(0, Math.round(parsed.height || 0)),
      };
      for (const viewer of this.viewers.keys()) {
        try { viewer.send({ type: "ime", ...this.lastIme }); } catch { /* closed */ }
      }
    } catch {
      /* Ignore malformed IME JSON. */
    }
  }

  private async handleViewerMessage(viewer: BrowserViewer, message: BrowserUp): Promise<void> {
    switch (message.type) {
      case "refresh":
        viewer.send({ type: "status", status: this._status });
        viewer.send({ type: "logs", console: this.consoleEntries, network: this.networkEntries });
        viewer.send({ type: "cursor", cursor: this.lastCursor });
        viewer.send({ type: "ime", ...this.lastIme });
        viewer.send({ type: "surface", surfaceId: this.surface?.id ?? null });
        if (this.surface) {
          await this.syncStream(true);
        }
        return;
      case "viewer": {
        const prev = this.viewers.get(viewer);
        const becameActive = message.active && (!prev || !prev.active);
        this.viewers.set(viewer, {
          width: Math.max(0, Math.round(message.width)),
          height: Math.max(0, Math.round(message.height)),
          dpr: Math.max(1, Math.min(3, message.dpr || 1)),
          active: message.active,
          liveSurface: message.liveSurface ?? prev?.liveSurface ?? false,
          updatedAt: Date.now(),
        });
        await this.syncViewportFromViewers();
        if (becameActive && this.surface) {
          viewer.send({ type: "surface", surfaceId: this.surface.id });
        }
        return;
      }
      case "viewport":
        await this.setViewport({ width: message.width, height: message.height });
        return;
      case "viewport-mode":
        if (message.mode === "auto") {
          await this.setViewportMode("auto");
        } else {
          await this.setViewportMode("fixed", {
            width: message.width,
            height: message.height,
            mobile: message.mobile,
            dpr: message.dpr,
          });
        }
        return;
      case "color-scheme":
        await this.setColorScheme(message.colorScheme);
        return;
      case "navigate": {
        const normalized = normalizeUrl(message.url);
        this.patchStatus({ url: normalized, error: null });
        if (!this.surface) {
          await this.start();
          return;
        }
        this.patchStatus({ state: "navigating", error: null });
        try {
          await this.surface.navigate(normalized, { waitUntil: "domcontentloaded", timeoutMs: 30_000 });
        } catch (error) {
          this.patchStatus({ state: "ready", error: error instanceof Error ? error.message : String(error) });
        }
        const url = await evalOnSurface<string>(this.surface, "location.href").catch(() => normalized);
        const title = await evalOnSurface<string>(this.surface, "document.title").catch(() => this._status.title);
        this.patchStatus({ state: "ready", url, title });
        return;
      }
      case "nav": {
        if (!this.surface) return;
        if (message.action === "stop") {
          await this.surface.stop().catch(() => {});
          this.patchStatus({ state: "ready" });
          return;
        }
        this.patchStatus({ state: "navigating", error: null });
        try {
          if (message.action === "back") await this.surface.goBack({ waitUntil: "domcontentloaded", timeoutMs: 15_000 });
          else if (message.action === "forward") await this.surface.goForward({ waitUntil: "domcontentloaded", timeoutMs: 15_000 });
          else await this.surface.reload({ waitUntil: "domcontentloaded", ignoreCache: message.ignoreCache, timeoutMs: 30_000 });
        } catch (error) {
          this.patchStatus({ error: error instanceof Error ? error.message : String(error) });
        }
        this.patchStatus({ state: "ready" });
        return;
      }
      case "mouse": {
        if (!this.surface) return;
        await this.surface.sendMouse({
          action: message.action,
          x: message.x,
          y: message.y,
          button: message.button,
          buttons: message.buttons,
          clickCount: message.clickCount,
          deltaX: message.deltaX,
          deltaY: message.deltaY,
          modifiers: message.modifiers,
        }).catch(() => {});
        return;
      }
      case "key": {
        if (!this.surface) return;
        await this.surface.sendKey({
          action: message.action,
          key: message.key,
          code: message.code,
          text: message.text,
          keyCode: message.keyCode,
          modifiers: message.modifiers,
          commands: message.commands,
        }).catch(() => {});
        return;
      }
      case "clipboard": {
        if (!this.surface) return;
        const text = await this.surface.edit(message.action).catch(() => "");
        if (typeof text === "string" && text) {
          try { viewer.send({ type: "clipboard", text }); } catch { /* closed */ }
        }
        return;
      }
    }
  }

  private primaryActiveViewer(): ViewerState | null {
    let chosen: ViewerState | null = null;
    for (const viewer of this.viewers.values()) {
      if (!viewer.active || viewer.width <= 0 || viewer.height <= 0) continue;
      if (!chosen) {
        chosen = viewer;
        continue;
      }
      const area = viewer.width * viewer.height;
      const chosenArea = chosen.width * chosen.height;
      if (area > chosenArea || (area === chosenArea && viewer.updatedAt > chosen.updatedAt)) {
        chosen = viewer;
      }
    }
    return chosen;
  }

  private async syncViewportFromViewers(): Promise<void> {
    if (this._status.viewportMode === "fixed") {
      await this.syncStream();
      return;
    }
    const primary = this.primaryActiveViewer();
    if (primary) {
      await this.setViewport({ width: primary.width, height: primary.height }, primary.dpr, false);
    } else {
      await this.syncStream();
    }
  }

  private async syncStream(forceRestart = false): Promise<void> {
    if (!this.surface) return;
    const activeViewers = [...this.viewers.values()].filter(v => v.active && v.width > 0 && v.height > 0);
    if (activeViewers.length === 0) {
      if (this.streamTarget !== "none") {
        this.streamTarget = "none";
        await this.surface.setStreaming(false).catch(() => {});
      }
      return;
    }
    const hasDesktop = activeViewers.some(v => v.liveSurface);
    const hasRemote = activeViewers.some(v => !v.liveSurface);
    const nextTarget: "desktop" | "encoded" | "both" = hasDesktop && hasRemote ? "both" : hasDesktop ? "desktop" : "encoded";
    if (!forceRestart && this.streamTarget === nextTarget) return;
    this.streamTarget = nextTarget;
    await this.surface.setStreaming(true, { target: nextTarget, frameRate: 60 }).catch(() => {});
  }

  private async withAbort<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    let onAbort: (() => void) | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(new BrowserError("cancelled", "The browser operation was cancelled."));
          signal.addEventListener("abort", onAbort, { once: true });
        }),
      ]);
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  }

  private pushConsole(entry: ConsoleEntry): void {
    this.consoleEntries.push(entry);
    if (this.consoleEntries.length > MAX_LOG_ENTRIES) {
      this.consoleEntries = this.consoleEntries.slice(-MAX_LOG_ENTRIES);
    }
    this.syncLogCounts();
    this.broadcastLogs();
  }

  private pushNetwork(entry: NetworkEntry, detail: InternalNetworkDetail): void {
    this.networkEntries.push(entry);
    this.networkDetails.set(entry.id, detail);
    if (this.networkEntries.length > MAX_LOG_ENTRIES) {
      const dropped = this.networkEntries.slice(0, this.networkEntries.length - MAX_LOG_ENTRIES);
      for (const item of dropped) this.networkDetails.delete(item.id);
      this.networkEntries = this.networkEntries.slice(-MAX_LOG_ENTRIES);
    }
    this.syncLogCounts();
    this.broadcastLogs();
  }

  private updateNetwork(id: number, updater: (entry: NetworkEntry) => NetworkEntry): NetworkEntry | null {
    const idx = this.networkEntries.findIndex(item => item.id === id);
    if (idx === -1) return null;
    const next = updater(this.networkEntries[idx]!);
    this.networkEntries[idx] = next;
    this.syncLogCounts();
    this.broadcastLogs();
    return next;
  }

  private syncLogCounts(): void {
    const errorCount = this.consoleEntries.filter(e => e.level === "error" || e.level === "pageerror").length;
    const networkErrorCount = this.networkEntries.filter(e =>
      (e.error !== null && e.error !== "net::ERR_ABORTED") || (e.status !== null && e.status >= 400),
    ).length;
    this.patchStatus({
      consoleCount: this.consoleEntries.length,
      errorCount,
      networkCount: this.networkEntries.length,
      networkErrorCount,
    });
  }

  private patchStatus(patch: Partial<BrowserStatus>): void {
    this._status = { ...this._status, ...patch };
    this.broadcastStatus();
  }

  private broadcastSurfaceId(surfaceId: string | null): void {
    for (const viewer of this.viewers.keys()) {
      try { viewer.send({ type: "surface", surfaceId }); } catch { /* closed */ }
    }
  }

  private broadcastStatus(): void {
    for (const viewer of this.viewers.keys()) {
      try { viewer.send({ type: "status", status: this._status }); } catch { /* closed */ }
    }
  }

  private broadcastLogs(): void {
    for (const viewer of this.viewers.keys()) {
      try { viewer.send({ type: "logs", console: this.consoleEntries, network: this.networkEntries }); } catch { /* closed */ }
    }
  }
}
