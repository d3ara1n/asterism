import { parseAgentUrl, referenceLinks } from "@asterism-app/sdk/contracts";
import { stripMarkdownCode } from "../room/mentions.ts";
import {
  actorEquals, buildBlocksMap, buildTaskMap, deriveTaskState, emptyBoardState, normalizeOptionalText, normalizeTaskId,
  type BoardActor, type BoardGroup, type BoardOp, type BoardState, type BoardStatus, type BoardTask, type BoardTaskPatch,
} from "./model.ts";
import type { BoardDeleteTarget, BoardPlanArgs, BoardUpdateArgs } from "./contract.ts";

export class BoardError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "BoardError";
    this.code = code;
  }
}

export type ActorResolver = (selector: string | null) => BoardActor | null;

export type BoardNotificationEventKind =
  | "board.assigned"
  | "board.unblocked"
  | "board.review_requested"
  | "board.refine_requested"
  | "board.mentioned";

export interface BoardNotificationItem {
  readonly event: BoardNotificationEventKind;
  readonly taskId: string;
  readonly taskTitle: string;
  readonly status: BoardStatus;
  readonly revision: number;
  readonly detail: string | null;
}

export interface BoardRecipientNotification {
  readonly recipient: { readonly resourceId: string; readonly title: string };
  readonly items: readonly BoardNotificationItem[];
}

export function cloneBoardState(state: BoardState): BoardState {
  return {
    goal: state.goal,
    nextGroupSeq: state.nextGroupSeq,
    nextTaskSeq: state.nextTaskSeq,
    groups: state.groups.map(group => ({ ...group })),
    tasks: state.tasks.map(task => ({
      ...task,
      owner: task.owner ? { ...task.owner } : null,
      reviewer: task.reviewer ? { ...task.reviewer } : null,
      blockedBy: [...task.blockedBy],
      createdBy: { ...task.createdBy },
      updatedBy: { ...task.updatedBy },
    })),
  };
}

export function applyBoardOp(state: BoardState, op: BoardOp): BoardState {
  switch (op.kind) {
    case "set_goal":
      return { ...state, goal: op.goal };
    case "upsert_group": {
      const existing = state.groups.findIndex(group => group.id === op.group.id);
      const groups = [...state.groups];
      if (existing >= 0) {
        groups[existing] = { ...op.group };
      } else {
        groups.push({ ...op.group });
      }
      return { ...state, groups };
    }
    case "remove_group": {
      const groups = state.groups.filter(group => group.id !== op.id);
      const tasks = state.tasks.map(task =>
        task.groupId === op.id ? { ...task, groupId: op.moveTasksTo } : task,
      );
      return { ...state, groups, tasks };
    }
    case "create_task":
      return { ...state, tasks: [...state.tasks, { ...op.task, blockedBy: [...op.task.blockedBy] }] };
    case "update_task": {
      const tasks = state.tasks.map(task => {
        if (task.id !== op.id) return task;
        const { patch } = op;
        return {
          ...task,
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.groupId !== undefined ? { groupId: patch.groupId } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.owner !== undefined ? { owner: patch.owner ? { ...patch.owner } : null } : {}),
          ...(patch.reviewer !== undefined ? { reviewer: patch.reviewer ? { ...patch.reviewer } : null } : {}),
          ...(patch.blockedBy !== undefined ? { blockedBy: [...patch.blockedBy] } : {}),
          ...(patch.blocker !== undefined ? { blocker: patch.blocker } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.acceptance !== undefined ? { acceptance: patch.acceptance } : {}),
          ...(patch.outcome !== undefined ? { outcome: patch.outcome } : {}),
          ...(patch.reviewNote !== undefined ? { reviewNote: patch.reviewNote } : {}),
          ...(patch.revision !== undefined ? { revision: patch.revision } : {}),
          updatedBy: { ...op.updatedBy },
          updatedAt: op.updatedAt,
        };
      });
      return { ...state, tasks };
    }
    case "delete_task": {
      const tasks = state.tasks
        .filter(task => task.id !== op.id)
        .map(task => task.blockedBy.includes(op.id)
          ? { ...task, blockedBy: task.blockedBy.filter(dep => dep !== op.id) }
          : task);
      return { ...state, tasks };
    }
  }
}

