import { describe, expect, it, vi } from "vitest";
import { ResourceRenamed } from "@asterism-app/sdk/contracts";
import { event, node } from "@asterism-app/runtime/session/test-nodes.ts";
import { parseEditorText } from "../editor/text-format.ts";
import { historyFixture } from "../shared/history-fixture.ts";
import { Note, NoteChanged } from "./contract.ts";
import { hasLiveNoteObserver, mountNoteObserver, noteSyncFingerprint, reconcileExternalNote, subscribeNoteObserver, updateNoteObserver } from "./editor-sync.ts";

describe("note editor external reconciliation", () => {
  it("ignores another note's edits but observes a different edit branch and host-written title changes", () => {
    const change = (id: string, parent: string | null, note: string) => node(id, parent,
      event(NoteChanged.id, { kind: "snapshot", text: id }, { source: {
        plugin: "asterism.builtin", resource: { id: note, kind: Note.kind, sessionId: "s" },
      } }));
    const initial = change("initial", null, "a");
    const edit = change("first", initial.id, "a");
    const fingerprint = (...nodes: typeof initial[]) => noteSyncFingerprint(historyFixture(nodes).remote, "a", "saved");
    const before = fingerprint(initial, edit);
    expect(fingerprint(initial, edit, change("other", edit.id, "b"))).toBe(before);
    expect(fingerprint(initial, edit, change("fork", initial.id, "a"))).not.toBe(before);
    expect(fingerprint(initial, edit, node("rename", edit.id, event(ResourceRenamed.id, { id: "a", title: "New" })))).not.toBe(before);
  });

  it("silently auto-syncs clean buffers and preserves CRLF format changes", () => {
    const initial = parseEditorText("line1\nline2");
    const result = reconcileExternalNote({
      savedText: "line1\nline2",
      bufferText: initial.content,
      format: initial.format,
      pendingSaveText: null,
      dismissedExternalText: null,
      externalBannerText: null,
    }, "line1\r\nupdated");
    expect(result).toEqual({
      action: "auto_sync",
      savedText: "line1\r\nupdated",
      bufferText: "line1\nupdated",
      format: { bom: false, lineSeparator: "\r\n" },
    });
  });

  it("raises a conflict banner on dirty external changes, respects dismiss for that revision, and re-shows on newer changes", () => {
    const initial = parseEditorText("v1");
    const conflict1 = reconcileExternalNote({
      savedText: "v1",
      bufferText: "local edit",
      format: initial.format,
      pendingSaveText: null,
      dismissedExternalText: null,
      externalBannerText: null,
    }, "v2");
    expect(conflict1).toEqual({
      action: "conflict",
      savedText: "v2",
      externalBannerText: "v2",
      dismissedExternalText: null,
    });

    // After dismissing v2, re-observing v2 stays dismissed.
    const dismissed = reconcileExternalNote({
      savedText: "v2",
      bufferText: "local edit",
      format: initial.format,
      pendingSaveText: null,
      dismissedExternalText: "v2",
      externalBannerText: null,
    }, "v2");
    expect(dismissed).toEqual({
      action: "noop",
      savedText: "v2",
      externalBannerText: null,
      dismissedExternalText: "v2",
    });

    // When v3 arrives externally, the conflict banner reappears.
    const conflict2 = reconcileExternalNote({
      savedText: "v2",
      bufferText: "local edit",
      format: initial.format,
      pendingSaveText: null,
      dismissedExternalText: "v2",
      externalBannerText: null,
    }, "v3");
    expect(conflict2).toEqual({
      action: "conflict",
      savedText: "v3",
      externalBannerText: "v3",
      dismissedExternalText: null,
    });
  });

  it("does not flash conflict when external text matches the current buffer or an in-flight save", () => {
    const initial = parseEditorText("v1");
    expect(reconcileExternalNote({
      savedText: "v1",
      bufferText: "saved locally",
      format: initial.format,
      pendingSaveText: null,
      dismissedExternalText: null,
      externalBannerText: "v2",
    }, "saved locally")).toEqual({
      action: "noop",
      savedText: "saved locally",
      externalBannerText: null,
      dismissedExternalText: null,
    });

    expect(reconcileExternalNote({
      savedText: "v1",
      bufferText: "typed more while saving",
      format: initial.format,
      pendingSaveText: "submitted save",
      dismissedExternalText: null,
      externalBannerText: null,
    }, "submitted save")).toEqual({
      action: "noop",
      savedText: "submitted save",
      externalBannerText: null,
      dismissedExternalText: null,
    });
  });

  it("notifies note editor subscribers only when the note fingerprint changes or mount presence flips", () => {
    const ref = { sessionId: "sess-1", id: "note-1" };
    const listener = vi.fn();
    const unsub = subscribeNoteObserver(ref, listener);
    expect(hasLiveNoteObserver(ref)).toBe(false);

    const unmount = mountNoteObserver(ref, "fp-1");
    expect(hasLiveNoteObserver(ref)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // Same fingerprint (layout-only or unrelated session change) does not trigger a reread.
    updateNoteObserver(ref, "fp-1");
    expect(listener).toHaveBeenCalledTimes(1);

    // Note-relevant change notifies immediately.
    updateNoteObserver(ref, "fp-2");
    expect(listener).toHaveBeenCalledTimes(2);

    // Unmounting notifies so NoteEditor can detect rollback/deletion.
    unmount();
    expect(hasLiveNoteObserver(ref)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(3);

    unsub();
  });
});
