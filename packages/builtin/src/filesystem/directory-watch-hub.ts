import type { RendererChannel } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import type { DirectoryWatchEvent, GitSummary } from "./contract.ts";
import { openDirectoryWatch } from "./watch-client.ts";

type WatchChannel = RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
type WatchListener = (event: DirectoryWatchEvent) => void;

interface SharedWatch {
  readonly key: string;
  readonly listeners: Set<WatchListener>;
  watch: ReturnType<typeof openDirectoryWatch> | undefined;
  gitStatusSeen: boolean;
  lastGitSummary: GitSummary | null;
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
  let entry = activeWatches.get(key);
  if (!entry) {
    const created: SharedWatch = {
      key,
      listeners: new Set(),
      watch: undefined,
      gitStatusSeen: false,
      lastGitSummary: null,
      closing: false,
    };
    created.watch = openDirectoryWatch(open, event => {
      if (event.type === "gitStatus") {
        created.gitStatusSeen = true;
        created.lastGitSummary = event.summary;
      }
      for (const listener of [...created.listeners]) listener(event);
    });
    activeWatches.set(key, created);
    entry = created;
  }

  entry.closing = false;
  entry.listeners.add(receive);
  if (entry.gitStatusSeen) {
    receive({ type: "gitStatus", summary: entry.lastGitSummary });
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
      entry.listeners.delete(receive);
      if (entry.listeners.size > 0 || entry.closing) return;
      entry.closing = true;
      queueMicrotask(() => {
        if (entry.listeners.size === 0 && activeWatches.get(key) === entry) {
          activeWatches.delete(key);
          entry.watch?.close();
          entry.watch = undefined;
        }
      });
    },
  };
}