export function validateDag(tasks: readonly BoardTask[]): void {
  const byId = buildTaskMap(tasks);
  for (const task of tasks) {
    for (const depId of task.blockedBy) {
      if (depId === task.id) {
        throw new BoardError("dependency_cycle", `Task "${task.id}" cannot depend on itself.`);
      }
      if (!byId.has(depId)) {
        throw new BoardError("dependency_not_found", `Dependency "${depId}" referenced by "${task.id}" does not exist on this Board.`);
      }
    }
  }

  // 0 = unvisited, 1 = visiting, 2 = visited
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string, trail: string[]): void => {
    color.set(id, 1);
    const task = byId.get(id)!;
    for (const depId of task.blockedBy) {
      const state = color.get(depId) ?? 0;
      if (state === 1) {
        const cycleStart = trail.indexOf(depId);
        const cycle = [...trail.slice(cycleStart >= 0 ? cycleStart : 0), depId].join(" -> ");
        throw new BoardError("dependency_cycle", `Dependency cycle detected: ${cycle}.`);
      }
      if (state === 0) visit(depId, [...trail, depId]);
    }
    color.set(id, 2);
  };

  for (const task of tasks) {
    if ((color.get(task.id) ?? 0) === 0) visit(task.id, [task.id]);
  }
}

function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = normalizeTaskId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export interface PlanOutcome {
  readonly state: BoardState;
  readonly ops: readonly BoardOp[];
  readonly summary: string;
  readonly createdGroups: readonly { id: string; key: string | null; title: string }[];
  readonly updatedGroups: readonly string[];
  readonly removedGroups: readonly string[];
  readonly createdTasks: readonly { id: string; key: string | null; title: string; isReady: boolean }[];
  readonly touchedTextFields: ReadonlyMap<string, readonly string[]>;
}

