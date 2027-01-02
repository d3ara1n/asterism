import { describe, expect, it } from "vitest";
import { SessionRecordStore } from "./records";
import { nodeInfo } from "@asterism-app/runtime/session/view";
import { agentSource, created, event, node, removed } from "@asterism-app/runtime/session/test-nodes";
import type { SessionBridge, SessionNode } from "@asterism-app/runtime/shared/session";

function fixture(nodes: SessionNode[]) {
  const requests: string[][] = [];
  let failed = false;
  const stored = new Map(nodes.map(node => [node.id, node]));
  const bridge: SessionBridge = {
    async execute(command) {
      if (command.type !== "records.read") throw new Error("Unexpected command.");
      requests.push(command.ids);
      if (failed) return { ok: false, error: { code: "unavailable", message: "Read failed" } };
      return { ok: true, reply: { kind: "records", nodes: command.ids.map(id => stored.get(id)!) } };
    },
    onChanged: () => () => {},
  };
  const store = new SessionRecordStore(bridge, "s");
  const snapshot = (values = [...stored.values()], cursor = values.at(-1)?.id ?? null) => store.snapshot({
    sessionId: "s", title: "Session", cursor, nodes: values.map((node, index) => nodeInfo(node, index + 1)),
    pending: values.filter(node => node.pending),
  });
  return { store, stored, snapshot, requests, fail: (value: boolean) => { failed = value; } };
}

