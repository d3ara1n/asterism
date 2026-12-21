import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { thinkingLevels, type Json } from "@asterism-app/sdk/contracts";
import { Agent, AgentInputMessage, CreateAgent } from "@asterism-app/builtin-api/contracts";
import { BuiltinApplicationService } from "../testing.ts";
import { foldWorkbench } from "@asterism-app/runtime/session/fold.ts";
import { flat } from "@asterism-app/runtime/session/test-nodes.ts";
import * as runtimeModules from "@asterism-app/runtime/plugins/loader.ts";
import { Board, CreateBoard, ReadBoardState } from "./contract.ts";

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
  const root = mkdtempSync(join(tmpdir(), "asterism-board-")); roots.push(root);
  const app = new BuiltinApplicationService(root, { adapterFactory: () => silentAdapter }); apps.push(app);
  await app.configuration.execute({
    type: "languageModelProvider.save", id: null, value: {
      id: "test", name: "Test", protocol: "openai-responses", baseUrl: "https://example.invalid", auth: "none", enabled: true, transport: "http", compaction: "summary", compatibility: [], apiKey: "",
    },
  });
  await app.configuration.execute({
    type: "languageModel.save", id: null, value: {
      providerId: "test", name: "Test", modelId: "test", enabled: true, contextWindow: null, cost: null, compatibility: [],
      capabilities: { tools: true, reasoning: false, thinkingLevels: [...thinkingLevels] }, generation: { temperature: null, topP: null, maxOutputTokens: null },
    },
  });
  const sessionId = app.sessions.tree.create("Board Session");

  const createAgent = async (title: string) => {
    await app.sessions.execute({
      type: "resource.create", sessionId, kind: Agent.kind,
      creation: { id: CreateAgent.id }, input: { title, selection: { agent: "worker", model: "test/test", thinking: "off" } }, position: { x: 0, y: 0 },
    });
    const entry = foldWorkbench(app.sessions.tree.timeline(sessionId).map(flat)).objects.filter(value => value.kind === Agent.kind).at(-1)!;
    return { entry, ref: { sessionId, id: entry.id, kind: entry.kind } };
  };

  const createBoard = async (input: { title?: string; goal?: string } = {}) => {
    await app.sessions.execute({
      type: "resource.create", sessionId, kind: Board.kind,
      creation: { id: CreateBoard.id }, input, position: { x: 0, y: 0 },
    });
    const entry = foldWorkbench(app.sessions.tree.timeline(sessionId).map(flat)).objects.filter(value => value.kind === Board.kind).at(-1)!;
    return { entry, ref: { sessionId, id: entry.id, kind: entry.kind } };
  };

  const link = (receiverId: string, resourceId: string, linked = true) => app.sessions.execute({
    type: "link.set", sessionId, receiverId, resourceId, linked,
  });

  const tool = async (
    board: Awaited<ReturnType<typeof createBoard>>,
    caller: { ref: { sessionId: string; id: string; kind: string }; title: string },
    name: string,
    target: Json = null,
    args: Json = {},
  ) => {
    const invocation = modules.tools.match(board.entry).find(value => value.tool.name === name)!.prepare(board.entry, target, args, caller);
    if (!("execute" in invocation)) return invocation;
    return invocation.execute(new AbortController().signal);
  };

  const inputMessagesFor = (agentId: string) => app.sessions.tree.timeline(sessionId)
    .filter(node => node.source?.resource?.id === agentId && node.contract === AgentInputMessage.id)
    .map(node => AgentInputMessage.schema.parse(node.data));

  const readState = async (board: Awaited<ReturnType<typeof createBoard>>) =>
    ReadBoardState.output.parse(await app.sessions.calls.invoke(ReadBoardState.id, {}, { object: board.ref }, null));

  return { app, sessionId, createAgent, createBoard, link, tool, inputMessagesFor, readState };
}

async function waitFor<T>(check: () => T | undefined, timeoutMs = 2000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = check();
    if (value !== undefined) return value;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for condition");
}