export function applyBoardPlan(
  current: BoardState,
  plan: BoardPlanArgs,
  actor: BoardActor,
  now: string,
  resolveActor: ActorResolver,
): PlanOutcome {
  let state = cloneBoardState(current);
  const ops: BoardOp[] = [];
  const createdGroups: { id: string; key: string | null; title: string }[] = [];
  const updatedGroups: string[] = [];
  const removedGroups: string[] = [];
  const groupKeyMap = new Map<string, string>();
  const taskKeyMap = new Map<string, string>();
  const touchedTextFields = new Map<string, string[]>();

  if (plan.goal !== undefined) {
    const goal = normalizeOptionalText(plan.goal);
    if (goal !== state.goal) {
      const op: BoardOp = { kind: "set_goal", goal };
      state = applyBoardOp(state, op);
      ops.push(op);
    }
  }

  for (const groupOp of plan.groups ?? []) {
    if (groupOp.action === "remove") {
      if (!groupOp.id) throw new BoardError("invalid_group", "Group removal requires an existing group id.");
      if (!state.groups.some(group => group.id === groupOp.id)) {
        throw new BoardError("group_not_found", `Group "${groupOp.id}" was not found on this Board.`);
      }
      const moveTasksTo = groupOp.moveTasksTo ? (groupKeyMap.get(groupOp.moveTasksTo) ?? groupOp.moveTasksTo) : null;
      if (moveTasksTo !== null) {
        if (moveTasksTo === groupOp.id) {
          throw new BoardError("invalid_group", "moveTasksTo cannot be the group being removed.");
        }
        if (!state.groups.some(group => group.id === moveTasksTo)) {
          throw new BoardError("group_not_found", `Destination group "${moveTasksTo}" was not found on this Board.`);
        }
      }
      const op: BoardOp = { kind: "remove_group", id: groupOp.id, moveTasksTo };
      state = applyBoardOp(state, op);
      ops.push(op);
      removedGroups.push(groupOp.id);
      continue;
    }

    if (groupOp.key && groupKeyMap.has(groupOp.key)) {
      throw new BoardError("duplicate_key", `Duplicate group key "${groupOp.key}" in board_plan.`);
    }

    if (groupOp.id) {
      const existing = state.groups.find(group => group.id === groupOp.id);
      if (!existing) throw new BoardError("group_not_found", `Group "${groupOp.id}" was not found on this Board.`);
      const updated: BoardGroup = {
        id: existing.id,
        title: groupOp.title ?? existing.title,
        description: groupOp.description !== undefined ? normalizeOptionalText(groupOp.description) : existing.description,
      };
      if (updated.title !== existing.title || updated.description !== existing.description) {
        const op: BoardOp = { kind: "upsert_group", group: updated };
        state = applyBoardOp(state, op);
        ops.push(op);
        updatedGroups.push(updated.id);
      }
      if (groupOp.key) groupKeyMap.set(groupOp.key, updated.id);
    } else {
      if (!groupOp.title) throw new BoardError("invalid_group", "Creating a new group requires a title.");
      const id = `G-${state.nextGroupSeq}`;
      state = { ...state, nextGroupSeq: state.nextGroupSeq + 1 };
      const created: BoardGroup = {
        id,
        title: groupOp.title,
        description: normalizeOptionalText(groupOp.description),
      };
      const op: BoardOp = { kind: "upsert_group", group: created };
      state = applyBoardOp(state, op);
      ops.push(op);
      createdGroups.push({ id, key: groupOp.key ?? null, title: created.title });
      if (groupOp.key) groupKeyMap.set(groupOp.key, id);
    }
  }

  // First pass: allocate IDs and register intra-batch task keys so forward/backward blockedBy keys resolve cleanly.
  const plannedTasks = plan.tasks ?? [];
  const allocatedIds: string[] = [];
  for (const item of plannedTasks) {
    if (item.key && taskKeyMap.has(item.key)) {
      throw new BoardError("duplicate_key", `Duplicate task key "${item.key}" in board_plan.`);
    }
    const id = `T-${state.nextTaskSeq}`;
    state = { ...state, nextTaskSeq: state.nextTaskSeq + 1 };
    allocatedIds.push(id);
    if (item.key) taskKeyMap.set(item.key, id);
  }

  const groupIds = new Set(state.groups.map(group => group.id));
  for (let index = 0; index < plannedTasks.length; index++) {
    const item = plannedTasks[index]!;
    const id = allocatedIds[index]!;
    let groupId: string | null = null;
    if (item.groupId !== undefined && item.groupId !== null) {
      const resolvedGroup = groupKeyMap.get(item.groupId) ?? item.groupId;
      if (!groupIds.has(resolvedGroup)) {
        throw new BoardError("group_not_found", `Group "${item.groupId}" referenced by task "${item.title}" does not exist.`);
      }
      groupId = resolvedGroup;
    }

    const owner = item.owner !== undefined ? resolveActor(item.owner) : null;
    const reviewer = item.reviewer !== undefined ? resolveActor(item.reviewer) : null;
    const status = item.status ?? "todo";
    const blocker = status === "done" ? null : normalizeOptionalText(item.blocker);
    const outcome = normalizeOptionalText(item.outcome);
    const acceptance = normalizeOptionalText(item.acceptance);
    const blockedBy = dedupeIds((item.blockedBy ?? []).map(raw => taskKeyMap.get(raw) ?? raw));

    const task: BoardTask = {
      id,
      title: item.title,
      groupId,
      status,
      owner,
      reviewer,
      blockedBy,
      blocker,
      description: item.description ?? "",
      acceptance,
      outcome,
      reviewNote: null,
      revision: 0,
      createdBy: actor,
      createdAt: now,
      updatedBy: actor,
      updatedAt: now,
    };
    const op: BoardOp = { kind: "create_task", task };
    state = applyBoardOp(state, op);
    ops.push(op);

    const texts: string[] = [];
    if (blocker) texts.push(blocker);
    if (outcome) texts.push(outcome);
    if (texts.length) touchedTextFields.set(id, texts);
  }

  validateDag(state.tasks);

  const taskMap = buildTaskMap(state.tasks);
  const blocks = buildBlocksMap(state.tasks);
  const createdTasks = plannedTasks.map((item, index) => {
    const id = allocatedIds[index]!;
    const task = taskMap.get(id)!;
    return {
      id,
      key: item.key ?? null,
      title: task.title,
      isReady: deriveTaskState(task, taskMap, blocks).isReady,
    };
  });

  const summaryParts: string[] = [];
  if (plan.goal !== undefined) summaryParts.push(state.goal ? "Updated goal" : "Cleared goal");
  if (createdGroups.length) summaryParts.push(`added ${createdGroups.length} group${createdGroups.length === 1 ? "" : "s"}`);
  if (updatedGroups.length) summaryParts.push(`updated ${updatedGroups.length} group${updatedGroups.length === 1 ? "" : "s"}`);
  if (removedGroups.length) summaryParts.push(`removed ${removedGroups.length} group${removedGroups.length === 1 ? "" : "s"}`);
  if (createdTasks.length) summaryParts.push(`planned ${createdTasks.length} task${createdTasks.length === 1 ? "" : "s"}`);
  const summary = summaryParts.length ? summaryParts.join(", ") : "Updated board plan";

  return { state, ops, summary, createdGroups, updatedGroups, removedGroups, createdTasks, touchedTextFields };
}

