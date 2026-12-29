import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { ModelFilePart, ModelItem } from "@asterism-app/sdk/contracts";
import { createAttachmentProjection } from "./attachments.ts";
import { escapeAttribute } from "./input-message.ts";

function projectMessages(...args: Parameters<typeof createAttachmentProjection>) {
  const project = createAttachmentProjection(...args);
  return async (messages: readonly ModelItem[], sessionId: string, content: Parameters<typeof project>[2],
    modalities: Parameters<typeof project>[3], signal: AbortSignal) =>
    (await project(messages.map(item => ({ item })), sessionId, content, modalities, false, signal)).messages;
}

const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function temporaryDirectory() {
  const root = await mkdtemp(join(tmpdir(), "asterism-attachment-test-"));
  directories.push(root);
  return root;
}

async function readAdvertisedCopy(root: string, envelope: string) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const path = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
    .find(path => envelope.includes(` path="${escapeAttribute(path)}"`));
  if (!path) throw new Error("No cached file matches the advertised path");
  return readFile(path);
}

const file = (number: number, mediaType: string, filename: string): ModelFilePart => ({
  kind: "file", file: { "$asterism.content": `00000000-0000-4000-8000-${String(number).padStart(12, "0")}` }, mediaType, filename,
});

it("streams unsupported and oversized uploads to stable local paths while keeping enabled PDF media inline", async () => {
  const root = await temporaryDirectory();
  const project = projectMessages(root), signal = new AbortController().signal;
  const pdf = file(1, "application/pdf", "small.pdf");
  const xlsx = file(2, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "sheet.xlsx");
  const large = file(3, "application/pdf", "large.pdf");
  const sizes = [3, 4, (8 * 1024 * 1024) + 1];
  const read = vi.fn(async () => { throw new Error("the whole-file reader should not be called"); });
  const size = (ref: ModelFilePart["file"]) => sizes[Number(ref["$asterism.content"].at(-1)) - 1]!;
  const open = vi.fn(async function* (ref: ModelFilePart["file"]) {
    for (let remaining = size(ref); remaining > 0; remaining -= 64 * 1024) yield Buffer.alloc(Math.min(remaining, 64 * 1024), 42);
  });
  const original: ModelItem[] = [{ kind: "input", parts: [pdf, xlsx, large] }];
  const [item] = await project(original, "s1", { read, size, open }, ["document"], signal);
  expect(item?.kind).toBe("input");
  if (item?.kind !== "input") throw new Error("Expected input");
  expect(item.parts[0]).toEqual(pdf);
  for (const [index, part] of item.parts.slice(1).entries()) {
    if (part.kind !== "text") throw new Error("Expected local path, not binary attachment");
    expect(part.text).toContain(`filename="${[xlsx, large][index]!.filename}"`);
    expect(part.text).toContain(`size="${sizes[index + 1]}"`);
    const reason = /^<attachment [^>]+>([^<]+)<\/attachment>$/.exec(part.text)?.[1];
    expect(reason).toMatch(index === 0 ? /media type/ : /8 MiB/);
    const bytes = await readAdvertisedCopy(root, part.text);
    expect(bytes.length).toBe(sizes[index + 1]);
    expect(bytes[0]).toBe(42);
  }
  expect(await project(original, "s1", { read, size, open }, ["document"], signal)).toEqual([item]);
  expect(open).toHaveBeenCalledTimes(2);
  expect(read).not.toHaveBeenCalled();
  expect(original[0]).toEqual({ kind: "input", parts: [pdf, xlsx, large] });
});

