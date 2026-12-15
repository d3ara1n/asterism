import type { SessionBridge, SessionPreview } from "@asterism-app/runtime/shared/session";

interface CacheEntry {
  preview: SessionPreview;
  updatedAt: string;
  fetchedAt: number;
}

/** Short-lived on-demand cache for sidebar session previews, invalidated on session changes and updated_at drift. */
export class SessionPreviewCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<SessionPreview | null>>();
  private readonly versions = new Map<string, number>();
  private epoch = 0;

  constructor(
    private readonly execute: SessionBridge["execute"],
    private readonly ttlMs = 30_000,
    private readonly maxEntries = 48,
    private readonly now: () => number = Date.now,
  ) {}

  peek(sessionId: string, updatedAt: string): SessionPreview | null {
    const entry = this.entries.get(sessionId);
    if (!entry) return null;
    if (entry.updatedAt !== updatedAt || this.now() - entry.fetchedAt > this.ttlMs) {
      this.entries.delete(sessionId);
      return null;
    }
    // Refresh recency for LRU eviction.
    this.entries.delete(sessionId);
    this.entries.set(sessionId, entry);
    return entry.preview;
  }

  read(sessionId: string, updatedAt: string): Promise<SessionPreview | null> {
    const cached = this.peek(sessionId, updatedAt);
    if (cached) return Promise.resolve(cached);
    const key = `${sessionId}\0${updatedAt}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const epoch = this.epoch;
    const version = this.versions.get(sessionId) ?? 0;
    const request = this.execute({ type: "preview", sessionId }).then(
      result => {
        if (!result.ok || result.reply.kind !== "preview") return null;
        const { preview } = result.reply;
        if (this.epoch === epoch && (this.versions.get(sessionId) ?? 0) === version) {
          this.store(sessionId, { preview, updatedAt, fetchedAt: this.now() });
        }
        return preview;
      },
      () => null,
    ).finally(() => {
      if (this.inflight.get(key) === request) this.inflight.delete(key);
    });
    this.inflight.set(key, request);
    return request;
  }

  invalidate(sessionId: string): void {
    this.entries.delete(sessionId);
    this.versions.set(sessionId, (this.versions.get(sessionId) ?? 0) + 1);
    for (const key of this.inflight.keys()) {
      if (key.startsWith(`${sessionId}\0`)) this.inflight.delete(key);
    }
  }

  clear(): void {
    this.epoch++;
    this.entries.clear();
    this.inflight.clear();
    this.versions.clear();
  }

  private store(sessionId: string, entry: CacheEntry): void {
    this.entries.delete(sessionId);
    this.entries.set(sessionId, entry);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
