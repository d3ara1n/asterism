import type { RendererChannel } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { DirectoryWatchEvent, GitSummary } from "./contract.ts";
import { openDirectoryWatch } from "./watch-client.ts";

type WatchChannel = RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
type WatchListener = (event: DirectoryWatchEvent) => void;

interface WatchSubscriber {
  readonly receive: WatchListener;
}

interface SharedWatch {
  readonly key: string;
  readonly subscribers: Set<WatchSubscriber>;
  watch: ReturnType<typeof openDirectoryWatch> | undefined;
  gitStatusSeen: boolean;
  lastGitSummary: GitSummary | null;
  disconnected: boolean;
  closing: boolean;
}

const activeWatches = new Map<string, SharedWatch>();
const resourceKey = (resource: Pick<ResourceRef, "sessionId" | "id">) => `${resource.sessionId}:${resource.id}`;

/**
 * Share one `DirectoryWatch` channel across the Directory card, open `DirectoryDiff` panels, and open `FileEditor` islands
 * for the same Directory resource so native watchers are never duplicated.
 */
export function subscribeDirectoryWatch(
  resource: Pick<ResourceRef, "sessionId" | "id">,
  open: () => WatchChannel,
  receive: WatchListener,
): { refresh(): void; close(): void } {
  const key = resourceKey(resource);
  const subscriber: WatchSubscriber = { receive };
  let entry = activeWatches.get(key);

  if (!entry) {
    const created: SharedWatch = {
      key,
      subscribers: new Set([subscriber]),
      watch: undefined,
      gitStatusSeen: false,
      lastGitSummary: null,
      disconnected: false,
      closing: false,
    };
    activeWatches.set(key, created);
    try {
      created.watch = openDirectoryWatch(open, event => {
        if (event.type === "gitStatus") {
          created.disconnected = false;
          created.gitStatusSeen = true;
          created.lastGitSummary = event.summary;
        } else if (event.type === "watchError" || event.type === "gitError") {
          created.disconnected = true;
          created.gitStatusSeen = false;
          created.lastGitSummary = null;
        }
        for (const current of [...created.subscribers]) current.receive(event);
      });
    } catch (error) {
      activeWatches.delete(key);
      throw error;
    }
    entry = created;
  } else {
    entry.closing = false;
    entry.subscribers.add(subscriber);
    if (entry.disconnected) {
      entry.disconnected = false;
      entry.watch?.refresh();
    } else if (entry.gitStatusSeen) {
      receive({ type: "gitStatus", summary: entry.lastGitSummary });
    }
  }

  let closed = false;
  return {
    refresh() {
      if (closed) return;
      entry.watch?.refresh();
    },
    close() {
      if (closed) return;
      closed = true;
      entry.subscribers.delete(subscriber);
      if (entry.subscribers.size > 0 || entry.closing) return;
      entry.closing = true;
      queueMicrotask(() => {
        if (entry.subscribers.size === 0 && activeWatches.get(key) === entry) {
          activeWatches.delete(key);
          entry.watch?.close();
          entry.watch = undefined;
        }
      });
    },
  };
}