export interface UpdateOutcome {
  readonly changed: boolean;
  readonly state: BoardState;
  readonly task: BoardTask;
  readonly ops: readonly BoardOp[];
  readonly summary: string;
  readonly unblockedTaskIds: readonly string[];
  readonly touchedTextFields: ReadonlyMap<string, readonly string[]>;
}

export function applyBoardUpdate(
  current: BoardState,
  rawId: string,
  patch: BoardUpdateArgs,
  actor: BoardActor,
  now: string,
  resolveActor: ActorResolver,
): UpdateOutcome {
  const id = normalizeTaskId(rawId);
  const beforeMap = buildTaskMap(current.tasks);
  const beforeBlocks = buildBlocksMap(current.tasks);
  const existing = beforeMap.get(id);
  if (!existing) {
    throw new BoardError("task_not_found", `Task "${id}" was not found on this Board.`);
  }

  let groupId = existing.groupId;
  if (patch.groupId !== undefined) {
    if (patch.groupId !== null && !current.groups.some(group => group.id === patch.groupId)) {
      throw new BoardError("group_not_found", `Group "${patch.groupId}" was not found on this Board.`);
    }
    groupId = patch.groupId;
  }

  const nextStatus = patch.status ?? existing.status;
  const owner = patch.owner !== undefined ? resolveActor(patch.owner) : existing.owner;
  const reviewer = patch.reviewer !== undefined ? resolveActor(patch.reviewer) : existing.reviewer;

  let blockedBy = [...existing.blockedBy];
  if (patch.blockedBy !== undefined) {
    blockedBy = dedupeIds(patch.blockedBy);
  } else {
    if (patch.addBlockedBy?.length) blockedBy = dedupeIds([...blockedBy, ...patch.addBlockedBy]);
    if (patch.removeBlockedBy?.length) {
      const removing = new Set(dedupeIds(patch.removeBlockedBy));
      blockedBy = blockedBy.filter(dep => !removing.has(dep));
    }
  }

  let blocker = patch.blocker !== undefined ? normalizeOptionalText(patch.blocker) : existing.blocker;
  if (nextStatus === "done") {
    blocker = null;
  }

  const description = patch.description !== undefined ? patch.description : existing.description;
  const acceptance = patch.acceptance !== undefined ? normalizeOptionalText(patch.acceptance) : existing.acceptance;
  const outcome = patch.outcome !== undefined ? normalizeOptionalText(patch.outcome) : existing.outcome;
  const reviewNote = patch.reviewNote !== undefined ? normalizeOptionalText(patch.reviewNote) : existing.reviewNote;
  const title = patch.title ?? existing.title;

  const isRefineTransition = existing.status === "review" && (nextStatus === "in_progress" || nextStatus === "todo");
  const revision = isRefineTransition ? existing.revision + 1 : existing.revision;

  const blockedByChanged = blockedBy.length !== existing.blockedBy.length
    || blockedBy.some((dep, i) => dep !== existing.blockedBy[i]);
  const taskPatch: BoardTaskPatch = {
    ...(title !== existing.title ? { title } : {}),
    ...(groupId !== existing.groupId ? { groupId } : {}),
    ...(nextStatus !== existing.status ? { status: nextStatus } : {}),
    ...(!actorEquals(owner, existing.owner) ? { owner } : {}),
    ...(!actorEquals(reviewer, existing.reviewer) ? { reviewer } : {}),
    ...(blockedByChanged ? { blockedBy } : {}),
    ...(blocker !== existing.blocker ? { blocker } : {}),
    ...(description !== existing.description ? { description } : {}),
    ...(acceptance !== existing.acceptance ? { acceptance } : {}),
    ...(outcome !== existing.outcome ? { outcome } : {}),
    ...(reviewNote !== existing.reviewNote ? { reviewNote } : {}),
    ...(revision !== existing.revision ? { revision } : {}),
  };

  if (Object.keys(taskPatch).length === 0) {
    return {
      changed: false,
      state: current,
      task: existing,
      ops: [],
      summary: `Unchanged ${id}`,
      unblockedTaskIds: [],
      touchedTextFields: new Map(),
    };
  }

  const op: BoardOp = { kind: "update_task", id, patch: taskPatch, updatedBy: actor, updatedAt: now };
  const nextState = applyBoardOp(cloneBoardState(current), op);
  validateDag(nextState.tasks);

  const afterMap = buildTaskMap(nextState.tasks);
  const updated = afterMap.get(id)!;
  const afterBlocks = buildBlocksMap(nextState.tasks);
  const unblockedTaskIds: string[] = [];
  for (const task of nextState.tasks) {
    if (task.id === id) continue;
    const prev = beforeMap.get(task.id);
    if (!prev) continue;
    const wasReady = deriveTaskState(prev, beforeMap, beforeBlocks).isReady;
    const nowReady = deriveTaskState(task, afterMap, afterBlocks).isReady;
    if (!wasReady && nowReady && prev.status === "todo" && task.status === "todo") {
      unblockedTaskIds.push(task.id);
    }
  }

  const touched: string[] = [];
  if (patch.blocker !== undefined && blocker && blocker !== existing.blocker) touched.push(blocker);
  if (patch.outcome !== undefined && outcome && outcome !== existing.outcome) touched.push(outcome);
  if (patch.reviewNote !== undefined && reviewNote && reviewNote !== existing.reviewNote) touched.push(reviewNote);
  const touchedTextFields = new Map<string, string[]>();
  if (touched.length) touchedTextFields.set(id, touched);

  const summary = isRefineTransition
    ? `Requested refine on ${id} (R${revision})`
    : nextStatus !== existing.status
      ? `Moved ${id} to ${nextStatus}`
      : `Updated ${id}`;

  return { changed: true, state: nextState, task: updated, ops: [op], summary, unblockedTaskIds, touchedTextFields };
}