describe("Remote record observations", () => {
  // Cancelling one view must end its observation without cancelling another view sharing the same transport batch.
  it("cancels a reader independently of another reader of the same body", async () => {
    const f = fixture([node("a", null, event("test/body", "Saved"))]), snapshot = f.snapshot();
    const controller = new AbortController();
    const cancelled = snapshot.records.all({ scope: "session" }, { signal: controller.signal });
    const retained = snapshot.records.all({ scope: "timeline" });
    controller.abort(new Error("View closed"));
    await expect(cancelled).rejects.toThrow("View closed");
    expect((await retained)[0]?.data).toBe("Saved");
    expect(f.requests).toEqual([["a"]]);
  });
  // Independently mounted views must neither fetch nor own duplicate finalized bodies.
  it("shares bodies across concurrent readers and snapshots while keeping the complete metadata tree", async () => {
    const f = fixture([node("a", null, event("test/body", { text: "First" })), node("b", "a", event("test/body", { text: "Second" })),
      node("fork", "a", event("test/body", { text: "Other branch" }))]);
    const snapshot = f.snapshot(undefined, "b");
    expect(snapshot.records.index({ scope: "session" }).map(info => info.id)).toEqual(["a", "b", "fork"]);
    // IDs restrict membership, not ordering. Looking up a tip must not request its body.
    expect(snapshot.records.index({ scope: "timeline", ids: ["fork", "b", "a"], edge: "last" })[0]?.id).toBe("b");
    expect(snapshot.records.index({ scope: "session", ids: ["fork", "b", "a"], edge: "last" })[0]?.id).toBe("fork");
    expect(snapshot.records.index({ scope: "timeline", ids: ["fork"], edge: "last" })[0]).toBeUndefined();
    expect(f.requests).toEqual([]);
    const [first, second] = await Promise.all([
      snapshot.records.all({ scope: "timeline", from: "b" }),
      snapshot.records.all({ scope: "session", ids: ["b"] }),
    ]);
    expect(f.requests).toEqual([["b"]]);
    expect(first[0]).toBe(second[0]);
    expect((await f.snapshot().records.all({ scope: "session", ids: ["b"] }))[0]).toBe(first[0]);
    expect(snapshot.records.index({ scope: "timeline" }).map(info => info.id)).toEqual(["a", "b"]);
    await expect(snapshot.records.all({ scope: "timeline", from: "fork" })).rejects.toThrow("outside the selected scope");
  });

  // An operation may complete before the first body read of its old snapshot.
  it("retains the captured pending body after completion without poisoning finalized body sharing", async () => {
    const pending = node("operation", null, { ...event("test/operation", { input: "Question", output: null }), pending: true });
    const f = fixture([pending]), old = f.snapshot();
    f.stored.set(pending.id, { ...pending, pending: false, data: { input: "Question", output: "Answer" } });
    const current = f.snapshot();
    expect((await current.records.all({ scope: "timeline" }))[0]).toMatchObject({ pending: false, data: { output: "Answer" } });
    expect((await old.records.all({ scope: "timeline" }))[0]).toMatchObject({ pending: true, data: { output: null } });
    expect(old.records.index({ scope: "timeline", edge: "last" })[0]?.pending).toBe(true);
    expect(current.records.index({ scope: "timeline", edge: "last" })[0]?.pending).toBe(false);
    expect(f.requests).toEqual([["operation"]]);
  });

  it("keeps the session upper bound distinct from the path when alternating delayed reads across a fork", async () => {
    const root = node("root", null, created("a", "Reader"));
    const left = node("left", root.id, removed("a"));
    const right = node("right", root.id, created("b", "Writer"));
    const { store } = fixture([root, left, right]);
    const initial = { sessionId: "s", title: "Session", nodes: [nodeInfo(root, 1), nodeInfo(left, 2)], pending: [] };
    const before = store.snapshot({ ...initial, cursor: left.id });
    const rewind = store.snapshot({ ...initial, cursor: root.id });
    const fork = store.snapshot({ ...initial, ...store.apply(initial, [right]), cursor: right.id });
    const query = { scope: "timeline" as const, contracts: [root.contract, left.contract] };
    expect(fork.records.index({ ...query, edge: "last" })[0]?.id).toBe("right");
    expect(rewind.records.index({ ...query, edge: "last" })[0]?.id).toBe("root");
    expect(() => rewind.records.index({ ...query, before: "right" })).toThrow("outside the selected scope");
    expect(() => rewind.records.index({ scope: "session", before: "right" })).toThrow("outside the selected scope");
    expect(rewind.records.index({ scope: "session", ids: ["right", "left"] }).map(r => r.id)).toEqual(["left"]);
    const reading = before.resources.all();
    expect(fork.records.index({ ...query, source: null }).map(r => r.id)).toEqual(["root", "right"]);
    expect(before.records.index({ ...query, edge: "last" })[0]?.id).toBe("left");
    expect(() => fork.records.index({ ...query, from: "left", ids: [] })).toThrow("outside the selected scope");
    expect(await reading).toEqual([]);
    expect((await fork.resources.all()).map(r => r.title)).toEqual(["Reader", "Writer"]);
  });

  it("bounds a fork by path positions before filtering out the range anchors", () => {
    const { snapshot } = fixture([
      node("root", null, event("test/body", "Root")),
      node("left", "root", event("test/body", "Other branch")),
      node("right", "root", event("test/body", "This branch")),
      node("tip", "right", event("test/body", "Tip")),
    ]);
    const { records } = snapshot();
    const range = { from: "root", before: "tip", ids: ["left", "right"] };
    expect(records.index({ scope: "timeline", ...range }).map(r => r.id)).toEqual(["right"]);
    expect(records.index({ scope: "session", ...range }).map(r => r.id)).toEqual(["left", "right"]);
    expect(records.index({ scope: "timeline", from: "right", before: "tip" }).map(r => r.id)).toEqual(["right"]);
  });

  it("uses each observation's operation state even when the indexed path was built before completion", async () => {
    const op = node("op", null, { ...event("test/tool", "Running", { source: agentSource("a") }), pending: true });
    const done = { ...op, data: "Result", pending: false };
    const { store } = fixture([done]);
    const state = { sessionId: "s", title: "Session", cursor: op.id, nodes: [nodeInfo(op, 1)], pending: [op] };
    const first = store.snapshot(state);
    const query = { scope: "timeline" as const, source: "a", contracts: [op.contract] };
    expect(first.records.index({ ...query, edge: "last" })[0]?.pending).toBe(true);
    const next = store.snapshot({ ...state, ...store.apply(state, [], [done]) });
    expect(next.records.index({ ...query, edge: "last" })[0]).toMatchObject({ sequence: 1, pending: false });
    expect((await next.records.all(query))[0]?.data).toBe("Result");
    expect((await first.records.all(query))[0]?.data).toBe("Running");
    expect(first.records.index({ ...query, edge: "last" })[0]?.pending).toBe(true);
  });

  // A failed transfer is not an empty query and must not leave a permanently rejected cache entry.
  it("exposes read failure and permits a subsequent read to retry", async () => {
    const f = fixture([node("a", null, event("test/body", "Saved"))]), snapshot = f.snapshot();
    f.fail(true);
    await expect(snapshot.records.all({ scope: "session" })).rejects.toThrow("Read failed");
    f.fail(false);
    expect((await snapshot.records.all({ scope: "session" }))[0]?.data).toBe("Saved");
    expect(f.requests).toEqual([["a"], ["a"]]);
  });
});
