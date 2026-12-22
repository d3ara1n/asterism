import { afterEach, expect, it, vi } from "vitest";
import type { ContentCommand, ContentResult } from "@asterism-app/runtime/shared/content.ts";
import { capturePreview, contentInput, openReferencedFile } from "./content.ts";

const backend = vi.hoisted(() => ({ execute: async (_command: unknown): Promise<unknown> => { throw new Error("Unset."); } }));
vi.mock("../../runtime", () => ({ runtime: { content: { execute: (command: unknown) => backend.execute(command) } } }));

afterEach(() => { backend.execute = async () => { throw new Error("Unset."); }; });

it("closes a file reader while its first pull is pending and preserves the cancellation reason", async () => {
  const controller = new AbortController();
  const reason = new DOMException("Delivery cancelled.", "AbortError");
  let finish!: () => void;
  let closes = 0;
  backend.execute = async raw => {
    const command = raw as ContentCommand;
    if (command.type === "file.open") return { ok: true, reply: { kind: "reader", readerId: "reader" } };
    if (command.type === "read.next") {
      return new Promise<ContentResult>(resolve => {
        finish = () => resolve({ ok: false, error: { code: "unavailable", message: "Reader closed." } });
        controller.abort(reason);
      });
    }
    if (command.type === "read.close" && command.readerId === "reader") {
      closes++;
      finish();
      return { ok: true, reply: { kind: "done" } };
    }
    throw new Error("Unexpected content command.");
  };
  const stream = openReferencedFile({ source: { sessionId: "session", id: "object", kind: "source" }, locator: "file" }, controller.signal);
  await expect(stream[Symbol.asyncIterator]().next()).rejects.toBe(reason);
  expect(closes).toBe(1);
});

// The viewer may close after capture is admitted but before the handle reaches the renderer.
it("releases the incoming preview instead of publishing a URL to a departed viewer", async () => {
  const controller = new AbortController();
  const closed: string[] = [];
  let capture: string | undefined;
  backend.execute = async raw => {
    const command = raw as ContentCommand;
    if (command.type === "input.open") return { ok: true, reply: { kind: "input", scopeId: "scope" } };
    if (command.type === "preview.open") {
      capture = command.id;
      controller.abort();
      return { ok: true, reply: { kind: "preview", id: capture, size: 12, connectionId: "client" } };
    }
    if (command.type === "preview.close") closed.push(command.id);
    return { ok: true, reply: { kind: "done" } };
  };
  const draft = contentInput({ kind: "entry", contractId: "example/create" });
  try {
    await expect(capturePreview({ content: draft, ref: { "$asterism.content": "video" } }, "video/webm", controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(closed).toEqual([capture]);
  } finally { await draft.close(); }
});

// Closing a content scope cancels its in-flight operations; uploads and reads both settle as cancelled.
// Backend rejection may arrive after close returns; it must not appear as an ordinary creation failure.
it.each(["upload.begin", "read.open"] as const)("delivers backend rejection of %s as cancellation after content is closed", async operation => {
  let finish!: (result: ContentResult) => void;
  let started!: () => void;
  const began = new Promise<void>(resolve => { started = resolve; });
  const execute = vi.fn(async (command: ContentCommand): Promise<ContentResult> => {
    if (command.type === "input.open") return { ok: true, reply: { kind: "input", scopeId: "scope" } };
    if (command.type === operation) {
      started();
      return new Promise(resolve => { finish = resolve; });
    }
    return { ok: true, reply: { kind: "done" } };
  });
  backend.execute = execute as typeof backend.execute;
  const content = contentInput({ kind: "resource", resourceKind: "example/document", contractId: "example/create" });
  try {
    const pending = operation === "upload.begin"
      ? content.stage(new Uint8Array([1])) : content.read({ "$asterism.content": "file" });
    const cancelled = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await began;
    await content.close();
    finish({ ok: false, error: { code: "unavailable", message: "The content scope is closed or cancelled." } });
    await cancelled;
    expect(execute).toHaveBeenCalledWith({ type: "input.close", scopeId: "scope" });
  } finally { await content.close(); }
});

// Infrastructure errors in an active scope must remain exposed, not swallowed by cancellation handling.
it("preserves backend errors while content remains open", async () => {
  backend.execute = async (): Promise<ContentResult> => ({
    ok: false, error: { code: "unavailable", message: "Storage is unavailable." },
  });
  const content = contentInput({ kind: "resource", resourceKind: "example/document", contractId: "example/create" });
  try {
    await expect(content.stage(new Uint8Array([1]))).rejects.toMatchObject({ name: "Error", message: "Storage is unavailable." });
  } finally { await content.close(); }
});
