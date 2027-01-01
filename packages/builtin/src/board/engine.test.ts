import { describe, expect, it } from "vitest";
import {
  applyBoardClaim, applyBoardDelete, applyBoardPlan, applyBoardUpdate, BoardError,
  computeTargetedNotifications, createInitialBoardState, type ActorResolver,
} from "./engine.ts";
import {
  buildBlocksMap, buildTaskMap, computeCounts, deriveTaskState, droppedTaskId, formatBoardTaskMarkdown, summarizeGroups, taskDragPayload,
  type BoardActor, type BoardTask,
} from "./model.ts";

const carbon: BoardActor = { kind: "agent", resourceId: "agent-carbon", title: "Carbon" };
const neon: BoardActor = { kind: "agent", resourceId: "agent-neon", title: "Neon" };
const reviewer: BoardActor = { kind: "agent", resourceId: "agent-rev", title: "Reviewer" };
const builder: BoardActor = { kind: "reactor", resourceId: "build", title: "Build" };
const checker: BoardActor = { kind: "reactor", resourceId: "check", title: "Check" };
const user: BoardActor = { kind: "user" };

const resolveActor: ActorResolver = selector => {
  if (selector === null) return null;
  if (selector === "user") return user;
  if (selector === "Carbon" || selector === "agent-carbon") return carbon;
  if (selector === "Neon" || selector === "agent-neon") return neon;
  if (selector === "Reviewer" || selector === "agent-rev") return reviewer;
  if (selector === "Build") return builder;
  if (selector === "Check") return checker;
  throw new BoardError("actor_not_found", `Unknown actor: ${selector}`);
};

const exposedAll = [carbon, neon, reviewer, builder, checker];

it("accepts a task drop only on the originating session's Board, even when task IDs repeat", () => {
  const board = { sessionId: "session", id: "first", kind: "board" };
  const payload = taskDragPayload(board, "T-1");
  expect(droppedTaskId(board, payload)).toBe("T-1");
  expect(droppedTaskId({ ...board, id: "second" }, payload)).toBeNull();
  expect(droppedTaskId({ ...board, sessionId: "other" }, payload)).toBeNull();
  expect(droppedTaskId(board, "T-1")).toBeNull();
});

