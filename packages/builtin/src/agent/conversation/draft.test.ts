import { describe, expect, it, vi } from "vitest";
import { createMessageDraft, copyDraft } from "./draft.ts";
import type { ContentReader, RendererContentInput } from "@asterism-app/sdk/renderer";
import type { ContentRef } from "@asterism-app/sdk/contracts";

const ref: ContentRef = { "$asterism.content": "00000000-0000-4000-8000-000000000001" };
const forbidden = (): never => { throw new Error("Unexpected content access."); };
const reader = { release: async () => {}, read: forbidden, open: forbidden, retain: forbidden };
describe("Message file drafts", () => {
  it("keeps preview identities distinct across editors even for the same name and deduplicated content", async () => {
    const createContent = () => ({ ...reader, stage: async () => ref, close: async () => {} });
    const first = createMessageDraft(createContent), second = createMessageDraft(createContent);
    const file = new File(["image"], "shot.png", { type: "image/png" });
    await first.add([file]);
    await second.add([file]);
    expect(first.getSnapshot().files[0]!.id).not.toBe(second.getSnapshot().files[0]!.id);
    await first.close();
    await second.close();
  });
  it("retrieves and resends references without accessing content storage", async () => {
    const content: RendererContentInput = { ...reader, stage: forbidden, release: forbidden, close: async () => {} };
    const parts = [{ kind: "file-reference" as const, filename: "report.pdf",
      ref: { source: { sessionId: "other", id: "directory", kind: "example/directory" }, locator: { path: "report.pdf" } } }];
    const draft = createMessageDraft(() => content);
    draft.restore(await copyDraft(parts, content, content));
    expect(draft.parts()).toEqual(parts);
    draft.remove(0);
    expect(draft.parts()).toEqual([]);
    await draft.close();
  });
  it("retains stored files in order, including duplicates, without counting references or transferring bytes", async () => {
    const video = { "$asterism.content": "00000000-0000-4000-8000-000000000002" };
    const source: ContentReader = { read: forbidden, open: forbidden };
    let closed = false;
    const retain = vi.fn(async (_refs: readonly ContentRef[], _source: ContentReader) => {});
    const content: RendererContentInput = { ...reader, stage: forbidden, retain, close: async () => { closed = true; } };
    const parts = [{ kind: "text" as const, text: "  Keep spaces\n" },
      { kind: "file" as const, file: ref, filename: "photo.png", mediaType: "image/png" },
      { kind: "file-reference" as const, ref: { source: { sessionId: "other", id: "directory", kind: "example/directory" }, locator: "report.pdf" } },
      { kind: "file" as const, file: ref, filename: "copy.png", mediaType: "image/png" },
      { kind: "file" as const, file: video, filename: "clip.mp4", mediaType: "video/mp4", size: 8_000_000_000 }];
    const copied = await copyDraft(parts, source, content);
    expect(retain).toHaveBeenCalledExactlyOnceWith([ref, ref, video], source);
    const draft = createMessageDraft(() => content);
    draft.restore(copied);
    expect(draft.parts(false)).toEqual(parts);
    expect(closed).toBe(false);
    draft.lock(true); draft.setText("Changed"); draft.remove(0);
    expect(draft.parts(false)).toEqual(parts);
    draft.lock(false); await draft.close();
    expect(closed).toBe(true);
  });
  it("preserves interleaved parts during handoff and combines text only when restoring the composer", async () => {
    const content = { ...reader, stage: forbidden, retain: async () => {}, close: async () => {} };
    const file = { kind: "file" as const, file: ref, mediaType: "image/png" };
    const parts = [{ kind: "text" as const, text: "Before" }, file, { kind: "text" as const, text: "After" }];
    const copied = await copyDraft(parts, reader, content);
    expect(copied.parts).toEqual(parts);
    const draft = createMessageDraft(() => content);
    draft.restore(copied);
    expect(draft.parts(false)).toEqual([{ kind: "text", text: "Before\nAfter" }, file]);
    await draft.close();
  });
  // If the handoff is incomplete, the new hold must be released; the caller has not committed the persistent exchange, so the original draft can be retained for retry.
  it("Attachment handoff failure closes the new hold without delivering a partial draft", async () => {
    let closed = false;
    await expect(copyDraft([{ kind: "file", file: ref, mediaType: "image/png" }], reader,
      { ...reader, stage: forbidden, retain: async () => { throw new Error("Retention failed"); }, close: async () => { closed = true; } }))
      .rejects.toThrow("Retention failed");
    expect(closed).toBe(true);
  });
  it("Repeated submission-input retrieval does not upload again; success clears the draft, and the next input uses a new content scope", async () => {
    let uploads = 0, closed = 0, scopes = 0;
    const draft = createMessageDraft((): RendererContentInput => {
      scopes++; return { ...reader, async stage() { uploads++; return ref; }, async close() { closed++; } };
    });
    draft.setText("Review");
    await draft.add([new File(["image"], "shot.png", { type: "image/png" })]);
    const first = draft.parts(), scope = draft.content();
    expect(draft.parts()).toEqual(first);
    expect(draft.content()).toBe(scope);
    expect(uploads).toBe(1);
    draft.accepted();
    expect(draft.parts()).toEqual([]);
    expect(closed).toBe(1);
    await draft.add([new File(["webp"], "scan.webp")]);
    expect(scopes).toBe(2);
    expect(draft.parts()).toEqual([{ kind: "file", file: ref, mediaType: "image/webp", filename: "scan.webp", size: 4 }]);
    await draft.close();
  });
  it("Late upload results after cancellation do not enter the pending message; the body is preserved and can be uploaded again", async () => {
    let finish!: (ref: ContentRef) => void;
    const pending = new Promise<ContentRef>(resolve => { finish = resolve; });
    const release = vi.fn(async (_ref: ContentRef) => {});
    let started!: () => void;
    const staging = new Promise<void>(resolve => { started = resolve; });
    const draft = createMessageDraft(() => ({ ...reader, stage: async () => { started(); return pending; }, release, close: async () => {} }));
    draft.setText("Keep this text");
    const uploading = draft.add([new File(["image"], "shot.png", { type: "image/png" })]);
    expect(draft.getSnapshot().uploading).toBe(true);
    await staging;
    draft.cancelUpload(); finish(ref); await uploading;
    expect(release).toHaveBeenCalledWith(ref);
    expect(draft.parts()).toEqual([{ kind: "text", text: "Keep this text" }]);
    expect(draft.getSnapshot()).toMatchObject({ uploading: false, error: null });
    await draft.add([new File(["image"], "shot.png", { type: "image/png" })]);
    expect(draft.getSnapshot().files).toHaveLength(1);
    await draft.close();
  });
  it("releases a removed attachment only when the draft no longer uses its deduplicated reference", async () => {
    const other: ContentRef = { "$asterism.content": "00000000-0000-4000-8000-000000000002" };
    const release = vi.fn(async (_ref: ContentRef) => {});
    const close = vi.fn(async () => {});
    const draft = createMessageDraft(() => ({ ...reader, release, close, async stage(file) {
      return (file as File).name === "other" ? other : ref;
    } }));
    await draft.add([new File(["same"], "first"), new File(["same"], "second"), new File(["other"], "other")]);
    draft.remove(0);
    expect(release).not.toHaveBeenCalled();
    draft.remove(0);
    expect(release).toHaveBeenCalledExactlyOnceWith(ref);
    expect(close).not.toHaveBeenCalled();
    expect(draft.parts()).toMatchObject([{ kind: "file", file: other }]);
    await draft.close();
  });
  it("Reports a failed addition once without leaving an inline error or discarding staged files", async () => {
    const draft = createMessageDraft(() => ({ ...reader, close: async () => {}, async stage(file) {
      if ((file as File).name === "failed.png") throw new Error("Upload failed");
      return ref;
    } }));
    draft.setText("Keep this text");
    const onError = vi.fn();
    await draft.add([new File(["ok"], "ok.png", { type: "image/png" }), new File(["bad"], "failed.png", { type: "image/png" })], onError);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(draft.getSnapshot()).toMatchObject({ uploading: false, uploads: [], error: null });
    expect(draft.parts()).toEqual([{ kind: "text", text: "Keep this text" }, { kind: "file", file: ref, mediaType: "image/png", filename: "ok.png", size: 2 }]);
    await draft.close();
  });
  // A card must not remount when its upload completes, and a file withdrawn before staging must never reach the hold.
  it("Accepted files appear as pending at once, keep their identity on completion, and a withdrawn queued file is never staged", async () => {
    const staged: string[] = [];
    let finish!: () => void;
    const first = new Promise<void>(resolve => { finish = resolve; });
    const draft = createMessageDraft(() => ({ ...reader, close: async () => {},
      stage: async value => { staged.push((value as File).name); if (staged.length === 1) await first; return ref; } }));
    const adding = draft.add([new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.png", { type: "image/png" })]);
    const [a, b] = draft.getSnapshot().uploads;
    expect([a?.name, b?.name]).toEqual(["a.png", "b.png"]);
    draft.removeUpload(b!.id);
    finish(); await adding;
    expect(staged).toEqual(["a.png"]);
    expect(draft.getSnapshot()).toMatchObject({ uploading: false, uploads: [], files: [{ id: a!.id }] });
    await draft.close();
  });
  it("Replacing an archived input preserves saved text formatting and releases the previous attachments while locked", async () => {
    let closed = false;
    const draft = createMessageDraft(() => ({ ...reader, stage: async () => ref, close: async () => { closed = true; } }));
    draft.setText("Previous input");
    await draft.add([new File(["image"], "shot.png", { type: "image/png" })]);
    draft.lock(true);
    draft.accepted("  Review the changes:\n\n- Check behavior\n- Check ownership\n");
    expect(draft.getSnapshot()).toMatchObject({
      text: "  Review the changes:\n\n- Check behavior\n- Check ownership\n",
      files: [],
      locked: true,
    });
    expect(closed).toBe(true);
    draft.lock(false);
    await draft.close();
  });
});
