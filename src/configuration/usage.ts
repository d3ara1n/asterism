import { isDeepStrictEqual } from "node:util";
import type { ModelCredential, ModelResponse, ProviderUsageState, UsageItem } from "@asterism-app/sdk/contracts";
import { UsageQueryError, type LanguageModelProviderInfo, type LanguageModelProviderServices, type UsageProviderServices } from "@asterism-app/sdk/runtime";
import { ProviderTransportError, validateProviderTransport } from "../model/provider.ts";

interface Entry { value: ProviderUsageState; attemptedAt: number; controller: AbortController; invalidated?: boolean; pending?: Promise<ProviderUsageState> }
const byId = (a: UsageItem, b: UsageItem) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
// The only ceiling is the largest epoch millisecond JavaScript can represent as a Date.
const latestDate = 8_640_000_000_000_000;
const RESET_JITTER_MS = 60_000;

function sameResetAt(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) <= RESET_JITTER_MS;
}

function sameUsageItem(a: UsageItem, b: UsageItem): boolean {
  if (a.id !== b.id || a.type !== b.type || a.scope !== b.scope || !isDeepStrictEqual(a.label, b.label)) return false;
  if (a.type === "balance") {
    return b.type === "balance" && a.remaining === b.remaining && isDeepStrictEqual(a.unit, b.unit);
  }
  return b.type === "quota"
    && a.category === b.category
    && isDeepStrictEqual(a.value, b.value)
    && a.window.mode === b.window.mode
    && a.window.periodSeconds === b.window.periodSeconds
    && sameResetAt(a.window.resetAt, b.window.resetAt);
}

function sameUsageItems(a: readonly UsageItem[], b: readonly UsageItem[]): boolean {
  if (a.length !== b.length) return false;
  const left = a.toSorted(byId), right = b.toSorted(byId);
  return left.every((item, index) => sameUsageItem(item, right[index]!));
}
/** Canceling a waiter does not end a query shared by other cards. */
export function waitForUsage<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => { cleanup(); reject(signal.reason); };
    const cleanup = () => signal.removeEventListener("abort", abort);
    work.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}
