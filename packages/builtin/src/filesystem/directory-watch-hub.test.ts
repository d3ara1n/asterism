import { expect, it, vi } from "vitest";
import type { ChannelEnd } from "@asterism-app/sdk/contracts";
import type { RendererChannel } from "@asterism-app/sdk/renderer";
import type { DirectoryWatchEvent, GitSummary } from "./contract.ts";
import { subscribeDirectoryWatch } from "./directory-watch-hub.ts";

function endpoint() {
  let listener: ((event: DirectoryWatchEvent) => void) | undefined;
  let end!: (end: ChannelEnd) => void;
  const close = vi.fn(() => end({ reason: "closed" }));
  const channel = {
    closed: new Promise<ChannelEnd>(resolve => { end = resolve; }),
    close,
    onMessage(callback) { listener = callback; return () => { listener = undefined; }; },
    send: vi.fn(),
  } satisfies RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
  return { channel, end, close, deliver: (event: DirectoryWatchEvent) => listener?.(event) };
}

const flushMicrotasks = () => new Promise<void>(resolve => queueMicrotask(resolve));

it("tracks duplicate callback references independently so closing one does not tear down the shared watch", async () => {
  const resource = { sessionId: "s1", id: "dup-callbacks" };
  const ep = endpoint();
  const open = vi.fn(() => ep.channel);
  const receive = vi.fn();

  const first = subscribeDirectoryWatch(resource, open, receive);
  const second = subscribeDirectoryWatch(resource, open, receive);
  expect(open).toHaveBeenCalledTimes(1);

  first.close();
  await flushMicrotasks();
  expect(ep.close).not.toHaveBeenCalled();

  ep.deliver({ type: "filesChanged", parents: ["src"] });
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive).toHaveBeenCalledWith({ type: "filesChanged", parents: ["src"] });

  second.close();
  await flushMicrotasks();
  expect(ep.close).toHaveBeenCalledTimes(1);
});

it("delivers synchronous initial events once to the opening subscriber", async () => {
  const resource = { sessionId: "s1", id: "sync-initial" };
  const summary: GitSummary = { files: [], added: 0, removed: 0 };
  const ep = endpoint();
  const originalOnMessage = ep.channel.onMessage;
  ep.channel.onMessage = callback => {
    const unsubscribe = originalOnMessage(callback);
    callback({ type: "gitStatus", summary });
    return unsubscribe;
  };
  const receive = vi.fn();
  const handle = subscribeDirectoryWatch(resource, () => ep.channel, receive);
  try {
    expect(receive).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledWith({ type: "gitStatus", summary });
  } finally {
    handle.close();
    await flushMicrotasks();
  }
});

it("clears cached gitStatus on disconnect and refreshes when a new subscriber attaches", async () => {
  const resource = { sessionId: "s1", id: "reconnect" };
  const first = endpoint();
  const second = endpoint();
  const open = vi.fn().mockReturnValueOnce(first.channel).mockReturnValueOnce(second.channel);
  const stale: GitSummary = { files: [], added: 1, removed: 0 };

  const receiveA = vi.fn();
  const subA = subscribeDirectoryWatch(resource, open, receiveA);
  first.deliver({ type: "gitStatus", summary: stale });

  first.end({ reason: "disconnected" });
  await first.channel.closed;
  expect(open).toHaveBeenCalledTimes(1);

  const receiveB = vi.fn();
  const subB = subscribeDirectoryWatch(resource, open, receiveB);
  try {
    // Must not replay stale gitStatus from before disconnect, and must trigger reconnect.
    expect(receiveB).not.toHaveBeenCalledWith({ type: "gitStatus", summary: stale });
    expect(open).toHaveBeenCalledTimes(2);

    const fresh: GitSummary = { files: [], added: 0, removed: 0 };
    second.deliver({ type: "gitStatus", summary: fresh });
    expect(receiveB).toHaveBeenCalledWith({ type: "gitStatus", summary: fresh });
  } finally {
    subA.close();
    subB.close();
    await flushMicrotasks();
  }
});
