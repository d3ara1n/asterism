import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineAction, defineCreation, defineData, pluginNamespace } from "@asterism-app/sdk/contracts";
import { definePlugin } from "@asterism-app/sdk/runtime";
import { ApplicationService } from "./service.ts";
import { RendererConnection } from "./connection.ts";
import { ContentTransferService } from "./content-transfer.ts";
import { xaiOAuth } from "../configuration/oauth/xai.ts";
import type { ConnectionPort, RendererFrame, RuntimeFrame } from "../shared/connection.ts";

const ns = pluginNamespace("asterism.test");
const Item = ns.resource("item", z.object({}));
const View = defineData(ns.name("view"), z.object({}));
const CreateItem = defineCreation(Item, { id: ns.name("create"), schema: z.object({}) });
const AttachItem = defineAction(Item, { id: ns.name("attach"), schema: z.object({}) });
const testPlugin = definePlugin({
  namespace: ns,
  setup() {
    return {
      resources: [{
        resource: Item,
        records: [],
        creation: { contract: CreateItem, create: () => ({ title: "Item", data: {} }) },
        actions: [{ contract: AttachItem, execute: async () => {} }],
        project: () => ({ contract: View, data: {} }),
        inspect: async () => ({}),
      }],
    };
  },
});

function makePort(): {
  port: ConnectionPort<RendererFrame, RuntimeFrame>;
  send(frame: RendererFrame): void;
  nextResponse(id: number): Promise<Extract<RuntimeFrame, { kind: "response" }>["result"]>;
} {
  let receive: ((frame: RendererFrame) => void) | undefined;
  const pending = new Map<number, (result: Extract<RuntimeFrame, { kind: "response" }>["result"]) => void>();
  const port: ConnectionPort<RendererFrame, RuntimeFrame> = {
    post(frame) {
      if (frame.kind === "response") {
        const resolve = pending.get(frame.id);
        pending.delete(frame.id);
        resolve?.(frame.result);
      }
    },
    onMessage(listener) { receive = listener; },
    close() {},
  };
  return {
    port,
    send(frame) { receive?.(frame); },
    nextResponse(id) { return new Promise(resolve => { pending.set(id, resolve); }); },
  };
}

const tempRoots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "asterism-connection-"));
  tempRoots.push(root);
  return new ApplicationService(root, { plugins: [testPlugin] });
}
const target = { kind: "resource" as const, contractId: CreateItem.id, resourceKind: Item.kind };
async function openInput(transfer: ContentTransferService) {
  const result = await transfer.execute({ type: "input.open", target });
  if (result.kind !== "input") throw new Error("Expected input.");
  return result.scopeId;
}
afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("discards a completed but unsaved device grant when its renderer disconnects", async () => {
  const service = fixture(), { port, send, nextResponse } = makePort();
  const connection = new RendererConnection(service, port);
  const id = randomUUID();
  const start = vi.spyOn(xaiOAuth, "start").mockResolvedValue({
    prompt: { kind: "device", url: "https://example.test/device", verificationUrl: "https://example.test/device",
      userCode: "ABCD", expiresAt: 1_900_000_000_000 },
    result: Promise.resolve({ kind: "grant", data: { accessToken: "unsaved", refreshToken: "private" } }),
  });
  try {
    const opening = nextResponse(1);
    send({ kind: "request", service: "configuration", id: 1,
      command: { type: "languageModelProvider.oauth.start", provider: "xai", id, connectionId: null } });
    expect(await opening).toMatchObject({ ok: true });
    const finish = { type: "languageModelProvider.oauth.finish", id };
    await service.configuration.execute(finish);
    connection.close();
    await expect(service.configuration.execute(finish)).rejects.toMatchObject({ display: { id: "provider.oauth.error.attemptUnavailable" } });
  } finally {
    start.mockRestore();
    connection.close();
    await service.close();
  }
});

