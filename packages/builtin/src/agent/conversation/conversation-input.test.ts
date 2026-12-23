import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";
import type { ContentReader, RendererContentInput } from "@asterism-app/sdk/renderer";
import type { ModelInputPart } from "@asterism-app/sdk/contracts";
import { ConversationInput } from "./conversation-input";
import { composerContent } from "./draft";

const ref = { "$asterism.content": "00000000-0000-4000-8000-000000000001" };
const reader: ContentReader = { read: async () => new Uint8Array([1, 2, 3]), async *open() { yield new Uint8Array([1, 2, 3]); } };
function setup(retain: RendererContentInput["retain"] = async () => {}) {
  const holds: { closed: boolean }[] = [];
  const content = (): RendererContentInput => {
    const hold = { closed: false }; holds.push(hold);
    return { ...reader, retain, stage: async () => ref, release: async () => {}, close: async () => { hold.closed = true; } };
  };
  return { input: new ConversationInput(content), content, holds };
}

// These cases cover the input owner's admission/recovery boundary, rather than mounting conversation controls.
describe("Conversation input operations", () => {
  it("offers a prediction again after clearing text without turning it into a draft", async () => {
    const { input } = setup();
    const offer = { status: "ready" as const, replyId: "reply", text: "Continue" };
    const content = () => composerContent(input.draft.getSnapshot(), offer);
    input.draft.setText("Instead ");
    expect(content()).toMatchObject({ visible: null, pending: [{ kind: "text", text: "Instead " }] });
    input.draft.setText(" ");
    expect(content()).toMatchObject({ visible: null, pending: null });
    input.draft.setText("");
    expect(content()).toMatchObject({ visible: offer, pending: [{ kind: "text", text: "Continue" }], hasDraft: false });
    await input.close();
  });

  it("clears the editor and retires the answered reply in the same snapshot, including late predictions", async () => {
    const { input } = setup();
    const offer = { status: "ready" as const, replyId: "prior", text: "Continue" };
    input.draft.setText("My own message");
    const snapshots: ReturnType<typeof composerContent>[] = [];
    const unsubscribe = input.draft.subscribe(() => snapshots.push(composerContent(input.draft.getSnapshot(), offer)));
    input.accepted("", offer.replyId);
    unsubscribe();
    expect(snapshots).toEqual([{ visible: null, pending: null, hasDraft: false }]);
    const state = input.draft.getSnapshot();
    expect(composerContent(state, { status: "idle", replyId: "prior" }).visible).toBeNull();
    expect(composerContent(state, { status: "generating", replyId: "prior" }).visible).toBeNull();
    expect(composerContent(state, { ...offer, replyId: "next" }).pending).toEqual([{ kind: "text", text: "Continue" }]);
    await input.close();
  });

  it("defers prediction until both pending and attached files are gone", async () => {
    const { input } = setup();
    const offer = { status: "idle" as const, replyId: "reply" };
    const content = () => composerContent(input.draft.getSnapshot(), offer);
    const adding = input.draft.add([new File(["notes"], "notes.txt", { type: "text/plain" })]);
    expect(content().visible).toBeNull();
    await adding;
    expect(content()).toMatchObject({ visible: null, pending: [{ kind: "file", filename: "notes.txt" }] });
    input.draft.remove(0);
    expect(content()).toMatchObject({ visible: offer, pending: null });
    await input.close();
  });

  it("A failed attachment retention leaves the session on the original branch", async () => {
    const { input } = setup(async () => { throw new Error("Attachment unavailable"); });
    let moved = false;
    await expect(input.reedit([{ kind: "file", file: ref, mediaType: "image/png" }], reader,
      async () => { moved = true; return true; }, async () => true)).rejects.toThrow("Attachment unavailable");
    expect(moved).toBe(false);
    await input.close();
  });

  it("A rejected rewind leaves the unsent input in drafts without restoring the selected message", async () => {
    const { input } = setup();
    input.draft.setText("Unsent");
    const saved: string[] = [];
    const completed = await input.reedit([{ kind: "text", text: "Sent" }], reader, async () => false,
      async () => { saved.push(input.draft.getSnapshot().text); return true; });
    expect(completed).toBe(false);
    expect(saved).toEqual(["Unsent"]);
    expect(input.draft.parts()).toEqual([]);
    await input.close();
  });

  it("A failed draft save prevents navigation, keeps the old attachment and releases the incoming copy", async () => {
    const { input, holds } = setup();
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    const parts = [{ kind: "file" as const, file: ref, mediaType: "image/png", filename: "sent.png" }];
    let moved = false;
    await input.reedit(parts, reader, async () => { moved = true; return true; }, async () => false);
    expect(moved).toBe(false);
    expect(input.draft.parts()).toMatchObject([{ filename: "unsent.png" }]);
    expect(holds.map(hold => hold.closed)).toEqual([false, true]);
    await input.close();
  });

  it("Re-editing transfers attachment ownership to the restored message", async () => {
    const { input, holds } = setup();
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    const parts = [{ kind: "text" as const, text: "Sent" }, { kind: "file" as const, file: ref, mediaType: "image/png" }];
    const completed = await input.reedit(parts, reader, async () => true, async () => true);
    expect(completed).toBe(true);
    expect(input.draft.parts(false)).toEqual(parts);
    expect(holds.map(hold => hold.closed)).toEqual([true, false]);
    await input.close();
  });

  it("Releases each failed save copy while keeping the editor available for another attempt", async () => {
    const { input, content, holds } = setup();
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    expect(await input.mutate(() => input.saveCurrent(content, async () => false))).toBe(false);
    expect(holds.map(hold => hold.closed)).toEqual([false, true]);
    const failure = new Error("Connection closed");
    await expect(input.mutate(() => input.saveCurrent(content, async () => { throw failure; }))).rejects.toBe(failure);
    expect(holds.map(hold => hold.closed)).toEqual([false, true, true]);
    expect(input.draft.parts()).toMatchObject([{ filename: "unsent.png" }]);
    await input.close();
  });

  it("Releases the incoming hold if preparing the replacement fails before exchange admission", async () => {
    const { input, content, holds } = setup(async (_refs, source) => {
      if (source !== reader) throw new Error("Replacement unavailable");
    });
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    const item = { id: nanoid(16), parts: [{ kind: "file" as const, file: ref, mediaType: "image/png" }] };
    await expect(input.mutate(async () => (await input.exchange(item, reader, content,
      async () => { throw new Error("An incomplete exchange must not be submitted."); })).ok)).rejects.toThrow("Replacement unavailable");
    expect(input.getSnapshot()).toBe("idle");
    expect(holds.map(hold => hold.closed)).toEqual([false, true, true]);
    expect(input.draft.parts()).toMatchObject([{ filename: "unsent.png" }]);
    await input.close();
  });

  it("Retains both exchange holds after a lost receipt, blocks other mutations, and notifies retry state without changing the editor lock", async () => {
    const { input, content, holds } = setup();
    input.draft.setText("Replacement");
    await input.draft.add([new File(["old"], "old.png", { type: "image/png" })]);
    const file: Extract<ModelInputPart, { kind: "file" }> = { kind: "file", file: ref, mediaType: "image/png", filename: "a.png" };
    const item = { id: nanoid(16), parts: [{ kind: "text" as const, text: "Original" }, file] };
    const observed: { phase: string; locked: boolean }[] = [];
    const unsubscribe = input.subscribe(() => observed.push({ phase: input.getSnapshot(), locked: input.draft.getSnapshot().locked }));
    let committed: string | null = null, writes = 0;
    const invoke = async (value: { submissionId: string }) => {
      if (committed === value.submissionId) return { ok: true as const };
      committed = value.submissionId; writes++;
      return { ok: false as const, error: { code: "unavailable", message: "Receipt lost" } };
    };
    expect(await input.mutate(async () => (await input.exchange(item, reader, content, invoke)).ok)).toBe(false);
    expect(input.getSnapshot()).toBe("unconfirmed");
    expect(holds.map(hold => hold.closed)).toEqual([false, false, false]);
    let entered = false;
    expect(await input.mutate(async () => { entered = true; return true; })).toBe(false);
    expect(entered).toBe(false);
    input.draft.setText("Changed");
    expect(input.draft.getSnapshot().text).toBe("Replacement");
    expect((await input.retryExchange(invoke))?.ok).toBe(true);
    expect(writes).toBe(1);
    expect(input.draft.parts(false)).toEqual(item.parts);
    // The incoming hold becomes the editor's hold; the previous editor and exchange-copy holds are released.
    expect(holds.map(hold => hold.closed)).toEqual([true, false, true]);
    expect(observed).toEqual([
      { phase: "working", locked: true },
      { phase: "unconfirmed", locked: true },
      { phase: "retrying", locked: true },
      { phase: "idle", locked: false },
    ]);
    unsubscribe();
    await input.close();
    expect(holds.map(hold => hold.closed)).toEqual([true, true, true]);
  });

  it("An explicit rejection for a missing draft preserves the editor, releases copied content, and ends recovery", async () => {
    const { input, content, holds } = setup();
    input.draft.setText("Editor");
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    const item = { id: nanoid(16), parts: [{ kind: "text" as const, text: "Old" }] };
    const result = await input.mutate(async () => (await input.exchange(item, reader, content,
      async () => ({ ok: false, error: { code: "not_found", message: "Already sent" } }))).ok);
    expect(result).toBe(false);
    expect(input.getSnapshot()).toBe("idle");
    expect(input.draft.getSnapshot()).toMatchObject({ text: "Editor", locked: false });
    expect(holds.map(hold => hold.closed)).toEqual([false, true, true]);
    expect(await input.retryExchange(async () => { throw new Error("No exchange should remain."); })).toBeNull();
    await input.close();
  });

  it("Transport exceptions keep the same exchange available across failed retries", async () => {
    const { input, content } = setup();
    input.draft.setText("Editor");
    const item = { id: nanoid(16), parts: [{ kind: "text" as const, text: "Original" }] };
    const failure = new Error("Connection closed");
    let submitted: unknown;
    await expect(input.mutate(async () => (await input.exchange(item, reader, content,
      async value => { submitted = value; throw failure; })).ok)).rejects.toBe(failure);
    expect(input.getSnapshot()).toBe("unconfirmed");
    await expect(input.retryExchange(async () => { throw failure; })).rejects.toBe(failure);
    expect(input.getSnapshot()).toBe("unconfirmed");
    expect(input.draft.getSnapshot()).toMatchObject({ text: "Editor", locked: true });
    let retried: unknown;
    await input.retryExchange(async value => { retried = value; return { ok: true }; });
    expect(retried).toBe(submitted);
    expect(input.getSnapshot()).toBe("idle");
    expect(input.draft.getSnapshot()).toMatchObject({ text: "Original", locked: false });
    await input.close();
  });

  it("Closing the editor releases both unconfirmed exchange holds and the original draft", async () => {
    const { input, content, holds } = setup();
    await input.draft.add([new File(["old"], "unsent.png", { type: "image/png" })]);
    const item = { id: nanoid(16), parts: [{ kind: "file" as const, file: ref, mediaType: "image/png" }] };
    await input.mutate(async () => (await input.exchange(item, reader, content,
      async () => ({ ok: false, error: { code: "unavailable", message: "Receipt lost" } }))).ok);
    expect(input.getSnapshot()).toBe("unconfirmed");
    await input.close();
    expect(holds.map(hold => hold.closed)).toEqual([true, true, true]);
  });

  it("A failed ordinary mutation rejects reentry and unlocks without inventing exchange recovery", async () => {
    const { input } = setup();
    input.draft.setText("Unsent");
    const failure = new Error("Submission failed");
    await expect(input.mutate(async () => {
      let entered = false;
      expect(await input.mutate(async () => { entered = true; return true; })).toBe(false);
      expect(entered).toBe(false);
      input.draft.setText("Changed");
      throw failure;
    })).rejects.toBe(failure);
    expect(input.getSnapshot()).toBe("idle");
    expect(input.draft.getSnapshot()).toMatchObject({ text: "Unsent", locked: false });
    input.draft.setText("Editable again");
    expect(input.draft.getSnapshot().text).toBe("Editable again");
    await input.close();
  });
});
