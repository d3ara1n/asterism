import { describe, expect, it, vi } from "vitest";
import type { SessionPreview, SessionResult } from "@asterism-app/runtime/shared/session.ts";
import { SessionPreviewCache } from "./session-preview-cache.ts";

const preview = (sessionId: string, totalCount = 1): SessionPreview => ({
  sessionId, objects: [], recent: [], resourceTitles: {},
  timelineCount: totalCount, totalCount, branchCount: totalCount > 0 ? 1 : 0, rewound: false,
});

describe("SessionPreviewCache", () => {
  it("caches previews until TTL expires or updatedAt advances, and deduplicates concurrent reads", async () => {
    let clock = 1_000;
    let resolveFirst!: (result: SessionResult) => void;
    const execute = vi.fn<() => Promise<SessionResult>>()
      .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s1", 2) } })
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s1", 3) } });

    const cache = new SessionPreviewCache(execute, 10_000, 10, () => clock);
    const p1 = cache.read("s1", "t1");
    const p2 = cache.read("s1", "t1");
    expect(execute).toHaveBeenCalledTimes(1);
    resolveFirst({ ok: true, reply: { kind: "preview", preview: preview("s1", 1) } });
    expect(await p1).toEqual(preview("s1", 1));
    expect(await p2).toEqual(preview("s1", 1));
    expect(cache.peek("s1", "t1")).toEqual(preview("s1", 1));

    // Updated session timestamp invalidates the cached entry.
    expect(cache.peek("s1", "t2")).toBeNull();
    expect(await cache.read("s1", "t2")).toEqual(preview("s1", 2));
    expect(execute).toHaveBeenCalledTimes(2);

    // Advancing past TTL triggers a fresh fetch.
    clock += 10_001;
    expect(cache.peek("s1", "t2")).toBeNull();
    expect(await cache.read("s1", "t2")).toEqual(preview("s1", 3));
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("prevents stale in-flight fetches from repopulating cache after invalidation", async () => {
    let resolveStale!: (result: SessionResult) => void;
    const execute = vi.fn<() => Promise<SessionResult>>()
      .mockImplementationOnce(() => new Promise(resolve => { resolveStale = resolve; }))
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s1", 5) } });

    const cache = new SessionPreviewCache(execute);
    const stale = cache.read("s1", "t1");
    cache.invalidate("s1");
    resolveStale({ ok: true, reply: { kind: "preview", preview: preview("s1", 1) } });
    await stale;
    expect(cache.peek("s1", "t1")).toBeNull();
    expect(await cache.read("s1", "t1")).toEqual(preview("s1", 5));
  });

  it("does not cache failures and evicts least recently used entries", async () => {
    const execute = vi.fn<() => Promise<SessionResult>>()
      .mockResolvedValueOnce({ ok: false, error: { code: "unavailable", message: "down" } })
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s1", 1) } })
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s2", 1) } })
      .mockResolvedValueOnce({ ok: true, reply: { kind: "preview", preview: preview("s3", 1) } });

    const cache = new SessionPreviewCache(execute, 30_000, 2);
    expect(await cache.read("s1", "t1")).toBeNull();
    expect(cache.peek("s1", "t1")).toBeNull();

    await cache.read("s1", "t1");
    await cache.read("s2", "t1");
    // Touch s1 so s2 becomes the least recently used entry.
    expect(cache.peek("s1", "t1")).not.toBeNull();
    await cache.read("s3", "t1");
    expect(cache.peek("s1", "t1")).not.toBeNull();
    expect(cache.peek("s2", "t1")).toBeNull();
    expect(cache.peek("s3", "t1")).not.toBeNull();
  });
});