describe("Board DAG engine and targeted notifications", () => {
  it("plans groups and tasks atomically with intra-batch keys and computes ready frontier", () => {
    const initial = createInitialBoardState();
    const planned = applyBoardPlan(initial, {
      goal: "Ship authentication",
      groups: [
        { action: "upsert", key: "be", title: "Backend" },
        { action: "upsert", key: "fe", title: "Frontend" },
      ],
      tasks: [
        { key: "schema", title: "Design auth schema", groupId: "be", owner: "Neon", reviewer: "Reviewer" },
        { key: "ui", title: "Build login form", groupId: "fe", blockedBy: ["schema"], owner: "Neon" },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor);

    expect(planned.createdGroups).toEqual([
      { id: "G-1", key: "be", title: "Backend" },
      { id: "G-2", key: "fe", title: "Frontend" },
    ]);
    expect(planned.createdTasks).toEqual([
      { id: "T-1", key: "schema", title: "Design auth schema", isReady: true },
      { id: "T-2", key: "ui", title: "Build login form", isReady: false },
    ]);

    const counts = computeCounts(planned.state.tasks);
    expect(counts).toMatchObject({ total: 2, todo: 2, ready: 1, waiting: 1, blocked: 1 });

    // The prerequisite is outside the frontend group. A group-local lookup would keep the UI blocked forever.
    const done = applyBoardUpdate(planned.state, "T-1", { status: "done" }, user, "2026-12-09T10:05:00Z", resolveActor);
    expect(summarizeGroups(done.state)).toMatchObject([
      { id: "G-1", counts: { total: 1, done: 1 } },
      { id: "G-2", counts: { total: 1, ready: 1, blocked: 0 } },
    ]);

    // Only actionable assigned task (T-1) notifies Neon; blocked T-2 does NOT wake Neon prematurely.
    const notifications = computeTargetedNotifications({
      before: initial,
      after: planned.state,
      actor: carbon,
      exposedRecipients: exposedAll,
      touchedTextFields: planned.touchedTextFields,
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.recipient.resourceId).toBe("agent-neon");
    expect(notifications[0]!.items.map(item => [item.event, item.taskId])).toEqual([["board.assigned", "T-1"]]);
  });

  it("rejects dependency cycles and self-dependencies atomically", () => {
    const initial = createInitialBoardState();
    expect(() => applyBoardPlan(initial, {
      tasks: [
        { key: "a", title: "A", blockedBy: ["b"] },
        { key: "b", title: "B", blockedBy: ["a"] },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor)).toThrowError(/Dependency cycle/);

    const valid = applyBoardPlan(initial, {
      tasks: [{ key: "a", title: "A" }, { key: "b", title: "B", blockedBy: ["a"] }],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    expect(() => applyBoardUpdate(valid, "T-1", { addBlockedBy: ["T-2"] }, carbon, "2026-12-09T10:01:00Z", resolveActor))
      .toThrowError(/Dependency cycle/);
    expect(() => applyBoardUpdate(valid, "T-1", { addBlockedBy: ["T-1"] }, carbon, "2026-12-09T10:01:00Z", resolveActor))
      .toThrowError(/cannot depend on itself/);
  });

  it("does not auto-unblock downstream tasks when an upstream dependency is cancelled", () => {
    const planned = applyBoardPlan(createInitialBoardState(), {
      tasks: [
        { key: "a", title: "Upstream" },
        { key: "b", title: "Downstream", blockedBy: ["a"], owner: "Neon" },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    const cancelled = applyBoardUpdate(planned, "T-1", { status: "cancelled" }, carbon, "2026-12-09T10:01:00Z", resolveActor);
    const map = buildTaskMap(cancelled.state.tasks);
    const blocks = buildBlocksMap(cancelled.state.tasks);
    expect(deriveTaskState(map.get("T-2")!, map, blocks)).toMatchObject({ isDependencyBlocked: true, isReady: false });
    expect(cancelled.unblockedTaskIds).toEqual([]);
  });

  it("routes review, refinement and unblocking to the responsible Reactors", () => {
    const base = applyBoardPlan(createInitialBoardState(), {
      tasks: [
        { key: "a", title: "Build API", owner: "Build", reviewer: "Check", status: "in_progress" },
        { key: "b", title: "Wire UI", owner: "Build", blockedBy: ["a"] },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    const submitted = applyBoardUpdate(base, "T-1", {
      status: "review",
      outcome: "Implemented endpoint in auth.ts",
    }, builder, "2026-12-09T10:05:00Z", resolveActor);
    const revNotes = computeTargetedNotifications({
      before: base,
      after: submitted.state,
      actor: builder,
      exposedRecipients: exposedAll,
      touchedTextFields: submitted.touchedTextFields,
    });
    expect(revNotes.map(n => [n.recipient.title, n.items.map(i => i.event)])).toEqual([
      ["Check", ["board.review_requested"]],
    ]);

    const refined = applyBoardUpdate(submitted.state, "T-1", {
      status: "in_progress",
      reviewNote: "Add timeout tests",
    }, checker, "2026-12-09T10:10:00Z", resolveActor);
    expect(refined.task.revision).toBe(1);
    const refineNotes = computeTargetedNotifications({
      before: submitted.state,
      after: refined.state,
      actor: checker,
      exposedRecipients: exposedAll,
      touchedTextFields: refined.touchedTextFields,
    });
    expect(refineNotes.map(n => [n.recipient.title, n.items.map(i => [i.event, i.revision, i.detail])])).toEqual([
      ["Build", [["board.refine_requested", 1, "Add timeout tests"]]],
    ]);

    const resubmitted = applyBoardUpdate(refined.state, "T-1", { status: "review" }, builder, "2026-12-09T10:15:00Z", resolveActor).state;
    const approved = applyBoardUpdate(resubmitted, "T-1", { status: "done" }, checker, "2026-12-09T10:20:00Z", resolveActor);
    expect(approved.unblockedTaskIds).toEqual(["T-2"]);
    const unblockNotes = computeTargetedNotifications({
      before: resubmitted,
      after: approved.state,
      actor: checker,
      exposedRecipients: exposedAll,
      touchedTextFields: approved.touchedTextFields,
    });
    expect(unblockNotes.map(n => [n.recipient.title, n.items.map(i => [i.event, i.taskId])])).toEqual([
      ["Build", [["board.unblocked", "T-2"]]],
    ]);
  });

  it("never broadcasts unassigned tasks and supports explicit agent mentions in blocker", () => {
    const initial = createInitialBoardState();
    const planned = applyBoardPlan(initial, {
      tasks: [{ title: "Unassigned task" }],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor);

    // Unassigned ready task must produce ZERO notifications.
    expect(computeTargetedNotifications({
      before: initial,
      after: planned.state,
      actor: carbon,
      exposedRecipients: exposedAll,
      touchedTextFields: planned.touchedTextFields,
    })).toEqual([]);

    // Claiming succeeds atomically and rejects a second claimant.
    const claimed = applyBoardClaim(planned.state, "T-1", neon, "2026-12-09T10:01:00Z");
    expect(claimed.changed).toBe(true);
    expect(claimed.task.status).toBe("in_progress");
    expect(applyBoardClaim(claimed.state, "T-1", neon, "2026-12-09T10:02:00Z").changed).toBe(false);
    expect(() => applyBoardClaim(claimed.state, "T-1", reviewer, "2026-12-09T10:02:00Z")).toThrowError(/already assigned/);

    // Explicit mention in blocker notifies only Carbon (code-block mention is ignored).
    const blocked = applyBoardUpdate(claimed.state, "T-1", {
      blocker: "Need [Carbon](agent:Carbon) decision; ignore `[Reviewer](agent:Reviewer)`",
    }, neon, "2026-12-09T10:03:00Z", resolveActor);
    const mentionNotes = computeTargetedNotifications({
      before: claimed.state,
      after: blocked.state,
      actor: neon,
      exposedRecipients: [...exposedAll, { kind: "reactor", resourceId: "carbon-reactor", title: "Carbon" }],
      touchedTextFields: blocked.touchedTextFields,
    });
    expect(mentionNotes.map(n => [n.recipient.title, n.items.map(i => i.event)])).toEqual([
      ["Carbon", ["board.mentioned"]],
    ]);
  });

  it("cleans up downstream blockedBy edges when deleting a task", () => {
    const base = applyBoardPlan(createInitialBoardState(), {
      tasks: [
        { key: "a", title: "A" },
        { key: "b", title: "B", blockedBy: ["a"], owner: "Neon" },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    const deleted = applyBoardDelete(base, { kind: "task", id: "T-1" });
    expect(deleted.affectedTaskIds).toEqual(["T-2"]);
    expect(deleted.state.tasks).toHaveLength(1);
    expect(deleted.state.tasks[0]!.blockedBy).toEqual([]);
  });

  it("clears blocker and terminal isBlocked on done/cancelled, skips no-op group upserts, and notifies owner on reopen", () => {
    const initial = applyBoardPlan(createInitialBoardState(), {
      groups: [{ action: "upsert", key: "g", title: "Core", description: "Main track" }],
      tasks: [
        { key: "a", title: "Upstream" },
        { key: "b", title: "Worker task", groupId: "g", owner: "Neon", blockedBy: ["a"], blocker: "Waiting on spec" },
      ],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    // No-op group upsert emits zero ops.
    const noopGroup = applyBoardPlan(initial, {
      groups: [{ action: "upsert", id: "G-1", title: "Core", description: "Main track" }],
    }, carbon, "2026-12-09T10:01:00Z", resolveActor);
    expect(noopGroup.ops).toEqual([]);
    expect(noopGroup.updatedGroups).toEqual([]);

    // Moving to done clears explicit blocker (even if blocker is passed) and terminal state is never marked blocked.
    const finished = applyBoardUpdate(initial, "T-2", {
      status: "done",
      blocker: "Stale blocker",
    }, neon, "2026-12-09T10:02:00Z", resolveActor);
    expect(finished.task.blocker).toBeNull();
    const doneMap = buildTaskMap(finished.state.tasks);
    const doneBlocks = buildBlocksMap(finished.state.tasks);
    expect(deriveTaskState(finished.task, doneMap, doneBlocks)).toMatchObject({
      isDependencyBlocked: false,
      isBlocked: false,
      isReady: false,
    });

    // Reopening a done task to in_progress notifies the existing explicit owner.
    const reopened = applyBoardUpdate(finished.state, "T-2", {
      status: "in_progress",
    }, carbon, "2026-12-09T10:03:00Z", resolveActor);
    const notes = computeTargetedNotifications({
      before: finished.state,
      after: reopened.state,
      actor: carbon,
      exposedRecipients: exposedAll,
    });
    expect(notes.map(n => [n.recipient.title, n.items.map(i => i.event)])).toEqual([
      ["Neon", ["board.assigned"]],
    ]);
  });

  it("emits sparse atomic update_task ops without repeating unchanged fields", () => {
    const longDescription = "Detailed architecture spec ".repeat(200);
    const initial = applyBoardPlan(createInitialBoardState("Goal"), {
      tasks: [{ key: "a", title: "Spec task", description: longDescription, acceptance: "Pass unit tests" }],
    }, carbon, "2026-12-09T10:00:00Z", resolveActor).state;

    const claimed = applyBoardClaim(initial, "T-1", neon, "2026-12-09T10:01:00Z");
    expect(claimed.ops).toEqual([{
      kind: "update_task",
      id: "T-1",
      patch: { status: "in_progress", owner: neon },
      updatedBy: neon,
      updatedAt: "2026-12-09T10:01:00Z",
    }]);

    const submitted = applyBoardUpdate(claimed.state, "T-1", {
      status: "review",
      outcome: "Done",
    }, neon, "2026-12-09T10:02:00Z", resolveActor);
    expect(submitted.ops).toEqual([{
      kind: "update_task",
      id: "T-1",
      patch: { status: "review", outcome: "Done" },
      updatedBy: neon,
      updatedAt: "2026-12-09T10:02:00Z",
    }]);
    expect(submitted.task.description).toBe(longDescription);
    expect(submitted.task.acceptance).toBe("Pass unit tests");
    expect(submitted.task.owner).toEqual(neon);
  });

  it("formats Board task Markdown cleanly with non-empty sections only", () => {
    const sample: BoardTask = {
      id: "T-3",
      title: "Harden SDK",
      groupId: "G-1",
      status: "review",
      owner: neon,
      reviewer,
      blockedBy: ["T-1"],
      blocker: null,
      description: "Clean up sessions API.",
      acceptance: "All tests green.",
      outcome: "Refactored.",
      reviewNote: null,
      revision: 1,
      createdBy: carbon,
      createdAt: "2026-12-09T10:00:00Z",
      updatedBy: neon,
      updatedAt: "2026-12-09T10:05:00Z",
    };
    expect(formatBoardTaskMarkdown(sample, { groupTitle: "Core", blocks: ["T-4"] })).toBe([
      "# T-3: Harden SDK",
      "",
      "- Status: review",
      "- Group: Core",
      "- Owner: Neon",
      "- Reviewer: Reviewer",
      "- Revision: R1",
      "- Blocked by: T-1",
      "- Blocks: T-4",
      "",
      "## Description",
      "",
      "Clean up sessions API.",
      "",
      "## Acceptance",
      "",
      "All tests green.",
      "",
      "## Outcome",
      "",
      "Refactored.",
    ].join("\n"));
  });
});
