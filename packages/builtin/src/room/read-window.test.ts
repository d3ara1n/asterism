import { expect, it } from "vitest";
import { event, node } from "@asterism-app/runtime/session/test-nodes.ts";
import { historyFixture } from "../shared/history-fixture.ts";
import { RecordResidencyWindow } from "../shared/record-window.ts";
import { Room, RoomMessage, RoomTopicChanged } from "./contract.ts";
import { observeRoom, readRoomWindow } from "./read-window.ts";

const source = (id: string) => ({ plugin: "asterism.builtin", resource: { sessionId: "s", id, kind: Room.kind } });
const message = (id: string, parent: string | null, room = "r") => node(id, parent, event(RoomMessage.id,
  { sender: { kind: "user" }, parts: [{ kind: "text", text: id }] }, { source: source(room) }));

it("keeps the message read across topic and other-room changes, but replaces it on an equal-length fork", async () => {
  const first = message("one", null), second = message("two", "one");
  const initial = observeRoom(null, historyFixture([first, second]).remote, "r")!;
  const topic = node("topic", "two", event(RoomTopicChanged.id, { topic: "New" }, { source: source("r") }));
  const updated = historyFixture([first, second, topic, message("other", "topic", "another")]);
  expect(observeRoom(initial, updated.remote, "r")).toBe(initial);
  const fork = historyFixture([first, second, message("fork", "one")]);
  const resumed = observeRoom(initial, fork.remote, "r")!;
  const result = await readRoomWindow(resumed.snapshot, "r", new RecordResidencyWindow());
  expect(result.messages.map(entry => entry.id)).toEqual(["one", "fork"]);
});

it("can locate a new message after resuming an older window without loading the intervening bodies", async () => {
  const path = Array.from({ length: 12 }, (_, i) => message(String(i), i ? String(i - 1) : null));
  const window = new RecordResidencyWindow({ chunkSize: 2, initialSize: 2 });
  const initial = observeRoom(null, historyFixture(path).remote, "r")!;
  const first = await readRoomWindow(initial.snapshot, "r", window);
  expect(window.locate(first.index, "0")).toBe("teleported");
  const latest = historyFixture([...path, message("target", "11")]);
  const resumed = observeRoom(initial, latest.remote, "r")!;
  const old = await readRoomWindow(resumed.snapshot, "r", window);
  expect(old.later).toBe(true);
  expect(window.locate(old.index, "target")).toBe("teleported");
  const landed = await readRoomWindow(resumed.snapshot, "r", window);
  expect(landed.messages.at(-1)?.id).toBe("target");
  expect(latest.reads).not.toContain("6");
});