export interface ClaimOutcome {
  readonly changed: boolean;
  readonly state: BoardState;
  readonly task: BoardTask;
  readonly ops: readonly BoardOp[];
  readonly summary: string;
}

export function applyBoardClaim(
  current: BoardState,
  rawId: string,
  actor: BoardActor,
  now: string,
): ClaimOutcome {
  const id = normalizeTaskId(rawId);
  const taskMap = buildTaskMap(current.tasks);
  const blocks = buildBlocksMap(current.tasks);
  const existing = taskMap.get(id);
  if (!existing) {
    throw new BoardError("task_not_found", `Task "${id}" was not found on this Board.`);
  }
  if (existing.status === "in_progress" && actorEquals(existing.owner, actor)) {
    return { changed: false, state: current, task: existing, ops: [], summary: `Already claimed ${id}` };
  }
  if (existing.owner !== null && !actorEquals(existing.owner, actor)) {
    const holder = existing.owner.kind === "user" ? "User" : existing.owner.title;
    throw new BoardError("already_claimed", `Task "${id}" is already assigned to ${holder}.`);
  }
  if (existing.status !== "todo") {
    throw new BoardError("invalid_status", `Task "${id}" has status "${existing.status}" and cannot be claimed.`);
  }
  const derived = deriveTaskState(existing, taskMap, blocks);
  if (derived.isBlocked) {
    const reasons: string[] = [];
    if (derived.isDependencyBlocked) {
      const pendingDeps = existing.blockedBy.filter(depId => taskMap.get(depId)?.status !== "done");
      reasons.push(`waiting on ${pendingDeps.join(", ")}`);
    }
    if (existing.blocker) reasons.push(`blocker: ${existing.blocker}`);
    throw new BoardError("task_blocked", `Task "${id}" is blocked (${reasons.join("; ")}).`);
  }

  const op: BoardOp = {
    kind: "update_task",
    id,
    patch: { status: "in_progress", owner: actor },
    updatedBy: actor,
    updatedAt: now,
  };
  const nextState = applyBoardOp(cloneBoardState(current), op);
  const claimed = buildTaskMap(nextState.tasks).get(id)!;
  return { changed: true, state: nextState, task: claimed, ops: [op], summary: `Claimed ${id}` };
}

