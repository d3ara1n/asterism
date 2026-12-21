import { describe, expect, it, vi } from "vitest";
import type { ModelResponse, UsageItem } from "@asterism-app/sdk/contracts";
import { UsageQueryError, type LanguageModelProviderInfo, type LanguageModelProviderServices, type UsageProvider, type UsageProviderServices } from "@asterism-app/sdk/runtime";
import { waitForUsage, ProviderUsageService } from "./usage.ts";

const items: UsageItem[] = [{ id: "quota", label: "Quota", scope: "connection", type: "quota", category: "rate_limit",
  value: { type: "ratio", remaining: 0.4 }, window: { mode: "unknown", periodSeconds: null, resetAt: null } }];
function setup(provider: UsageProvider, settings: Partial<LanguageModelProviderInfo> = {}) {
  let connection: LanguageModelProviderInfo = { id: "p", name: "P", protocol: "openai-chat", baseUrl: "https://example.test/v1",
    auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: provider.id, ...settings };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const credential = vi.fn(async () => ({ kind: "api_key" as const, key: "private-key" }));
  const languageModelProviders: LanguageModelProviderServices = { list: () => [connection], get: () => connection, presets: () => [], credential, subscribe };
  const usageProviders: UsageProviderServices = { list: () => [], get: () => provider, subscribe };
  const changed = vi.fn();
  const usage = new ProviderUsageService(languageModelProviders, usageProviders, { onChange: changed });
  return { usage, credential, changed, response: (): ModelResponse => ({ connection: { id: connection.id },
    endpoint: connection.baseUrl, model: "model", receivedAt: Date.now(), status: 429, headers: { quota: "yes" } }),
    change(next = provider) {
      provider = next;
      connection = { ...connection, baseUrl: "https://new.test/v1", usage: provider.id };
      for (const listener of listeners) listener();
    } };
}

