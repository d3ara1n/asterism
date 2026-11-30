import type { RendererChannel } from "@asterism-app/sdk/renderer";
import type { DirectoryWatchEvent } from "./contract.ts";

type WatchChannel = RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;

/** Keep a mounted view's channel until it ends; only an explicit refresh replaces it. */
export function openDirectoryWatch(open: () => WatchChannel, receive: (event: DirectoryWatchEvent) => void) {
  let channel: WatchChannel | undefined;
  let stopped = false;

  function unavailable() {
    receive({ type: "watchError" });
    receive({ type: "gitError" });
  }

  function connect() {
    const active = open();
    channel = active;
    active.onMessage(event => { if (channel === active) receive(event); });
    void active.closed.then(end => {
      if (channel !== active) return;
      channel = undefined;
      if (end.reason !== "removed") unavailable();
    });
  }

  function disconnect() {
    const active = channel;
    channel = undefined;
    active?.close();
  }

  connect();
  return {
    refresh() {
      if (stopped) return;
      if (channel) {
        try {
          channel.send({ type: "refresh" });
          return;
        } catch {
          // A send can observe transport closure before the closed callback runs.
          disconnect();
          unavailable();
        }
      }
      // Opening starts the native subscriptions and a fresh Git read; no second request is needed.
      connect();
    },
    close() { stopped = true; disconnect(); },
  };
}