export interface DeleteOutcome {
  readonly state: BoardState;
  readonly ops: readonly BoardOp[];
  readonly summary: string;
  readonly deletedId: string;
  readonly affectedTaskIds: readonly string[];
}

export function applyBoardDelete(current: BoardState, target: BoardDeleteTarget): DeleteOutcome {
  if (target.kind === "task") {
    const id = normalizeTaskId(target.id);
    if (!current.tasks.some(task => task.id === id)) {
      throw new BoardError("task_not_found", `Task "${id}" was not found on this Board.`);
    }
    const affectedTaskIds = current.tasks
      .filter(task => task.id !== id && task.blockedBy.includes(id))
      .map(task => task.id);
    const op: BoardOp = { kind: "delete_task", id };
    const nextState = applyBoardOp(cloneBoardState(current), op);
    return { state: nextState, ops: [op], summary: `Deleted task ${id}`, deletedId: id, affectedTaskIds };
  }

  const groupId = target.id;
  if (!current.groups.some(group => group.id === groupId)) {
    throw new BoardError("group_not_found", `Group "${groupId}" was not found on this Board.`);
  }
  const moveTasksTo = target.moveTasksTo ?? null;
  if (moveTasksTo !== null) {
    if (moveTasksTo === groupId) {
      throw new BoardError("invalid_group", "moveTasksTo cannot be the group being deleted.");
    }
    if (!current.groups.some(group => group.id === moveTasksTo)) {
      throw new BoardError("group_not_found", `Destination group "${moveTasksTo}" was not found on this Board.`);
    }
  }
  const affectedTaskIds = current.tasks.filter(task => task.groupId === groupId).map(task => task.id);
  const op: BoardOp = { kind: "remove_group", id: groupId, moveTasksTo };
  const nextState = applyBoardOp(cloneBoardState(current), op);
  return { state: nextState, ops: [op], summary: `Deleted group ${groupId}`, deletedId: groupId, affectedTaskIds };
}

export function extractAgentMentionsFromText(texts: readonly string[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const text of texts) {
    const prose = stripMarkdownCode(text);
    for (const link of referenceLinks(prose)) {
      const parsed = parseAgentUrl(link.url);
      if (!parsed || seen.has(parsed.name)) continue;
      seen.add(parsed.name);
      names.push(parsed.name);
    }
  }
  return names;
}

export interface ExposedAgentInfo {
  readonly resourceId: string;
  readonly title: string;
}

/**
 * Compute strictly targeted notifications from a Board state transition.
 * Never broadcasts general mutations or unassigned (owner/reviewer === null) tasks.
 */