describe("shared provider usage", () => {
  // Reject transport before even credential commands can run, rather than reporting it as an upstream/network failure.
  it("rejects remote HTTP API-key usage before retrieving credentials or invoking the provider", async () => {
    const query = vi.fn(async () => items);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fixture = setup({ id: "q", label: "Q", query }, { baseUrl: "http://example.test/v1" });
    try {
      expect(await fixture.usage.query("p")).toMatchObject({ state: "error", error: "configuration", items: [] });
      expect(fixture.credential).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    } finally { fixture.usage.close(); warning.mockRestore(); }
  });
  // The shared boundary must retain HTTPS, local development, and explicitly unauthenticated connection support.
  it.each([
    { baseUrl: "https://example.test/v1", auth: "api_key" as const },
    { baseUrl: "http://127.0.0.1:8080/v1", auth: "api_key" as const },
    { baseUrl: "http://example.test/v1", auth: "none" as const },
  ])("queries allowed transport $baseUrl ($auth)", async settings => {
    const query = vi.fn(async () => items);
    const fixture = setup({ id: "q", label: "Q", query }, settings);
    try {
      expect(await fixture.usage.query("p")).toMatchObject({ state: "ready", items });
      expect(fixture.credential).toHaveBeenCalledOnce();
      expect(query).toHaveBeenCalledOnce();
    } finally { fixture.usage.close(); }
  });
  it("shares a cached reading, doubles the lifetime across identical refreshes, and returns to three minutes on change", async () => {
    const balance = { id: "balance", type: "balance", scope: "account", label: "Balance",
      unit: { type: "currency", code: "USD" }, remaining: 25 } as const;
    const two = [...items, balance];
    const query = vi.fn(async (): Promise<UsageItem[]> => two)
      .mockResolvedValueOnce(two).mockResolvedValueOnce(two.toReversed());
    const fixture = setup({ id: "q", label: "Q", query });
    try {
      const first = await fixture.usage.query("p");
      expect(first.expiresAt! - first.updatedAt!).toBe(180_000);
      expect(await fixture.usage.query("p")).toEqual(first);
      expect(query).toHaveBeenCalledOnce();
      for (const minutes of [6, 12, 24, 48, 96, 192]) {
        const next = await fixture.usage.query("p", { refresh: true });
        expect(next.expiresAt! - next.updatedAt!).toBe(minutes * 60_000);
      }
      query.mockResolvedValueOnce([...items, { ...balance, remaining: 24 }]);
      const changed = await fixture.usage.query("p", { refresh: true });
      expect(changed.expiresAt! - changed.updatedAt!).toBe(180_000);
    } finally { fixture.usage.close(); }
  });
  it("preserves the successful deadline through refresh failure without advancing the lifetime", async () => {
    const query = vi.fn(async () => items);
    const fixture = setup({ id: "q", label: "Q", query });
    try {
      const first = await fixture.usage.query("p");
      query.mockRejectedValueOnce(new UsageQueryError("rate_limit"));
      expect(await fixture.usage.query("p", { refresh: true })).toEqual({ ...first, state: "error", error: "rate_limit" });
      const recovered = await fixture.usage.query("p", { refresh: true });
      expect(recovered.expiresAt! - recovered.updatedAt!).toBe(360_000);
    } finally { fixture.usage.close(); }
  });
  it("tolerates resetAt jitter within a minute during backoff and resets lifetime on larger window shifts", async () => {
    const resetAt = 1_800_000_000_000;
    const withReset = (ts: number): UsageItem[] => [{
      id: "quota", label: "Quota", scope: "plan", type: "quota", category: "allowance",
      value: { type: "ratio", remaining: 0.7 }, window: { mode: "rolling", periodSeconds: 18_000, resetAt: ts },
    }];
    const query = vi.fn(async () => withReset(resetAt))
      .mockResolvedValueOnce(withReset(resetAt))
      .mockResolvedValueOnce(withReset(resetAt + 45_000))
      .mockResolvedValueOnce(withReset(resetAt + 120_000));
    const fixture = setup({ id: "q", label: "Q", query });
    try {
      const first = await fixture.usage.query("p");
      expect(first.expiresAt! - first.updatedAt!).toBe(180_000);
      const jittered = await fixture.usage.query("p", { refresh: true });
      expect(jittered.expiresAt! - jittered.updatedAt!).toBe(360_000);
      const shifted = await fixture.usage.query("p", { refresh: true });
      expect(shifted.expiresAt! - shifted.updatedAt!).toBe(180_000);
    } finally { fixture.usage.close(); }
  });
  // A remote failure is not a local transport rejection, and an unsupported operation retains its existing category.
  it.each([
    { failure: new TypeError("fetch failed"), expected: "network" },
    { failure: new UsageQueryError("unsupported"), expected: "unsupported" },
  ])("keeps query failures classified as $expected", async ({ failure, expected }) => {
    const fixture = setup({ id: "q", label: "Q", query: async () => { throw failure; } });
    try {
      expect(await fixture.usage.query("p")).toMatchObject({ state: "error", error: expected });
    } finally { fixture.usage.close(); }
  });
  // A canceled wait must still handle rejection of the original Promise to avoid unhandledRejection.
  it("a canceled wait still handles asynchronous rejection", async () => {
    const reason = new Error("cancelled");
    await expect(waitForUsage(Promise.reject(new Error("credential failed")), AbortSignal.abort(reason))).rejects.toBe(reason);
    await new Promise<void>(resolve => setImmediate(resolve));
  });
  // Shutdown occurs between query queuing and credential retrieval; the credential service must no longer be accessed.
  it("immediate shutdown prevents credential reads that have not started", async () => {
    const fixture = setup({ id: "q", label: "Q", query: async () => [] });
    const pending = fixture.usage.query("p");
    fixture.usage.close();
    expect(await pending).toMatchObject({ state: "error", error: "unavailable", items: [] });
    expect(fixture.credential).not.toHaveBeenCalled();
  });
  // Reading passive sources retrieves no credentials; null retains existing data, and an empty list clears it. Parsing errors do not affect the Agent's consumption of model results.
  it("updates after the caller supplies a response, retains data when none is supplied, and preserves reported data while isolating errors", async () => {
    const parseHeaders = vi.fn((): UsageItem[] | null => items);
    const fixture = setup({ id: "headers", label: "Headers", source: "headers", parseHeaders }, { baseUrl: "http://example.test/v1" });
    try {
      expect(await fixture.usage.query("p", { refresh: true })).toMatchObject({ state: "waiting", items: [] });
      fixture.usage.consume(fixture.response());
      const first = await fixture.usage.query("p");
      expect(first).toMatchObject({ source: "headers", model: "model", state: "ready", items });
      expect(fixture.credential).not.toHaveBeenCalled();
      expect(parseHeaders.mock.calls[0]).toEqual([expect.objectContaining({ status: 429, headers: { quota: "yes" } })]);
      parseHeaders.mockReturnValueOnce(null);
      fixture.usage.consume(fixture.response());
      expect(await fixture.usage.query("p")).toEqual(first);
      parseHeaders.mockImplementationOnce(() => { throw new UsageQueryError("protocol"); });
      expect(() => fixture.usage.consume(fixture.response())).not.toThrow();
      expect(await fixture.usage.query("p")).toMatchObject({ state: "error", error: "protocol", items });
      parseHeaders.mockReturnValueOnce([]);
      fixture.usage.consume(fixture.response());
      expect(await fixture.usage.query("p")).toMatchObject({ state: "ready", items: [] });
    } finally { fixture.usage.close(); }
  });
  // Responses use the connection's current usage configuration; changes to the endpoint captured by the request do not invalidate returned results.
  it("connection changes clear the cache, and late responses are still consumed using the current catalog", async () => {
    const parseHeaders = vi.fn(() => items);
    const fixture = setup({ id: "headers", label: "Headers", source: "headers", parseHeaders });
    try {
      const response = fixture.response();
      fixture.change();
      expect(await fixture.usage.query("p")).toMatchObject({ state: "waiting", items: [] });
      fixture.usage.consume(response);
      expect(parseHeaders).toHaveBeenCalledOnce();
      expect(await fixture.usage.query("p")).toMatchObject({ state: "ready", items });
    } finally { fixture.usage.close(); }
  });
  it("selectively invalidates only the changed provider config without clearing unrelated providers", async () => {
    const queryA = vi.fn(async () => items);
    const queryB = vi.fn(async () => items);
    const connections: Record<string, LanguageModelProviderInfo> = {
      a: { id: "a", name: "A", protocol: "openai-chat", baseUrl: "https://a.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "ua" },
      b: { id: "b", name: "B", protocol: "openai-chat", baseUrl: "https://b.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "ub" },
    };
    const configListeners = new Set<(id: string | null) => void>();
    const changed = vi.fn();
    const providers: Record<string, UsageProvider> = {
      ua: { id: "ua", label: "UA", query: queryA },
      ub: { id: "ub", label: "UB", query: queryB },
    };
    const usage = new ProviderUsageService(
      { list: () => Object.values(connections), get: id => connections[id] ?? null, presets: () => [], credential: async () => ({ kind: "api_key", key: "k" }), subscribe: () => () => {} },
      { list: () => Object.values(providers).map(p => ({ id: p.id, label: p.label, owner: "test", source: "query" as const })), get: id => providers[id] ?? null, subscribe: () => () => {} },
      { onChange: changed, subscribeProviderConfig: listener => { configListeners.add(listener); return () => { configListeners.delete(listener); }; } },
    );
    try {
      await usage.query("a");
      await usage.query("b");
      expect(queryA).toHaveBeenCalledTimes(1);
      expect(queryB).toHaveBeenCalledTimes(1);

      for (const listener of configListeners) listener("a");
      expect(changed).toHaveBeenCalledWith("a");
      expect(changed).not.toHaveBeenCalledWith(null);

      await usage.query("a");
      await usage.query("b");
      expect(queryA).toHaveBeenCalledTimes(2);
      expect(queryB).toHaveBeenCalledTimes(1);
    } finally { usage.close(); }
  });
  it("selectively invalidates only connections whose usage provider changed in the catalog", async () => {
    const queryA = vi.fn(async () => items);
    const queryB = vi.fn(async () => items);
    const connections: LanguageModelProviderInfo[] = [
      { id: "a", name: "A", protocol: "openai-chat", baseUrl: "https://a.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "ua" },
      { id: "b", name: "B", protocol: "openai-chat", baseUrl: "https://b.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "ub" },
    ];
    let catalog = [
      { id: "ua", label: "UA", owner: "p1", source: "query" as const },
      { id: "ub", label: "UB", owner: "p2", source: "query" as const },
    ];
    const extListeners = new Set<() => void>();
    const changed = vi.fn();
    const providers: Record<string, UsageProvider> = {
      ua: { id: "ua", label: "UA", query: queryA },
      ub: { id: "ub", label: "UB", query: queryB },
    };
    const usage = new ProviderUsageService(
      { list: () => connections, get: id => connections.find(c => c.id === id) ?? null, presets: () => [], credential: async () => ({ kind: "api_key", key: "k" }), subscribe: () => () => {} },
      { list: () => catalog, get: id => providers[id] ?? null, subscribe: listener => { extListeners.add(listener); return () => { extListeners.delete(listener); }; } },
      { onChange: changed },
    );
    try {
      await usage.query("a");
      await usage.query("b");
      // Preset-only or unrelated usage provider addition leaves existing caches intact.
      catalog = [...catalog, { id: "uc", label: "UC", owner: "p3", source: "query" as const }];
      for (const listener of extListeners) listener();
      expect(changed).not.toHaveBeenCalled();

      await usage.query("a");
      await usage.query("b");
      expect(queryA).toHaveBeenCalledTimes(1);
      expect(queryB).toHaveBeenCalledTimes(1);

      // Updating ua invalidates only connection a.
      catalog = [{ id: "ua", label: "UA", owner: "p1-new", source: "query" as const }, catalog[1]!, catalog[2]!];
      for (const listener of extListeners) listener();
      expect(changed).toHaveBeenCalledWith("a");
      expect(changed).not.toHaveBeenCalledWith("b");

      await usage.query("a");
      await usage.query("b");
      expect(queryA).toHaveBeenCalledTimes(2);
      expect(queryB).toHaveBeenCalledTimes(1);
    } finally { usage.close(); }
  });
  it("seamlessly resolves the replacement query when an in-flight query is invalidated rather than surfacing unavailable", async () => {
    let firstStarted!: () => void;
    const began = new Promise<void>(resolve => { firstStarted = resolve; });
    const secondItems: UsageItem[] = [{
      id: "quota", label: "Quota", scope: "connection", type: "quota", category: "rate_limit",
      value: { type: "ratio", remaining: 0.9 }, window: { mode: "unknown", periodSeconds: null, resetAt: null },
    }];
    let attempt = 0;
    const configListeners = new Set<(id: string | null) => void>();
    const usage = new ProviderUsageService(
      {
        list: () => [{ id: "p", name: "P", protocol: "openai-chat", baseUrl: "https://example.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "q" }],
        get: () => ({ id: "p", name: "P", protocol: "openai-chat", baseUrl: "https://example.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "q" }),
        presets: () => [],
        credential: async () => ({ kind: "api_key", key: "k" }),
        subscribe: () => () => {},
      },
      {
        list: () => [{ id: "q", label: "Q", owner: "test", source: "query" }],
        get: () => ({
          id: "q", label: "Q",
          query: ({ signal }) => {
            if (++attempt === 1) {
              firstStarted();
              return new Promise<UsageItem[]>((_, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
              });
            }
            return Promise.resolve(secondItems);
          },
        }),
        subscribe: () => () => {},
      },
      { subscribeProviderConfig: listener => { configListeners.add(listener); return () => { configListeners.delete(listener); }; } },
    );
    try {
      const pending = usage.query("p");
      await began;
      for (const listener of configListeners) listener("p");
      const result = await pending;
      expect(result).toMatchObject({ state: "ready", items: secondItems, error: null });
      expect(attempt).toBe(2);
    } finally { usage.close(); }
  });
  it("does not abort shared waiters on replacement when the initiating caller cancels before invalidation", async () => {
    let firstStarted!: () => void;
    const began = new Promise<void>(resolve => { firstStarted = resolve; });
    const replacementItems: UsageItem[] = [{
      id: "quota", label: "Quota", scope: "connection", type: "quota", category: "rate_limit",
      value: { type: "ratio", remaining: 0.8 }, window: { mode: "unknown", periodSeconds: null, resetAt: null },
    }];
    let attempt = 0;
    const configListeners = new Set<(id: string | null) => void>();
    const usage = new ProviderUsageService(
      {
        list: () => [{ id: "p", name: "P", protocol: "openai-chat", baseUrl: "https://example.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "q" }],
        get: () => ({ id: "p", name: "P", protocol: "openai-chat", baseUrl: "https://example.test/v1", auth: "api_key", enabled: true, transport: "http", compaction: "summary", compatibility: [], usage: "q" }),
        presets: () => [],
        credential: async () => ({ kind: "api_key", key: "k" }),
        subscribe: () => () => {},
      },
      {
        list: () => [{ id: "q", label: "Q", owner: "test", source: "query" }],
        get: () => ({
          id: "q", label: "Q",
          query: ({ signal }) => {
            if (++attempt === 1) {
              firstStarted();
              return new Promise<UsageItem[]>((_, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
              });
            }
            return Promise.resolve(replacementItems);
          },
        }),
        subscribe: () => () => {},
      },
      { subscribeProviderConfig: listener => { configListeners.add(listener); return () => { configListeners.delete(listener); }; } },
    );
    try {
      const callerA = new AbortController();
      const abortReason = new Error("caller A cancelled");
      const waitA = usage.query("p", { signal: callerA.signal, refresh: true });
      const waitB = usage.query("p");
      await began;
      callerA.abort(abortReason);
      await expect(waitA).rejects.toBe(abortReason);
      for (const listener of configListeners) listener("p");
      expect(await waitB).toMatchObject({ state: "ready", items: replacementItems, error: null });
      expect(attempt).toBe(2);
    } finally { usage.close(); }
  });
  it("reports unavailable when provider configuration lookup throws during concurrent shutdown", async () => {
    const usage = new ProviderUsageService(
      {
        list: () => { throw new Error("Configuration store closed"); },
        get: () => { throw new Error("Configuration store closed"); },
        presets: () => [],
        credential: async () => ({ kind: "api_key", key: "k" }),
        subscribe: () => () => {},
      },
      { list: () => [], get: () => null, subscribe: () => () => {} },
    );
    try {
      const error = await usage.query("p").catch(reason => reason);
      expect(error).toBeInstanceOf(UsageQueryError);
      expect(error).toMatchObject({ code: "unavailable" });
      expect(() => usage.consume({
        connection: { id: "p" }, endpoint: "https://example.test/v1", model: "model", receivedAt: Date.now(), status: 200, headers: {},
      })).not.toThrow();
    } finally { usage.close(); }
  });
});