describe("RendererConnection content transfer isolation", () => {
  it("closing one connection keeps another connection's content input scope usable", async () => {
    const service = fixture();
    const firstPort = makePort();
    const secondPort = makePort();
    const first = new RendererConnection(service, firstPort.port);
    const second = new RendererConnection(service, secondPort.port);
    try {
      const open1 = firstPort.nextResponse(1);
      firstPort.send({ kind: "request", id: 1, service: "content", command: { type: "input.open", target } });
      const opened1 = await open1;
      expect(opened1).toMatchObject({ ok: true, reply: { kind: "input" } });
      const scope1 = (opened1 as { ok: true; reply: { kind: "input"; scopeId: string } }).reply.scopeId;

      const open2 = secondPort.nextResponse(1);
      secondPort.send({ kind: "request", id: 1, service: "content", command: { type: "input.open", target } });
      const opened2 = await open2;
      expect(opened2).toMatchObject({ ok: true, reply: { kind: "input" } });

      // Closing the second connection must not reset the first connection's staged content scope.
      second.close();

      const begin1 = firstPort.nextResponse(2);
      firstPort.send({ kind: "request", id: 2, service: "content", command: { type: "upload.begin", scopeId: scope1 } });
      const begun = await begin1;
      expect(begun).toMatchObject({ ok: true, reply: { kind: "upload" } });
    } finally {
      first.close();
      second.close();
      await service.close();
    }
  });

  it("retains a whole eligible batch or nothing, keeping all referenced files after the source closes", async () => {
    const service = fixture(), store = service.sessions.content, transfer = service.content;
    try {
      const source = { scopeId: await openInput(transfer) }, scopeId = await openInput(transfer);
      const writer = store.writer({ scope: store.getScope(source.scopeId) });
      const one = await writer.stage(Uint8Array.of(7)), two = await writer.stage(Uint8Array.of(8, 9));
      const destination = store.writer({ scope: store.getScope(scopeId) });
      const other = await destination.stage(Uint8Array.of(0));
      const command = { type: "input.retain", scopeId, source };
      await expect(transfer.execute({ ...command, refs: [one, other] })).rejects.toMatchObject({ code: "foreign_resource" });
      await expect(async () => destination.read(one)).rejects.toMatchObject({ code: "foreign_resource" });
      await transfer.execute({ ...command, refs: [two, one, two] });
      await transfer.execute({ type: "input.close", scopeId: source.scopeId });
      expect(await destination.read(one)).toEqual(Uint8Array.of(7));
      expect(await destination.read(two)).toEqual(Uint8Array.of(8, 9));
    } finally { await service.close(); }
  });

  it("hands out a stored download once on its Web connection and holds the bytes independently of the input", async () => {
    const service = fixture(), store = service.sessions.content;
    const web = new ContentTransferService(service.sessions, "web:first");
    const other = new ContentTransferService(service.sessions, "web:second");
    try {
      const scopeId = await openInput(web);
      const ref = await store.writer({ scope: store.getScope(scopeId) }).stage(Uint8Array.of(4, 8));
      const result = await web.execute({ type: "download.open", input: { source: { scopeId }, ref }, filename: "data.bin" });
      if (result.kind !== "download") throw new Error("Expected a download.");
      await web.execute({ type: "input.close", scopeId });
      expect(other.takeDownload(result.id)).toBeUndefined();
      const source = web.takeDownload(result.id)!;
      expect(web.takeDownload(result.id)).toBeUndefined();
      expect(source.size).toBe(2);
      const reader = source.open()[Symbol.asyncIterator]();
      expect((await reader.next()).value).toEqual(Uint8Array.of(4, 8));
      await source.close();
      expect((await reader.next()).done).toBe(true);
      store.collect();
      expect(() => store.assert(ref, {})).toThrow(expect.objectContaining({ code: "unavailable" }));
    } finally { await web.close(); await other.close(); await service.close(); }
  });

  it("opens a resource download only on demand and disconnect closes both pending and claimed downloads", async () => {
    const service = fixture(), web = new ContentTransferService(service.sessions, "web:first");
    const file = { source: { sessionId: "s", id: "doc", kind: Item.kind }, locator: "document" };
    const command = { type: "download.open", input: { file }, filename: "document" };
    let closed = false;
    const provider = vi.spyOn(service.sessions, "openFile").mockImplementation(async function* () {
      try { yield Uint8Array.of(9); yield Uint8Array.of(10); }
      finally { closed = true; }
    });
    try {
      await expect(service.content.execute(command)).rejects.toMatchObject({ code: "unavailable" });
      const first = await web.execute(command), pending = await web.execute(command);
      if (first.kind !== "download" || pending.kind !== "download") throw new Error("Expected downloads.");
      const source = web.takeDownload(first.id)!;
      expect(source.size).toBeUndefined();
      expect(provider).not.toHaveBeenCalled();
      const reader = source.open()[Symbol.asyncIterator]();
      expect((await reader.next()).value).toEqual(Uint8Array.of(9));
      expect(closed).toBe(false);
      await web.close();
      expect(provider.mock.calls[0]![1].aborted).toBe(true);
      expect(closed).toBe(true);
      expect(web.takeDownload(pending.id)).toBeUndefined();
    } finally { provider.mockRestore(); await web.close(); await service.close(); }
  });

  it("keeps independent seekable previews within one connection and revokes them synchronously", async () => {
    const service = fixture(), store = service.sessions.content;
    const transfer = new ContentTransferService(service.sessions, "first");
    const other = new ContentTransferService(service.sessions, "second");
    try {
      const scopeId = await openInput(transfer);
      const ref = await store.writer({ scope: store.getScope(scopeId) }).stage(Uint8Array.of(1, 2, 3));
      const command = { type: "preview.open", id: randomUUID(), input: { source: { scopeId }, ref }, mediaType: "video/mp4" };
      await expect(other.execute(command)).rejects.toMatchObject({ code: "unavailable" });
      const a = await transfer.execute(command), b = await transfer.execute({ ...command, id: randomUUID(), mediaType: "audio/mpeg" });
      if (a.kind !== "preview" || b.kind !== "preview") throw new Error("Expected previews.");
      const first = transfer.mediaSource(a.id)!, second = transfer.mediaSource(b.id)!;
      expect(other.mediaSource(a.id)).toBeUndefined();
      await transfer.execute({ type: "input.close", scopeId });
      const closing = transfer.execute({ type: "preview.close", id: a.id });
      expect(first.signal.aborted).toBe(true);
      expect(transfer.mediaSource(a.id)).toBeUndefined();
      await closing;
      await expect(first.open({ offset: 0, length: 1 })[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: "unavailable" });
      const read = second.open({ offset: 1, length: 1 })[Symbol.asyncIterator]();
      expect((await read.next()).value).toEqual(Uint8Array.of(2));
      await read.return?.();
      const seek = second.open({ offset: 2, length: 1 })[Symbol.asyncIterator]();
      expect((await seek.next()).value).toEqual(Uint8Array.of(3));
      const resetting = transfer.execute({ type: "reset" });
      expect(second.signal.aborted).toBe(true);
      expect(transfer.mediaSource(b.id)).toBeUndefined();
      await resetting;
      store.collect();
      expect(() => store.assert(ref, {})).toThrow(expect.objectContaining({ code: "unavailable" }));
    } finally { await transfer.close(); await other.close(); await service.close(); }
  });

  it("publishes only inspected image types, and closing a pending thumbnail releases its hold", async () => {
    const service = fixture(), store = service.sessions.content;
    let path = "";
    const transfer = new ContentTransferService(service.sessions, "first", async (request, signal) => {
      path = request.path;
      if (request.kind === "inspect") return { kind: "image", mediaType: "image/png" };
      await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      return { kind: "error", code: "unavailable" };
    });
    try {
      const scopeId = await openInput(transfer);
      const ref = await store.writer({ scope: store.getScope(scopeId) }).stage(Uint8Array.of(1));
      const command = { type: "preview.thumbnail", id: randomUUID(), input: { source: { scopeId }, ref } };
      const thumbnail = transfer.execute(command);
      await expect(transfer.execute(command)).rejects.toMatchObject({ code: "invalid_argument" });
      expect(transfer.mediaSource(command.id)).toBeUndefined();
      const image = await transfer.execute({ type: "preview.open", id: randomUUID(), input: command.input, mediaType: "image/jpeg" });
      if (image.kind !== "preview") throw new Error("Expected an image.");
      expect(transfer.mediaSource(image.id)?.mediaType).toBe("image/png");
      await transfer.execute({ type: "input.close", scopeId });
      await transfer.execute({ type: "preview.close", id: image.id });
      expect(existsSync(path)).toBe(true);
      await transfer.execute({ type: "preview.close", id: command.id });
      await thumbnail;
      store.collect();
      expect(existsSync(path)).toBe(false);
    } finally { await transfer.close(); await service.close(); }
  });

  it("renders PDF pages from one private snapshot and cancels a page without closing the document", async () => {
    const service = fixture();
    const file = { source: { sessionId: "s", id: "doc", kind: Item.kind }, locator: "document" };
    const provider = vi.spyOn(service.sessions, "openFile").mockImplementation(async function* () {
      yield Uint8Array.of(8); yield Uint8Array.of(9);
    });
    let path = "";
    const transfer = new ContentTransferService(service.sessions, "first", async (request, signal) => {
      path = request.path;
      if (request.kind === "page" && request.page === 1) {
        await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
        signal.throwIfAborted();
      }
      return { kind: "raster", bytes: Uint8Array.from(readFileSync(path)), mediaType: "image/png", pages: 2 };
    });
    try {
      const id = randomUUID(), requestId = randomUUID();
      const result = await transfer.execute({ type: "preview.open", id, input: { file }, mediaType: "application/pdf" });
      expect(result).toMatchObject({ kind: "preview", size: 2 });
      expect(transfer.mediaSource(id)).toBeUndefined();
      const first = transfer.execute({ type: "preview.page", id, page: 1, requestId });
      await transfer.execute({ type: "preview.cancel", requestId });
      expect(await first).toMatchObject({ kind: "preview.error" });
      const second = await transfer.execute({ type: "preview.page", id, page: 2, requestId: randomUUID() });
      expect(second).toMatchObject({ kind: "raster", bytes: Uint8Array.of(8, 9) });
      expect(provider).toHaveBeenCalledTimes(1);
      await transfer.execute({ type: "preview.close", id });
      service.sessions.content.collect();
      expect(existsSync(path)).toBe(false);
    } finally { provider.mockRestore(); await transfer.close(); await service.close(); }
  });

  it("releases the provider snapshot after a location thumbnail without exposing the original", async () => {
    const service = fixture();
    const provider = vi.spyOn(service.sessions, "openFile").mockImplementation(async function* () { yield Uint8Array.of(8, 9); });
    let path = "";
    const transfer = new ContentTransferService(service.sessions, "first", async request => {
      path = request.path;
      expect(readFileSync(path)).toEqual(Buffer.from([8, 9]));
      return { kind: "raster", bytes: Uint8Array.of(7), mediaType: "image/png", pages: 1 };
    });
    try {
      const file = { source: { sessionId: "s", id: "image", kind: Item.kind }, locator: "image" };
      const id = randomUUID();
      expect(await transfer.execute({ type: "preview.thumbnail", id, input: { file } }))
        .toMatchObject({ kind: "raster", bytes: Uint8Array.of(7) });
      expect(transfer.mediaSource(id)).toBeUndefined();
      service.sessions.content.collect();
      expect(existsSync(path)).toBe(false);
    } finally { provider.mockRestore(); await transfer.close(); await service.close(); }
  });

  it("stops a referenced image at the first over-limit chunk without asking the decoder", async () => {
    const service = fixture();
    let closed = false;
    const provider = vi.spyOn(service.sessions, "openFile").mockImplementation(async function* () {
      try {
        yield Uint8Array.of(1);
        yield new Uint8Array(32 * 1024 * 1024);
        throw new Error("Read beyond the image limit.");
      } finally { closed = true; }
    });
    const transfer = new ContentTransferService(service.sessions, "first", async () => { throw new Error("Unexpected decode."); });
    try {
      const file = { source: { sessionId: "s", id: "image", kind: Item.kind }, locator: "image" };
      const command = { type: "preview.open", id: randomUUID(), input: { file }, mediaType: "image/png" };
      expect(await transfer.execute(command)).toMatchObject({ code: "preview_too_large" });
      expect(closed).toBe(true);
    } finally { provider.mockRestore(); await transfer.close(); await service.close(); }
  });
});