export function computeTargetedNotifications(input: {
  before: BoardState;
  after: BoardState;
  actor: BoardActor;
  exposedAgents: readonly ExposedAgentInfo[];
  touchedTextFields?: ReadonlyMap<string, readonly string[]>;
}): BoardRecipientNotification[] {
  const { before, after, actor, exposedAgents, touchedTextFields } = input;
  const exposedById = new Map<string, ExposedAgentInfo>();
  const exposedByTitle = new Map<string, ExposedAgentInfo[]>();
  for (const agent of exposedAgents) {
    exposedById.set(agent.resourceId, agent);
    const list = exposedByTitle.get(agent.title) ?? [];
    list.push(agent);
    exposedByTitle.set(agent.title, list);
  }

  const actorId = actor.kind === "agent" ? actor.resourceId : null;
  const beforeMap = buildTaskMap(before.tasks);
  const beforeBlocks = buildBlocksMap(before.tasks);
  const afterMap = buildTaskMap(after.tasks);
  const afterBlocks = buildBlocksMap(after.tasks);

  const byRecipient = new Map<string, { recipient: ExposedAgentInfo; items: BoardNotificationItem[]; seen: Set<string> }>();
  const push = (recipientId: string, item: BoardNotificationItem) => {
    if (recipientId === actorId) return;
    const recipient = exposedById.get(recipientId);
    if (!recipient) return;
    let bucket = byRecipient.get(recipientId);
    if (!bucket) {
      bucket = { recipient, items: [], seen: new Set() };
      byRecipient.set(recipientId, bucket);
    }
    const dedupeKey = `${item.taskId}:${item.event}`;
    if (bucket.seen.has(dedupeKey)) return;
    bucket.seen.add(dedupeKey);
    bucket.items.push(item);
  };

  for (const task of after.tasks) {
    const prev = beforeMap.get(task.id);
    const afterDerived = deriveTaskState(task, afterMap, afterBlocks);
    const prevDerived = prev ? deriveTaskState(prev, beforeMap, beforeBlocks) : null;
    const afterActionable = task.status === "in_progress" || afterDerived.isReady;

    // 1. Refine requested: review -> in_progress | todo, notify explicit owner.
    const isRefine = prev?.status === "review" && (task.status === "in_progress" || task.status === "todo");
    if (isRefine && task.owner?.kind === "agent") {
      push(task.owner.resourceId, {
        event: "board.refine_requested",
        taskId: task.id,
        taskTitle: task.title,
        status: task.status,
        revision: task.revision,
        detail: task.reviewNote,
      });
    }

    // 2. Assigned: explicit owner newly set/changed while task is actionable,
    //    or existing explicit owner when a task reopens or moves directly from blocked todo into in_progress.
    const ownerChanged = !actorEquals(prev?.owner ?? null, task.owner);
    const reopenedActionable = prev !== undefined
      && (prev.status === "done" || prev.status === "cancelled")
      && (task.status === "in_progress" || afterDerived.isReady);
    const startedFromBlocked = prev !== undefined
      && prev.status === "todo"
      && prevDerived !== null
      && !prevDerived.isReady
      && task.status === "in_progress";
    if ((ownerChanged || reopenedActionable || startedFromBlocked) && task.owner?.kind === "agent" && afterActionable && !isRefine) {
      push(task.owner.resourceId, {
        event: "board.assigned",
        taskId: task.id,
        taskTitle: task.title,
        status: task.status,
        revision: task.revision,
        detail: task.acceptance ?? (task.description.trim() ? task.description.trim().slice(0, 240) : null),
      });
    }

    // 3. Unblocked: existing todo task with unchanged explicit owner transitioned from blocked to ready.
    if (prev && !ownerChanged && task.owner?.kind === "agent"
      && prev.status === "todo" && task.status === "todo"
      && prevDerived && !prevDerived.isReady && afterDerived.isReady) {
      push(task.owner.resourceId, {
        event: "board.unblocked",
        taskId: task.id,
        taskTitle: task.title,
        status: task.status,
        revision: task.revision,
        detail: null,
      });
    }

    // 4. Review requested: task moved into review, or reviewer changed while in review, with explicit reviewer.
    const enteredReview = prev?.status !== "review" && task.status === "review";
    const reviewerChanged = !actorEquals(prev?.reviewer ?? null, task.reviewer);
    if (task.status === "review" && (enteredReview || reviewerChanged) && task.reviewer?.kind === "agent") {
      push(task.reviewer.resourceId, {
        event: "board.review_requested",
        taskId: task.id,
        taskTitle: task.title,
        status: task.status,
        revision: task.revision,
        detail: task.outcome,
      });
    }

    // 5. Explicit [Name](agent:<name>) mentions in newly written blocker / outcome / reviewNote.
    const texts = touchedTextFields?.get(task.id);
    if (texts?.length) {
      const mentionedNames = extractAgentMentionsFromText(texts);
      for (const name of mentionedNames) {
        for (const target of exposedByTitle.get(name) ?? []) {
          const existing = byRecipient.get(target.resourceId);
          // Skip redundant mention if this recipient is already receiving a lifecycle event for the same task.
          if (existing?.items.some(item => item.taskId === task.id)) continue;
          push(target.resourceId, {
            event: "board.mentioned",
            taskId: task.id,
            taskTitle: task.title,
            status: task.status,
            revision: task.revision,
            detail: texts.join("\n\n"),
          });
        }
      }
    }
  }

  return [...byRecipient.values()].map(({ recipient, items }) => ({ recipient, items }));
}

export function createInitialBoardState(goal?: string): BoardState {
  return emptyBoardState(normalizeOptionalText(goal));
}
