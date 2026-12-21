import { MessageChannel } from "node:worker_threads";
import type { MessagePortMain } from "electron";
import { expect, it, onTestFinished, vi } from "vitest";
import { serveMedia } from "../runtime/media-port.ts";
import { mediaResponse } from "./media-response.ts";

function channel() {
  const { port1, port2 } = new MessageChannel();
  onTestFinished(() => { port1.close(); port2.close(); });
  // Electron delivers the utility's replies as MessageEvents rather than raw payloads.
  const send = port2.postMessage.bind(port2);
  port2.postMessage = (data: unknown) => send({ data });
  return { main: port1 as unknown as MessagePortMain, utility: port2 as unknown as MessagePortMain };
}

it("delivers just the selected bytes in order and distinguishes EOF from a disconnected source", async () => {
  const { main, utility } = channel();
  const bytes = Uint8Array.of(0, 1, 2, 3);
  serveMedia(utility, {
    size: bytes.length, mediaType: "video/mp4", signal: new AbortController().signal,
    async *open({ offset, length }) {
      for (let i = offset; i < offset + length; i++) yield bytes.subarray(i, i + 1);
    },
  }, { method: "GET", range: "bytes=1-2" });
  const response = await mediaResponse(main);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.of(1, 2));
});

it("rejects the response when the runtime disconnects before sending headers", async () => {
  const { main, utility } = channel();
  const pending = mediaResponse(main);
  utility.close();
  await expect(pending).rejects.toThrow("disconnected");
});

it("closes the request port on client abort while headers are pending", async () => {
  const { main, utility } = channel();
  const client = new AbortController();
  const closed = new Promise<void>(resolve => utility.once("close", resolve));
  const pending = mediaResponse(main, client.signal);
  client.abort();
  await expect(pending).rejects.toBe(client.signal.reason);
  await closed;
});

it("returns the reader without pulling another chunk when a seek cancels the body", async () => {
  const { main, utility } = channel();
  let release!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  const readAhead = vi.fn();
  serveMedia(utility, {
    size: 2, mediaType: "video/mp4", signal: new AbortController().signal,
    async *open() {
      try {
        yield Uint8Array.of(1);
        readAhead();
        yield Uint8Array.of(2);
      } finally { release(); }
    },
  }, { method: "GET" });
  const response = await mediaResponse(main);
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
  await released;
  expect(readAhead).not.toHaveBeenCalled();
});

it("errors an idle response and releases its reader when the owner revokes the source", async () => {
  const { main, utility } = channel();
  const owner = new AbortController();
  const release = vi.fn();
  serveMedia(utility, {
    size: 2, mediaType: "video/mp4", signal: owner.signal,
    async *open() {
      try { yield Uint8Array.of(1); yield Uint8Array.of(2); }
      finally { release(); }
    },
  }, { method: "GET" });
  const response = await mediaResponse(main);
  const reader = response.body!.getReader();
  await reader.read();
  owner.abort();
  await expect(reader.closed).rejects.toThrow("disconnected");
  expect(release).toHaveBeenCalledOnce();
});
