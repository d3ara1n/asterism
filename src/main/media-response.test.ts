import { MessageChannel } from "node:worker_threads";
import type { MessagePortMain } from "electron";
import { expect, it, onTestFinished, vi } from "vitest";
import { serveDownload, serveMedia } from "../runtime/media-port.ts";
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

it("downloads an unknown-length file with an encoded leaf name and bounded chunks", async () => {
  const { main, utility } = channel();
  const bytes = new Uint8Array(1024 * 1024 + 1);
  bytes[bytes.length - 1] = 9;
  serveDownload(utility, {
    filename: 'folder/报告 "A".html', signal: new AbortController().signal,
    async *open() { yield bytes; }, async close() {},
  });
  const response = await mediaResponse(main);
  expect(response.headers.get("content-disposition")).toBe(
    `attachment; filename="__ _A_.html"; filename*=UTF-8''%E6%8A%A5%E5%91%8A%20%22A%22.html`);
  expect(response.headers.has("content-length")).toBe(false);
  const reader = response.body!.getReader();
  expect((await reader.read()).value!.buffer.byteLength).toBe(1024 * 1024);
  expect((await reader.read()).value).toEqual(Uint8Array.of(9));
  expect((await reader.read()).done).toBe(true);
});

it("distinguishes a missing provider file from an empty download before committing headers", async () => {
  const file = async (missing: boolean) => {
    const { main, utility } = channel();
    serveDownload(utility, {
      filename: "data", signal: new AbortController().signal,
      async *open() { if (missing) throw new Error("Missing file"); }, async close() {},
    });
    return mediaResponse(main);
  };
  const missing = await file(true);
  expect(missing.ok).toBe(false);
  expect(missing.headers.has("content-disposition")).toBe(false);
  const empty = await file(false);
  expect(empty.ok).toBe(true);
  expect(empty.headers.has("content-disposition")).toBe(true);
  expect((await empty.arrayBuffer()).byteLength).toBe(0);
});

it("aborts the provider when a pending first download read loses its client", async () => {
  const { main, utility } = channel();
  const client = new AbortController(), source = new AbortController();
  let stop!: () => void;
  const stopped = new Promise<void>(resolve => { stop = resolve; });
  const response = mediaResponse(main, client.signal);
  serveDownload(utility, {
    filename: "file", signal: source.signal,
    async *open() {
      client.abort();
      await new Promise<void>(resolve => source.signal.addEventListener("abort", () => resolve(), { once: true }));
      stop();
    },
    async close() { source.abort(); },
  });
  await expect(response).rejects.toMatchObject({ name: "AbortError" });
  await stopped;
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
