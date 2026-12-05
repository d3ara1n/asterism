import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentUrl, thinkingLevels, type Json } from "@asterism-app/sdk/contracts";
import { Agent, AgentInputMessage, CreateAgent } from "@asterism-app/builtin-api/contracts";
import { BuiltinApplicationService } from "../testing.ts";
import { foldWorkbench } from "../../../../src/session/fold.ts";
import { flat } from "../../../../src/session/test-nodes.ts";
import * as runtimeModules from "../../../../src/plugins/loader.ts";
import { CreateRoom, ReadRoomMessages, Room, RoomSend, SendRoomMessage, SetRoomTopic } from "./contract.ts";

const roots: string[] = [], apps: BuiltinApplicationService[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type TestAdapter = ReturnType<NonNullable<NonNullable<ConstructorParameters<typeof BuiltinApplicationService>[1]>["adapterFactory"]>>;
const silentAdapter: TestAdapter = {
  format: () => "test/1",
  validate() {},
  prepare() {
    return {
      async *stream() {
        yield { type: "part.start" as const, part: { id: "p0", kind: "text" as const } };
        yield { type: "part.delta" as const, partId: "p0", delta: "Acknowledged." };
        yield { type: "part.end" as const, partId: "p0" };
        yield { type: "finish" as const, reason: "stop", usage: null };
      },
    };
  },
};

async function setup() {
  let modules!: ReturnType<typeof runtimeModules.loadPlugins>;
  const load = runtimeModules.loadPlugins;
  vi.spyOn(runtimeModules, "loadPlugins").mockImplementation((...args) => { modules = load(...args); return modules; });
  const root = mkdtempSync(join(tmpdir(), "asterism-room-")); roots.push(root);
  const app = new BuiltinApplicationService(root, { adapterFactory: () => silentAdapter }); apps.push(app);
  await app.configuration.execute({
    type: "languageModelProvider.save", id: null, value: {
      id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, compatibility: [], apiKey: "",
    },
  });
  await app.configuration.execute({
    type: "languageModel.save", id: null, value: {
      providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] }, generation: { temperature: null, topP: null, maxOutputTokens: null },
    },
  });
  const sessionId = app.sessions.tree.create("Collaboration");

  const createAgent = async (title: string) => {
    await app.sessions.execute({
      type: "resource.create", sessionId, kind: Agent.kind,
      creation: { id: CreateAgent.id }, input: { title, selection: { agent: "worker", model: "test/test", thinking: "off" } }, position: { x: 0, y: 0 },
    });
    const entry = foldWorkbench(app.sessions.tree.timeline(sessionId).map(flat)).objects.filter(value => value.kind === Agent.kind).at(-1)!;
    return { entry, ref: { sessionId, id: entry.id, kind: entry.kind } };
  };

  const createRoom = async (input: { title?: string; topic?: string } = {}) => {
    await app.sessions.execute({
      type: "resource.create", sessionId, kind: Room.kind,
      creation: { id: CreateRoom.id }, input, position: { x: 0, y: 0 },
    });
    const entry = foldWorkbench(app.sessions.tree.timeline(sessionId).map(flat)).objects.filter(value => value.kind === Room.kind).at(-1)!;
    return { entry, ref: { sessionId, id: entry.id, kind: entry.kind } };
  };

  const link = (receiverId: string, resourceId: string) => app.sessions.execute({
    type: "link.set", sessionId, receiverId, resourceId, linked: true,
  });

  const tool = async (
    room: Awaited<ReturnType<typeof createRoom>>,
    caller: { ref: { sessionId: string; id: string; kind: string }; title: string },
    name: string,
    target: Json = null,
    args: Json = {},
  ) => {
    const invocation = modules.tools.match(room.entry).find(value => value.tool.name === name)!.prepare(room.entry, target, args, caller);
    if (!("execute" in invocation)) return invocation;
    return invocation.execute(new AbortController().signal);
  };

  return { app, sessionId, createAgent, createRoom, link, tool, modules: () => modules };
}

