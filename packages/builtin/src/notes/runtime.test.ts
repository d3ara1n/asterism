import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BuiltinApplicationService as ApplicationService } from "../testing.ts";
import * as runtimeModules from "@asterism-app/runtime/plugins/loader.ts";
import { foldWorkbench } from "@asterism-app/runtime/session/fold.ts";
import { flat } from "@asterism-app/runtime/session/test-nodes.ts";
import type { SessionDataStore } from "@asterism-app/runtime/session/data.ts";
import { resourceCall, type Json } from "@asterism-app/sdk/contracts";
import { Note, NoteChanged, SaveNoteText } from "./contract.ts";
import { NOTE_SNAPSHOT_INTERVAL } from "./delta.ts";

const roots: string[] = [], services: ApplicationService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function open() {
  const root = mkdtempSync(join(tmpdir(), "resource-contract-")); roots.push(root);
  let modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  let data!: SessionDataStore;
  const createModules = runtimeModules.loadPlugins;
  vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => {
    data = args[1].data; modules = createModules(...args); return modules;
  });
  const service = new ApplicationService(root); services.push(service);
  return { root, service, sessionId: service.sessions.tree.create("Resource"), modules, data };
}

describe("timeline-backed note", () => {
  it("stores creation text in ResourceCreated, rewinds and branches across timeline edits, and captures folded state in templates", async () => {
    const { service, sessionId, modules, data } = open();
    const initialText = Array.from({ length: 12 }, (_, i) => `Line ${i + 1}: initial text`).join("\n");
    await service.sessions.execute({
      type: "resource.create", sessionId, kind: Note.kind,
      creation: { id: "asterism.builtin/note.create" },
      input: { title: "Spec", content: initialText }, position: { x: 0, y: 0 },
    });
    const note = () => foldWorkbench(service.sessions.tree.timeline(sessionId).map(flat)).objects.find(object => object.kind === Note.kind)!;
    const ref = note();
    expect(ref.data).toEqual({ text: initialText });
    expect(data.entries(sessionId, ref.id)).toEqual([]);
    expect(modules.resources.project(ref).data).toEqual({ text: initialText });

    const call = async (name: string, args: Json) => {
      const current = note();
      const invocation = modules.tools.match(current).find(tool => tool.tool.name === name)!
        .prepare(current, null, args, { ref: { sessionId, id: "caller", kind: "test/agent" }, title: "Caller" });
      if (!("execute" in invocation)) throw new Error("Expected a tool invocation.");
      return invocation.execute(new AbortController().signal);
    };

    // Small replace records a compact delta on the timeline.
    const replaced = await call("replace", { find: "Line 6: initial", replace: "Line 6: revised" });
    expect(replaced).toMatchObject({ kind: "succeeded", data: { matches: 1 } });
    const afterReplace = initialText.replace("Line 6: initial", "Line 6: revised");
    const afterReplaceNode = service.sessions.tree.cursor(sessionId)!;
    expect(modules.resources.project(note()).data).toEqual({ text: afterReplace });
    expect(service.sessions.tree.node(sessionId, afterReplaceNode).data).toMatchObject({ kind: "delta" });

    expect(await call("write", "path other.txt\n--\nwrong target")).toMatchObject({ kind: "rejected", error: { code: "invalid_arguments" } });
    expect(service.sessions.tree.cursor(sessionId)).toBe(afterReplaceNode);

    // Full rewrite via write tool automatically chooses snapshot when delta would be larger.
    expect(await call("write", "--\nShort rewrite")).toMatchObject({ kind: "succeeded", data: { changed: true } });
    const afterRewriteNode = service.sessions.tree.cursor(sessionId)!;
    expect(modules.resources.project(note()).data).toEqual({ text: "Short rewrite" });
    expect(service.sessions.tree.node(sessionId, afterRewriteNode).data).toEqual({ kind: "snapshot", text: "Short rewrite" });

    // Rewinding cursor restores the note to the earlier branch point without losing the rewrite branch.
    await service.sessions.execute({ type: "select", sessionId, nodeId: afterReplaceNode });
    expect(modules.resources.project(note()).data).toEqual({ text: afterReplace });

    // Unified editor save action computes delta relative to the rewound timeline state and branches cleanly.
    const branchedText = afterReplace.replace("Line 12: initial", "Line 12: branched");
    await service.sessions.execute({
      type: "resource.command", sessionId, objectId: ref.id,
      command: resourceCall(SaveNoteText, { text: branchedText }),
    });
    expect(modules.resources.project(note()).data).toEqual({ text: branchedText });
    const branchedNode = service.sessions.tree.cursor(sessionId)!;
    expect(service.sessions.tree.node(sessionId, branchedNode).data).toMatchObject({ kind: "delta" });

    // Template save captures the folded timeline text into template creation data, not the stale initial text.
    const saved = await service.sessions.execute({
      type: "template.save", sessionId, title: "Folded Note Template", objectIds: [ref.id], folderId: null,
    });
    if (saved.kind !== "template.saved") throw new Error("Expected saved template.");
    const started = await service.sessions.execute({ type: "template.start", templateId: saved.templateId });
    if (started.kind !== "accepted") throw new Error("Expected started session.");
    const templatedNote = foldWorkbench(service.sessions.tree.timeline(started.sessionId).map(flat)).objects.find(object => object.kind === Note.kind)!;
    expect(templatedNote.data).toEqual({ text: branchedText });
    expect(modules.resources.project(templatedNote).data).toEqual({ text: branchedText });

    // Switching back to the rewrite leaf restores "Short rewrite".
    await service.sessions.execute({ type: "select", sessionId, nodeId: afterRewriteNode });
    expect(modules.resources.project(note()).data).toEqual({ text: "Short rewrite" });
  });

  it("emits a snapshot checkpoint after reaching the delta chain limit and rejects oversized or corrupt states", async () => {
    const { service, sessionId, modules } = open();
    const base = "x".repeat(400);
    await service.sessions.execute({
      type: "resource.create", sessionId, kind: Note.kind,
      creation: { id: "asterism.builtin/note.create" },
      input: { title: "Checkpointed", content: base }, position: { x: 0, y: 0 },
    });
    const note = () => foldWorkbench(service.sessions.tree.timeline(sessionId).map(flat)).objects.find(object => object.kind === Note.kind)!;
    const ref = note();

    for (let i = 1; i <= NOTE_SNAPSHOT_INTERVAL; i++) {
      await service.sessions.execute({
        type: "resource.command", sessionId, objectId: ref.id,
        command: resourceCall(SaveNoteText, { text: `${base}\n#${i}` }),
      });
      expect(service.sessions.tree.node(sessionId, service.sessions.tree.cursor(sessionId)!).data).toMatchObject({ kind: "delta" });
    }
    // The next edit hits the checkpoint interval and stores a snapshot.
    const checkpointText = `${base}\n#checkpoint`;
    await service.sessions.execute({
      type: "resource.command", sessionId, objectId: ref.id,
      command: resourceCall(SaveNoteText, { text: checkpointText }),
    });
    expect(service.sessions.tree.node(sessionId, service.sessions.tree.cursor(sessionId)!).data).toEqual({ kind: "snapshot", text: checkpointText });
    expect(modules.resources.project(note()).data).toEqual({ text: checkpointText });

    const call = async (name: string, args: Json) => {
      const current = note();
      const invocation = modules.tools.match(current).find(tool => tool.tool.name === name)!
        .prepare(current, null, args, { ref: { sessionId, id: "caller", kind: "test/agent" }, title: "Caller" });
      if (!("execute" in invocation)) throw new Error("Expected a tool invocation.");
      return invocation.execute(new AbortController().signal);
    };

    // Oversized replacement is rejected without appending a record.
    const beforeOversize = service.sessions.tree.cursor(sessionId);
    expect(await call("replace", { find: "x", replace: "y".repeat(300) })).toMatchObject({ kind: "rejected", error: { code: "note_too_large" } });
    expect(service.sessions.tree.cursor(sessionId)).toBe(beforeOversize);

    // Corrupt NoteChanged record makes the note unavailable and prevents tool overwrites.
    service.sessions.tree.appendToTimeline(sessionId, {
      contract: NoteChanged.id,
      data: { kind: "delta", ops: [[999_999, 1, "bad"]] },
      source: { plugin: "asterism.builtin", resource: { sessionId, id: ref.id, kind: Note.kind } },
      model: null, recipient: null,
    });
    expect(modules.resources.project(note()).data).toEqual({ text: null });
    expect(await modules.resources.inspect(note())).toMatchObject({ available: false, length: null });
    expect(await call("read", {})).toMatchObject({ kind: "rejected", error: { code: "note_unavailable" } });
    expect(await call("write", "--\nreplacement")).toMatchObject({ kind: "rejected", error: { code: "note_unavailable" } });
    expect(await call("replace", { find: "x", replace: "y" })).toMatchObject({ kind: "rejected", error: { code: "note_unavailable" } });
    // Template capture converts unavailable state into PluginApiError("unavailable").
    await expect(service.sessions.execute({
      type: "template.save", sessionId, title: "Broken Note Template", objectIds: [ref.id], folderId: null,
    })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("replays timelines exceeding the tail window without a tail snapshot, both from base text and from an earlier snapshot", async () => {
    const { service, sessionId, modules } = open();
    await service.sessions.execute({
      type: "resource.create", sessionId, kind: Note.kind,
      creation: { id: "asterism.builtin/note.create" },
      input: { title: "Long Delta Chain", content: "start" }, position: { x: 0, y: 0 },
    });
    const note = () => foldWorkbench(service.sessions.tree.timeline(sessionId).map(flat)).objects.find(object => object.kind === Note.kind)!;
    const ref = note();
    const source = { plugin: "asterism.builtin", resource: { sessionId, id: ref.id, kind: Note.kind } };

    // Append more than NOTE_SNAPSHOT_INTERVAL + 1 deltas directly so the tail window contains no snapshot.
    const longChain = NOTE_SNAPSHOT_INTERVAL + 6;
    let expected = "start";
    for (let i = 1; i <= longChain; i++) {
      const piece = `-${i}`;
      service.sessions.tree.appendToTimeline(sessionId, {
        contract: NoteChanged.id,
        data: { kind: "delta", ops: [[expected.length, 0, piece]] },
        source, model: null, recipient: null,
      });
      expected += piece;
    }
    expect(modules.resources.project(note()).data).toEqual({ text: expected });

    // Now add a snapshot followed by another > (NOTE_SNAPSHOT_INTERVAL + 1) deltas without any snapshot in the tail window.
    let anchored = "anchored";
    service.sessions.tree.appendToTimeline(sessionId, {
      contract: NoteChanged.id,
      data: { kind: "snapshot", text: anchored },
      source, model: null, recipient: null,
    });
    for (let i = 1; i <= longChain; i++) {
      const piece = `+${i}`;
      service.sessions.tree.appendToTimeline(sessionId, {
        contract: NoteChanged.id,
        data: { kind: "delta", ops: [[anchored.length, 0, piece]] },
        source, model: null, recipient: null,
      });
      anchored += piece;
    }
    expect(modules.resources.project(note()).data).toEqual({ text: anchored });

    // An undecodable NoteChanged record in the timeline marks the note unavailable.
    service.sessions.tree.appendToTimeline(sessionId, {
      contract: NoteChanged.id,
      data: { kind: "unknown_variant" },
      source, model: null, recipient: null,
    });
    expect(modules.resources.project(note()).data).toEqual({ text: null });
    expect(await modules.resources.inspect(note())).toMatchObject({ available: false, length: null });
  });
});
