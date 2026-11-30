import { expect, it, vi } from "vitest";
import type { ChannelEnd } from "@asterism-app/sdk/contracts";
import type { RendererChannel } from "@asterism-app/sdk/renderer";
import type { DirectoryWatchEvent } from "./contract.ts";
import { openDirectoryWatch } from "./watch-client.ts";

function endpoint() {
  let listener: ((event: DirectoryWatchEvent) => void) | undefined;
  let end!: (end: ChannelEnd) => void;
  const channel = {
    closed: new Promise<ChannelEnd>(resolve => { end = resolve; }),
    close: () => end({ reason: "closed" }),
    onMessage(callback) { listener = callback; return () => { listener = undefined; }; },
    send: vi.fn(),
  } satisfies RendererChannel<{ type: "refresh" }, DirectoryWatchEvent>;
  return { channel, end, deliver: (event: DirectoryWatchEvent) => listener?.(event) };
}

it("only replaces an ended view channel on explicit refresh and accepts updates again", async () => {
  const first = endpoint(), next = endpoint();
  const open = vi.fn().mockReturnValueOnce(first.channel).mockReturnValueOnce(next.channel);
  const receive = vi.fn();
  const watch = openDirectoryWatch(open, receive);
  try {
    watch.refresh();
    expect(open).toHaveBeenCalledTimes(1);
    expect(first.channel.send).toHaveBeenCalledWith({ type: "refresh" });

    first.end({ reason: "disconnected" });
    await first.channel.closed;
    expect(open).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledWith({ type: "watchError" });

    watch.refresh();
    expect(open).toHaveBeenCalledTimes(2);
    const summary = { files: [], added: 0, removed: 0 };
    next.deliver({ type: "gitStatus", summary });
    next.deliver({ type: "filesChanged", parents: [""] });
    expect(receive.mock.calls.slice(-2)).toEqual([
      [{ type: "gitStatus", summary }], [{ type: "filesChanged", parents: [""] }],
    ]);
  } finally { watch.close(); }
});

it("handles a send failure without looping if the replacement also ends", async () => {
  const first = endpoint(), next = endpoint();
  first.channel.send.mockImplementation(() => { throw new Error("The channel is closed."); });
  const open = vi.fn().mockReturnValueOnce(first.channel).mockReturnValueOnce(next.channel);
  const receive = vi.fn();
  const watch = openDirectoryWatch(open, receive);
  try {
    watch.refresh();
    expect(open).toHaveBeenCalledTimes(2);
    receive.mockClear();
    next.end({ reason: "unavailable" });
    await next.channel.closed;
    expect(open).toHaveBeenCalledTimes(2);
    expect(receive.mock.calls).toEqual([[{ type: "watchError" }], [{ type: "gitError" }]]);
  } finally { watch.close(); }
});