describe("Room timeline records and selective mentions", () => {
  it("stores messages and topic changes on the session timeline and reconstructs them across branch switches", async () => {
    const f = await setup();
    const alice = await f.createAgent("Alice");
    const room = await f.createRoom({ title: "Design", topic: "Initial topic" });
    await f.link(room.ref.id, alice.ref.id);
    await f.link(alice.ref.id, room.ref.id);

    const caller = { ref: alice.ref, title: "Alice" };
    expect(await f.tool(room, caller, "list")).toMatchObject({
      kind: "succeeded",
      data: {
        topic: "Initial topic",
        members: [{ resource_id: alice.ref.id, title: "Alice", mention: agentUrl(alice.ref.id) }],
      },
    });

    const first = await f.tool(room, caller, "send", null, { parts: [{ kind: "text", text: "First message" }] });
    if (first.kind !== "succeeded") throw new Error("Expected first message send to succeed.");
    const firstId = RoomSend.schema.parse(first.data).id;
    const branchPoint = f.app.sessions.tree.cursor(f.sessionId)!;

    await f.tool(room, caller, "room_set_topic", null, { topic: "Branch A topic" });
    const second = await f.tool(room, caller, "send", null, { parts: [{ kind: "text", text: "Second on A" }] });
    if (second.kind !== "succeeded") throw new Error("Expected second message send to succeed.");
    const secondId = RoomSend.schema.parse(second.data).id;

    // Incremental read returns only messages after `since`.
    expect(await f.tool(room, caller, "read", { since: firstId })).toMatchObject({
      kind: "succeeded",
      data: {
        messages: [{ id: secondId, parts: [{ kind: "text", text: "Second on A" }] }],
        cursor: secondId,
        truncated: false,
      },
    });

    // Rewind to branchPoint: later message and topic change disappear, and stale cursor is rejected.
    f.app.sessions.tree.select(f.sessionId, branchPoint);
    expect(await f.tool(room, caller, "list")).toMatchObject({ kind: "succeeded", data: { topic: "Initial topic" } });
    expect(await f.tool(room, caller, "read", null)).toMatchObject({
      kind: "succeeded",
      data: { messages: [{ id: firstId }], cursor: firstId, truncated: false },
    });
    expect(await f.tool(room, caller, "read", { since: secondId })).toMatchObject({
      kind: "rejected",
      error: { code: "invalid_cursor" },
    });

    // UI action updates topic and reads from timeline without duplicate storage.
    await f.app.sessions.execute({
      type: "resource.command", sessionId: f.sessionId, objectId: room.ref.id,
      command: { id: SetRoomTopic.id, input: { topic: null } },
    });
    await f.app.sessions.execute({
      type: "resource.command", sessionId: f.sessionId, objectId: room.ref.id,
      command: { id: SendRoomMessage.id, input: { text: "Branch B user note", replyTo: firstId } },
    });
    expect(await f.tool(room, caller, "list")).toMatchObject({ kind: "succeeded", data: { topic: null } });
    const page = await f.app.sessions.calls.invoke(ReadRoomMessages.id, {}, { object: room.ref }, null) as {
      messages: { sender: { kind: string }; replyTo?: string }[];
    };
    expect(page.messages).toHaveLength(2);
    expect(page.messages[1]).toMatchObject({ sender: { kind: "user" }, replyTo: firstId });
  });

  it("notifies only exposed member Agents mentioned outside code blocks, excluding the sender", async () => {
    const f = await setup();
    const alice = await f.createAgent("Alice");
    const bob = await f.createAgent("Bob");
    const carol = await f.createAgent("Carol");
    const outsider = await f.createAgent("Outsider");
    const room = await f.createRoom({ title: "Review" });

    for (const member of [alice, bob, carol]) {
      await f.link(room.ref.id, member.ref.id);
      await f.link(member.ref.id, room.ref.id);
    }

    const caller = { ref: alice.ref, title: "Alice" };
    const result = await f.tool(room, caller, "send", null, {
      parts: [{
        kind: "text",
        text: [
          `Hey [Bob](${agentUrl(bob.ref.id)}) and [Bob again](${agentUrl(bob.ref.id)}),`,
          `self [Alice](${agentUrl(alice.ref.id)}) and [Outsider](${agentUrl(outsider.ref.id)}) should not wake.`,
          `Code mention \`[Carol](${agentUrl(carol.ref.id)})\` should also not wake Carol.`,
        ].join("\n"),
      }],
    });
    expect(result).toMatchObject({
      kind: "succeeded",
      data: { notified: [{ resource_id: bob.ref.id, title: "Bob" }] },
    });

    await vi.waitFor(() => {
      const inputs = f.app.sessions.tree.timeline(f.sessionId)
        .filter(node => node.contract === AgentInputMessage.id);
      expect(inputs).toHaveLength(1);
    });
    const delivered = f.app.sessions.tree.timeline(f.sessionId)
      .filter(node => node.contract === AgentInputMessage.id);
    expect(delivered[0]?.source?.resource?.id).toBe(bob.ref.id);
    const text = (delivered[0]?.data as { parts: { text: string }[] }).parts[0]!.text;
    expect(text).toContain("event: room.mention\n");
    expect(text).toContain(`room: ${room.ref.id}\n`);
    expect(text).toContain("mentioned you in **Review**");
    expect(text).not.toContain("Use read");
  });
});