export interface ProviderUsageServiceOptions {
  onChange?: (providerId: string | null) => void;
  timeout?: number;
  baseFreshness?: number;
  subscribeProviderConfig?: (listener: (providerId: string | null) => void) => () => void;
}
/** Provider-scoped queries and cache are shared across plugin consumers. */
export class ProviderUsageService {
  private entries = new Map<string, Entry>();
  private closed = false;
  private catalog: Map<string, string>;
  private readonly changed: (providerId: string | null) => void;
  private readonly timeout: number;
  private readonly baseFreshness: number;
  private readonly unsubscribe: (() => void)[];
  constructor(
    private readonly languageModelProviders: LanguageModelProviderServices,
    private readonly usageProviders: UsageProviderServices,
    options: ProviderUsageServiceOptions = {},
  ) {
    this.changed = options.onChange ?? (() => {});
    this.timeout = options.timeout ?? 10_000;
    this.baseFreshness = options.baseFreshness ?? 3 * 60_000;
    this.catalog = this.usageCatalog();
    this.unsubscribe = [
      options.subscribeProviderConfig
        ? options.subscribeProviderConfig(id => this.invalidate(id))
        : languageModelProviders.subscribe(() => this.invalidate(null)),
      usageProviders.subscribe(() => this.onUsageProvidersChanged()),
    ];
  }
  private empty(id: string, connection: LanguageModelProviderInfo | null, source?: "query" | "headers"): ProviderUsageState {
    return { providerId: id, usage: connection?.usage ?? null,
      ...(source && { source }), state: "disabled", items: [], updatedAt: null, expiresAt: null, error: null };
  }
  async query(id: string, options: { signal?: AbortSignal; refresh?: boolean } = {}): Promise<ProviderUsageState> {
    options.signal?.throwIfAborted();
    if (this.closed) throw new UsageQueryError("unavailable");
    let connection: LanguageModelProviderInfo | null;
    try { connection = this.languageModelProviders.get(id); }
    catch { throw new UsageQueryError("unavailable"); }
    const provider = connection?.usage ? this.usageProviders.get(connection.usage) : null;
    const empty = this.empty(id, connection, provider?.source ?? (provider ? "query" : undefined));
    if (!connection?.enabled || !connection.usage) return empty;
    if (!provider) return { ...empty, state: "error", error: "unavailable" };
    let entry = this.entries.get(id);
    if (provider.source === "headers") {
      if (!entry) {
        entry = { controller: new AbortController(), attemptedAt: 0, value: { ...empty, state: "waiting" } };
        this.entries.set(id, entry);
      }
      return entry.value;
    }
    if (entry?.pending) return waitForUsage(entry.pending, options.signal);
    const now = Date.now();
    if (entry && !options.refresh && (now < (entry.value.expiresAt ?? 0)
      || (entry.value.state === "error" && now - entry.attemptedAt < this.baseFreshness))) return entry.value;
    const controller = new AbortController();
    const current: Entry = { controller, attemptedAt: now,
      value: { ...(entry?.value ?? empty), usage: provider.id, source: "query" } };
    this.entries.set(id, current);
    current.pending = Promise.resolve().then(async () => {
      const timeout = AbortSignal.timeout(this.timeout);
      const signal = AbortSignal.any([controller.signal, timeout]);
      try {
        signal.throwIfAborted();
        validateProviderTransport(connection);
        let credential: ModelCredential;
        try { credential = await waitForUsage(this.languageModelProviders.credential(connection.id, { signal }), signal); }
        catch { throw new UsageQueryError("credential"); }
        signal.throwIfAborted();
        const items = await waitForUsage(provider.query({ connection: { id, endpoint: connection.baseUrl }, credential, signal }), signal);
        signal.throwIfAborted();
        const updatedAt = Date.now();
        const previous = current.value;
        const lifetime = previous.expiresAt !== null && previous.updatedAt !== null
          && sameUsageItems(previous.items, items)
          ? 2 * (previous.expiresAt - previous.updatedAt) : this.baseFreshness;
        current.value = { ...empty, state: "ready", items, updatedAt, expiresAt: Math.min(latestDate, updatedAt + lifetime) };
      } catch (error) {
        if (current.invalidated && !this.closed) {
          current.pending = undefined;
          return this.query(id);
        }
        if (error instanceof ProviderTransportError) console.warn("Provider usage configuration rejected:", error.message);
        current.value = { ...current.value, state: "error", error: timeout.aborted ? "timeout"
          : controller.signal.aborted ? "unavailable" : error instanceof ProviderTransportError ? "configuration"
            : error instanceof UsageQueryError ? error.code : "network" };
      } finally { current.pending = undefined; }
      return current.value;
    });
    return waitForUsage(current.pending, options.signal);
  }
  /** After receiving a result, the calling Agent explicitly supplies its own response metadata. */
  consume(response: ModelResponse): void {
    if (this.closed) return;
    let connection: LanguageModelProviderInfo | null;
    try { connection = this.languageModelProviders.get(response.connection.id); }
    catch { return; }
    if (!connection?.enabled) return;
    const provider = connection.usage ? this.usageProviders.get(connection.usage) : null;
    if (provider?.source !== "headers") return;
    const previous = this.entries.get(connection.id);
    const value = { ...(previous?.value ?? this.empty(connection.id, connection, "headers")),
      usage: provider.id, source: "headers" as const };
    let next: ProviderUsageState;
    try {
      const items = provider.parseHeaders({ connection: { id: connection.id, endpoint: response.endpoint },
        model: response.model, status: response.status, receivedAt: response.receivedAt, headers: response.headers });
      if (items === null) return;
      next = { ...value, model: response.model, state: "ready", items, updatedAt: response.receivedAt, error: null };
    } catch (error) {
      next = { ...value, state: "error", error: error instanceof UsageQueryError ? error.code : "protocol" };
    }
    this.entries.set(connection.id, { value: next, attemptedAt: response.receivedAt, controller: previous?.controller ?? new AbortController() });
    this.changed(connection.id);
  }
  private usageCatalog(): Map<string, string> {
    return new Map(this.usageProviders.list().map(info => [info.id, `${info.owner}:${info.source}`]));
  }
  private onUsageProvidersChanged(): void {
    const next = this.usageCatalog();
    const affected = new Set<string>();
    for (const [id, signature] of this.catalog) {
      if (next.get(id) !== signature) affected.add(id);
    }
    for (const id of next.keys()) {
      if (!this.catalog.has(id)) affected.add(id);
    }
    this.catalog = next;
    if (!affected.size) return;
    const connectionIds = new Set<string>();
    for (const [id, entry] of this.entries) {
      if (entry.value.usage && affected.has(entry.value.usage)) connectionIds.add(id);
    }
    try {
      for (const connection of this.languageModelProviders.list()) {
        if (connection.usage && affected.has(connection.usage)) connectionIds.add(connection.id);
      }
    } catch {
      // ConfigurationService may close concurrently before plugin teardown finishes during shutdown.
    }
    for (const id of connectionIds) this.invalidate(id);
  }
  private invalidate(providerId: string | null): void {
    if (providerId === null) {
      for (const entry of this.entries.values()) {
        entry.invalidated = true;
        entry.controller.abort();
      }
      this.entries.clear();
    } else {
      const entry = this.entries.get(providerId);
      if (entry) {
        entry.invalidated = true;
        entry.controller.abort();
        this.entries.delete(providerId);
      }
    }
    if (!this.closed) this.changed(providerId);
  }
  close(): void {
    this.closed = true;
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    for (const entry of this.entries.values()) entry.controller.abort();
    this.entries.clear();
  }
}