describe("Board runtime timeline, branching, and strictly targeted notifications", () => {
  it("reconstructs Board state across session timeline branch switches", async () => {
    const f = await setup();
    const carbon = await f.createAgent("Carbon");
    const board = await f.createBoard({ title: "Release", goal: "Initial goal" });
    await f.link(carbon.ref.id, board.ref.id);

    const caller = { ref: carbon.ref, title: "Carbon" };
    const planned = await f.tool(board, caller, "board_plan", null, {
      groups: [{ action: "upsert", key: "core", title: "Core" }],
      tasks: [{ key: "t1", title: "Implement parser", groupId: "core" }],
    });
    expect(planned.kind).toBe("succeeded");

    const branchPoint = f.app.sessions.tree.cursor(f.sessionId)!;

    // Advance branch A: mark T-1 done and add T-2.
    await f.tool(board, caller, "board_update", { id: "T-1" }, { status: "done" });
    await f.tool(board, caller, "board_plan", null, { tasks: [{ title: "Branch A follow-up" }] });
    const branchA = await f.readState(board);
    expect(branchA.state.tasks.map(t => [t.id, t.status])).toEqual([["T-1", "done"], ["T-2", "todo"]]);

    // Rewind to branchPoint and verify T-1 returns to todo and T-2 disappears.
    f.app.sessions.tree.select(f.sessionId, branchPoint);
    const rewound = await f.readState(board);
    expect(rewound.state.tasks.map(t => [t.id, t.status])).toEqual([["T-1", "todo"]]);
  });

  it("delivers strictly targeted notifications only to exposed recipients and stays silent for muted or unassigned tasks", async () => {
    const f = await setup();
    const carbon = await f.createAgent("Carbon");
    const neon = await f.createAgent("Neon");
    const mutedWorker = await f.createAgent("Muted");
    const reviewer = await f.createAgent("Reviewer");
    const board = await f.createBoard({ title: "Sprint" });

    // Expose only Neon and Reviewer to Board notifications (Agent -> Board). Muted has only Board -> Agent.
    await f.link(board.ref.id, neon.ref.id);
    await f.link(board.ref.id, reviewer.ref.id);
    await f.link(carbon.ref.id, board.ref.id);
    await f.link(neon.ref.id, board.ref.id);
    await f.link(mutedWorker.ref.id, board.ref.id);
    await f.link(reviewer.ref.id, board.ref.id);

    const carbonCaller = { ref: carbon.ref, title: "Carbon" };
    const neonCaller = { ref: neon.ref, title: "Neon" };
    const reviewerCaller = { ref: reviewer.ref, title: "Reviewer" };

    // Plan 3 tasks: T-1 assigned to Neon (ready), T-2 assigned to Muted (ready but unexposed), T-3 unassigned (ready).
    const planned = await f.tool(board, carbonCaller, "board_plan", null, {
      tasks: [
        { key: "a", title: "API endpoint", owner: "Neon", reviewer: "Reviewer" },
        { key: "b", title: "Muted task", owner: "Muted" },
        { key: "c", title: "Unassigned pool task" },
      ],
    });
    expect(planned.kind).toBe("succeeded");
    if (planned.kind === "succeeded") {
      expect(planned.data).toMatchObject({
        notified: [{ title: "Neon", events: ["board.assigned"] }],
      });
    }

    await waitFor(() => f.inputMessagesFor(neon.ref.id).length >= 1 ? true : undefined);
    expect(f.inputMessagesFor(mutedWorker.ref.id)).toHaveLength(0);
    expect(f.inputMessagesFor(reviewer.ref.id)).toHaveLength(0);

    // Neon moves T-1 to review -> only Reviewer wakes up.
    await f.tool(board, neonCaller, "board_update", { id: "T-1" }, {
      status: "review",
      outcome: "Ready for check",
    });
    await waitFor(() => f.inputMessagesFor(reviewer.ref.id).length >= 1 ? true : undefined);

    // Reviewer sends T-1 back for refine -> Neon gets second message with refine note.
    await f.tool(board, reviewerCaller, "board_update", { id: "T-1" }, {
      status: "in_progress",
      reviewNote: "Handle empty payload",
    });
    await waitFor(() => f.inputMessagesFor(neon.ref.id).length >= 2 ? true : undefined);
    expect(f.inputMessagesFor(mutedWorker.ref.id)).toHaveLength(0);
  });

  it("folds across snapshot rollover (>= 24 ops), resolves live renamed agent titles, and fails closed on unreadable records", async () => {
    const f = await setup();
    const carbon = await f.createAgent("Carbon");
    const neon = await f.createAgent("Neon");
    const board = await f.createBoard({ title: "Long Sprint", goal: "Initial goal" });
    await f.link(carbon.ref.id, board.ref.id);
    await f.link(board.ref.id, neon.ref.id);

    const caller = { ref: carbon.ref, title: "Carbon" };
    await f.tool(board, caller, "board_plan", null, {
      tasks: [{ title: "Tracked task", owner: "Neon" }],
    });
    const checkpoint = f.app.sessions.tree.cursor(f.sessionId)!;

    // Push past BOARD_SNAPSHOT_INTERVAL (24) so a snapshot record is emitted on the timeline.
    for (let i = 1; i <= 26; i++) {
      await f.tool(board, caller, "board_update", { id: "T-1" }, { outcome: `Iteration ${i}` });
    }
    const afterRollover = await f.readState(board);
    expect(afterRollover.state.tasks[0]!.outcome).toBe("Iteration 26");

    // Rename Neon -> Argon and verify live title hydration on Board reads.
    await f.app.sessions.execute({ type: "object.rename", sessionId: f.sessionId, objectId: neon.ref.id, title: "Argon" });
    const afterRename = await f.readState(board);
    expect(afterRename.state.tasks[0]!.owner).toEqual({
      kind: "agent",
      resourceId: neon.ref.id,
      title: "Argon",
    });

    // Rewinding before the snapshot rollover restores Iteration 0 state accurately.
    f.app.sessions.tree.select(f.sessionId, checkpoint);
    const rewound = await f.readState(board);
    expect(rewound.state.tasks[0]!.outcome).toBeNull();

    // Appending an undecodable BoardChanged record fails closed (unavailable) rather than silently skipping.
    f.app.sessions.tree.appendToTimeline(f.sessionId, {
      contract: "asterism.builtin/board.changed",
      source: { plugin: "asterism.builtin", resource: board.ref },
      data: { kind: "corrupt" },
      model: null,
      recipient: null,
    });
    await expect(f.readState(board)).rejects.toMatchObject({ code: "unavailable" });
  });
});