it("keeps a saved see result available to a vision model but does not export or send it after switching to text-only", async () => {
  const project = projectMessages(await temporaryDirectory()), signal = new AbortController().signal;
  const image = file(1, "image/gif", "diagram.gif");
  const result = { kind: "result", callId: "see-1", name: "see",
    outcome: { kind: "succeeded", data: null, model: [image] } } satisfies ModelItem;
  const size = vi.fn(() => 10);
  const open = vi.fn(async function* () { throw new Error("the image should not be opened during projection"); });
  const content = { size, open, read: async () => new Uint8Array() };
  expect(await project([result], "s1", content, ["image"], signal)).toEqual([result]);
  size.mockClear();
  expect(await project([result], "s1", content, [], signal)).toMatchObject([{ kind: "result", callId: "see-1", outcome: {
    model: [{ kind: "text", text: expect.stringContaining("not configured for image input") }],
  } }]);
  expect(size).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it("replaces a PNG in place when image input is disabled and reuses the same original when it is enabled", async () => {
  const root = await temporaryDirectory();
  const project = projectMessages(root), signal = new AbortController().signal;
  const image = file(1, "image/png", "A&B.png"), bytes = Buffer.from([10, 20, 30]);
  const before = { kind: "text", text: "Figure A:" } as const, after = { kind: "text", text: "End of figure." } as const;
  const original = [{ kind: "input", parts: [before, image, after] }] satisfies ModelItem[];
  const content = { size: () => bytes.length, read: async () => bytes, async *open() { yield bytes; } };
  const [item] = await project(original, "s1", content, [], signal);
  if (item?.kind !== "input" || item.parts[1]?.kind !== "text") throw new Error("Expected a text attachment envelope");
  expect(item.parts[0]).toEqual(before);
  expect(item.parts[2]).toEqual(after);
  const envelope = item.parts[1].text;
  expect(envelope).toContain('filename="A&amp;B.png"');
  expect(envelope).toMatch(/ path="[^"]*A&amp;B\.png"/);
  expect(envelope).toMatch(/not configured for image input/);
  expect(await readAdvertisedCopy(root, envelope)).toEqual(bytes);
  expect(await project(original, "s1", content, ["image"], signal)).toEqual([{ kind: "input", parts: [before, image, after] }]);
});

it("keeps the message and reports an unavailable local copy without advertising its path", async () => {
  const blockedRoot = join(await temporaryDirectory(), "not-a-directory");
  await writeFile(blockedRoot, "blocks the attachment cache");
  const log = { error: vi.fn() };
  const project = projectMessages(blockedRoot, log), signal = new AbortController().signal;
  const image = file(1, "image/png", "screenshot.png");
  const message = { kind: "text", text: "Is the screenshot visible?" } as const;
  const bytes = Buffer.from([10, 20, 30]);
  const content = { size: () => bytes.length, read: async () => bytes, async *open() { yield bytes; } };
  const [item] = await project([{ kind: "input", parts: [message, image] }], "s1", content, [], signal);
  if (item?.kind !== "input" || item.parts[1]?.kind !== "text") throw new Error("Expected a text attachment envelope");
  expect(item.parts[0]).toEqual(message);
  const envelope = item.parts[1].text;
  expect(envelope).toContain('filename="screenshot.png"');
  expect(envelope).toContain(`size="${bytes.length}"`);
  expect(envelope).toMatch(/not configured for image input[^<]*local copy/);
  expect(envelope).not.toContain(" path=");
  expect(envelope).not.toContain(blockedRoot);
  expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/local copy/), expect.any(Error));
});

it("counts repeated files at each position and evicts a prefix across input and tool boundaries without reading bytes", async () => {
  const project = createAttachmentProjection(await temporaryDirectory());
  const text = { kind: "text", text: "Compare" } as const;
  const small = file(1, "audio/wav", "short.wav");
  const pdf = file(2, "application/pdf", 'a&"b.pdf');
  const image = file(3, "image/webp", "page.webp");
  const sizes = [1, 3, 4];
  const content = {
    size: (ref: ModelFilePart["file"]) => sizes[Number(ref["$asterism.content"].at(-1)) - 1]! * 1024 * 1024,
    read: async () => { throw Error("Unexpected read"); }, async *open() { throw Error("Unexpected stream"); },
  };
  const { messages, removed } = await project([
    { item: { kind: "input", parts: [small, text, pdf, image] }, positions: [{ record: 5, part: 1 }, undefined, { record: 5, part: 3 }, { record: 5, part: 4 }] },
    { item: { kind: "result", name: "see", callId: "repeat", outcome: { kind: "succeeded", data: null,
      model: [image, file(4, "video/mp4", "unsupported.mp4")] } }, positions: [{ record: 8, part: 1 }, { record: 8, part: 2 }] },
  ], "s1", content, ["document", "audio", "image"], true, new AbortController().signal);
  expect(messages).toMatchObject([
    { parts: [{ text: expect.stringContaining('<removed-attachment record="5" part="1"') }, text, { text: expect.stringContaining('filename="a&amp;&quot;b.pdf"') },
      { text: expect.stringMatching(/^<attachment record="5" part="4" [^>]*\/>$/) }, image] },
    { outcome: { model: [{ fileLabel: true, text: expect.stringContaining('record="8" part="1"') }, image, { text: expect.stringContaining("not configured") }] } },
  ]);
  expect(removed).toEqual(expect.arrayContaining([{ record: 5, part: 1, attachment: small }, { record: 5, part: 3, attachment: pdf }]));
  expect(removed).toHaveLength(2);
});

it("keeps the attachment budget and pruning target without enabling recall when tools cannot run", async () => {
  const project = createAttachmentProjection(await temporaryDirectory());
  const marker = { kind: "text", text: '<tool-record id="T2"/>' } as const;
  const image = file(1, "image/webp", "screen.webp");
  const content = {
    size: () => 5 * 1024 * 1024,
    read: async () => { throw Error("Unexpected read"); }, async *open() { throw Error("Unexpected stream"); },
  };
  const { messages, removed } = await project([
    { item: { kind: "result", name: "see", callId: "first", outcome: { kind: "succeeded", data: null,
      model: [marker, image] } }, positions: [undefined, { record: 2, part: 1 }] },
    { item: { kind: "input", parts: [image] }, positions: [{ record: 3, part: 1 }] },
  ], "s1", content, ["image"], false, new AbortController().signal);
  expect(messages).toMatchObject([
    { outcome: { model: [marker, { kind: "text", text: expect.stringContaining("8 MiB") }] } },
    { parts: [{ text: expect.stringContaining('record="3" part="1"') }, image] },
  ]);
  expect(JSON.stringify(messages)).not.toContain("removed-attachment");
  expect(removed).toHaveLength(0);
});
