import { z } from "zod";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { definePrefixedLocation } from "../shared/reference-location.ts";

export const boardStatusSchema = z.enum(["todo", "in_progress", "review", "done", "cancelled"]);
export type BoardStatus = z.infer<typeof boardStatusSchema>;

export const boardStatuses: readonly BoardStatus[] = ["todo", "in_progress", "review", "done", "cancelled"];

const userActorSchema = z.strictObject({ kind: z.literal("user") });
export const boardRecipientSchema = z.strictObject({
  kind: z.enum(["agent", "reactor"]),
  resourceId: z.string().min(1),
  title: z.string().min(1),
});
export type BoardRecipient = z.infer<typeof boardRecipientSchema>;

export const boardActorSchema = z.discriminatedUnion("kind", [
  userActorSchema,
  boardRecipientSchema,
]);
export type BoardActor = z.infer<typeof boardActorSchema>;

export const boardModelActorSchema = z.discriminatedUnion("kind", [
  userActorSchema,
  boardRecipientSchema.omit({ resourceId: true }),
]);
export type BoardModelActor = z.infer<typeof boardModelActorSchema>;

export const boardActorInputSchema = z.string().trim().min(1).max(160)
  .describe("Actor selector: \"user\", \"self\", or the resource ID or unique session title of an Agent or Reactor.");

export const boardTitleSchema = z.string().trim().min(1).max(160)
  .refine(value => !/[\r\n]/u.test(value), "Title must be a single line.");

export const boardGoalSchema = z.string().trim().max(4000);
export const boardGroupDescriptionSchema = z.string().trim().max(1000);
export const boardTextSchema = z.string().max(64 * 1024);
export const boardShortNoteSchema = z.string().trim().max(8000);

export const boardGroupSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable(),
});
export type BoardGroup = z.infer<typeof boardGroupSchema>;

export const boardTaskSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  groupId: z.string().min(1).nullable(),
  status: boardStatusSchema,
  owner: boardActorSchema.nullable(),
  reviewer: boardActorSchema.nullable(),
  blockedBy: z.array(z.string().min(1)),
  blocker: z.string().nullable(),
  description: z.string(),
  acceptance: z.string().nullable(),
  outcome: z.string().nullable(),
  reviewNote: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  createdBy: boardActorSchema,
  createdAt: z.string(),
  updatedBy: boardActorSchema,
  updatedAt: z.string(),
});
export type BoardTask = z.infer<typeof boardTaskSchema>;

export const boardStateSchema = z.strictObject({
  goal: z.string().nullable(),
  nextGroupSeq: z.number().int().positive(),
  nextTaskSeq: z.number().int().positive(),
  groups: z.array(boardGroupSchema),
  tasks: z.array(boardTaskSchema),
});
export type BoardState = z.infer<typeof boardStateSchema>;

export const boardCountsSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  todo: z.number().int().nonnegative(),
  ready: z.number().int().nonnegative(),
  waiting: z.number().int().nonnegative(),
  in_progress: z.number().int().nonnegative(),
  review: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  blocked: z.number().int().nonnegative(),
});
export type BoardCounts = z.infer<typeof boardCountsSchema>;

export const boardGroupSummarySchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable(),
  counts: boardCountsSchema,
});
export type BoardGroupSummary = z.infer<typeof boardGroupSummarySchema>;

export const boardTaskDerivedSchema = z.strictObject({
  isDependencyBlocked: z.boolean(),
  isBlocked: z.boolean(),
  isReady: z.boolean(),
  blocks: z.array(z.string().min(1)),
});
export type BoardTaskDerived = z.infer<typeof boardTaskDerivedSchema>;

export const boardTaskSummarySchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  groupId: z.string().min(1).nullable(),
  status: boardStatusSchema,
  owner: boardModelActorSchema.nullable(),
  reviewer: boardModelActorSchema.nullable(),
  blockedBy: z.array(z.string().min(1)),
  blocks: z.array(z.string().min(1)),
  blocker: z.string().nullable(),
  isDependencyBlocked: z.boolean(),
  isBlocked: z.boolean(),
  isReady: z.boolean(),
  revision: z.number().int().nonnegative(),
  hasDescription: z.boolean(),
  hasAcceptance: z.boolean(),
  hasOutcome: z.boolean(),
  hasReviewNote: z.boolean(),
  updatedAt: z.string(),
});
export type BoardTaskSummary = z.infer<typeof boardTaskSummarySchema>;

export const boardModelTaskDetailSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  groupId: z.string().min(1).nullable(),
  status: boardStatusSchema,
  owner: boardModelActorSchema.nullable(),
  reviewer: boardModelActorSchema.nullable(),
  blockedBy: z.array(z.string().min(1)),
  blocks: z.array(z.string().min(1)),
  blocker: z.string().nullable(),
  isDependencyBlocked: z.boolean(),
  isBlocked: z.boolean(),
  isReady: z.boolean(),
  description: z.string(),
  acceptance: z.string().nullable(),
  outcome: z.string().nullable(),
  reviewNote: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  createdBy: boardModelActorSchema,
  createdAt: z.string(),
  updatedBy: boardModelActorSchema,
  updatedAt: z.string(),
});
export type BoardModelTaskDetail = z.infer<typeof boardModelTaskDetailSchema>;

export const boardListViewFilterSchema = z.enum(["all", "ready", "blocked", "review", "mine"]);
export type BoardListViewFilter = z.infer<typeof boardListViewFilterSchema>;

export const boardListTargetSchema = z.strictObject({
  view: boardListViewFilterSchema.optional().describe("Preset filter: all (default), ready (actionable todo tasks), blocked (dependency-blocked or explicit blocker), review (in review), or mine (tasks where caller is owner or reviewer)."),
  groupId: z.string().min(1).nullable().optional().describe("Filter by group ID, or null for ungrouped tasks."),
  status: z.array(boardStatusSchema).optional().describe("Filter by allowed statuses."),
  owner: z.string().trim().min(1).optional()
    .describe("Filter by owner: \"self\", \"unassigned\", \"user\", or an Agent or Reactor resource ID or title."),
  reviewer: z.string().trim().min(1).optional()
    .describe("Filter by reviewer: \"self\", \"unassigned\", \"user\", or an Agent or Reactor resource ID or title."),
});
export type BoardListTarget = z.infer<typeof boardListTargetSchema>;

export const boardTaskPatchSchema = z.strictObject({
  title: z.string().min(1).optional(),
  groupId: z.string().min(1).nullable().optional(),
  status: boardStatusSchema.optional(),
  owner: boardActorSchema.nullable().optional(),
  reviewer: boardActorSchema.nullable().optional(),
  blockedBy: z.array(z.string().min(1)).optional(),
  blocker: z.string().nullable().optional(),
  description: z.string().optional(),
  acceptance: z.string().nullable().optional(),
  outcome: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  revision: z.number().int().nonnegative().optional(),
});
export type BoardTaskPatch = z.infer<typeof boardTaskPatchSchema>;

export const boardOpSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("set_goal"), goal: z.string().nullable() }),
  z.strictObject({
    kind: z.literal("upsert_group"),
    group: boardGroupSchema,
  }),
  z.strictObject({
    kind: z.literal("remove_group"),
    id: z.string().min(1),
    moveTasksTo: z.string().min(1).nullable(),
  }),
  z.strictObject({ kind: z.literal("create_task"), task: boardTaskSchema }),
  z.strictObject({ kind: z.literal("update_task"), id: z.string().min(1), patch: boardTaskPatchSchema, updatedBy: boardActorSchema, updatedAt: z.string() }),
  z.strictObject({ kind: z.literal("delete_task"), id: z.string().min(1) }),
]);
export type BoardOp = z.infer<typeof boardOpSchema>;

export function emptyBoardState(goal: string | null = null): BoardState {
  return {
    goal,
    nextGroupSeq: 1,
    nextTaskSeq: 1,
    groups: [],
    tasks: [],
  };
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const boardItems = definePrefixedLocation("items");
export const normalizeTaskId = boardItems.normalize;
export const boardItemLocation = boardItems.format;
/** Parse a Board reference location (`items/<id>` or a bare single-segment `<id>`) into its task ID. */
export const parseBoardItemLocation = boardItems.parse;

export function taskDragPayload({ sessionId, id }: ResourceRef, taskId: string): string {
  return JSON.stringify({ sessionId, boardId: id, taskId });
}

export function droppedTaskId(board: ResourceRef, payload: string): string | null {
  try {
    const data = JSON.parse(payload);
    return data?.sessionId === board.sessionId && data.boardId === board.id && typeof data.taskId === "string"
      ? data.taskId : null;
  } catch {
    return null;
  }
}

export function actorEquals(a: BoardActor | null, b: BoardActor | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind === "user" || b.kind === "user") return a.kind === b.kind;
  return a.kind === b.kind && a.resourceId === b.resourceId;
}

export function toModelActor(actor: BoardActor | null): BoardModelActor | null {
  if (!actor) return null;
  return actor.kind === "user" ? { kind: "user" } : { kind: actor.kind, title: actor.title };
}

export function buildTaskMap(tasks: readonly BoardTask[]): Map<string, BoardTask> {
  const map = new Map<string, BoardTask>();
  for (const task of tasks) map.set(task.id, task);
  return map;
}

export function buildBlocksMap(tasks: readonly BoardTask[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const task of tasks) map.set(task.id, []);
  for (const task of tasks) {
    for (const dep of task.blockedBy) {
      const list = map.get(dep);
      if (list && !list.includes(task.id)) list.push(task.id);
    }
  }
  return map;
}

function taskReadiness(task: BoardTask, taskMap: ReadonlyMap<string, BoardTask>) {
  const terminal = task.status === "done" || task.status === "cancelled";
  const isDependencyBlocked = !terminal && task.blockedBy.some(depId => {
    const dep = taskMap.get(depId);
    return !dep || dep.status !== "done";
  });
  const isBlocked = !terminal && (isDependencyBlocked || task.blocker !== null);
  const isReady = task.status === "todo" && !isBlocked;
  return { isDependencyBlocked, isBlocked, isReady };
}

export function deriveTaskState(
  task: BoardTask,
  taskMap: ReadonlyMap<string, BoardTask>,
  blocks: ReadonlyMap<string, readonly string[]>,
): BoardTaskDerived {
  return { ...taskReadiness(task, taskMap), blocks: [...(blocks.get(task.id) ?? [])] };
}

/** Preserve task order within each group, including the ungrouped lane. */
export function tasksByGroup(tasks: readonly BoardTask[]) {
  const groups = new Map<string | null, BoardTask[]>();
  for (const task of tasks) {
    const group = groups.get(task.groupId);
    if (group) group.push(task);
    else groups.set(task.groupId, [task]);
  }
  return groups;
}

export function computeCounts(tasks: readonly BoardTask[], taskMap: ReadonlyMap<string, BoardTask> = buildTaskMap(tasks)): BoardCounts {
  const counts: BoardCounts = {
    total: tasks.length,
    todo: 0,
    ready: 0,
    waiting: 0,
    in_progress: 0,
    review: 0,
    done: 0,
    cancelled: 0,
    blocked: 0,
  };
  for (const task of tasks) {
    counts[task.status]++;
    const derived = taskReadiness(task, taskMap);
    if (task.status === "todo") {
      if (derived.isReady) counts.ready++;
      else counts.waiting++;
    }
    if (derived.isBlocked) counts.blocked++;
  }
  return counts;
}

export function summarizeGroups(state: BoardState, taskMap: ReadonlyMap<string, BoardTask> = buildTaskMap(state.tasks)): BoardGroupSummary[] {
  // Group membership scopes the counts, not the dependencies that determine readiness.
  const groups = tasksByGroup(state.tasks);
  return state.groups.map(group => ({
    id: group.id,
    title: group.title,
    description: group.description,
    counts: computeCounts(groups.get(group.id) ?? [], taskMap),
  }));
}

export function toTaskSummary(
  task: BoardTask,
  taskMap: ReadonlyMap<string, BoardTask>,
  blocks: ReadonlyMap<string, readonly string[]>,
): BoardTaskSummary {
  const derived = deriveTaskState(task, taskMap, blocks);
  return {
    id: task.id,
    title: task.title,
    groupId: task.groupId,
    status: task.status,
    owner: toModelActor(task.owner),
    reviewer: toModelActor(task.reviewer),
    blockedBy: [...task.blockedBy],
    blocks: derived.blocks,
    blocker: task.blocker,
    isDependencyBlocked: derived.isDependencyBlocked,
    isBlocked: derived.isBlocked,
    isReady: derived.isReady,
    revision: task.revision,
    hasDescription: task.description.trim().length > 0,
    hasAcceptance: task.acceptance !== null,
    hasOutcome: task.outcome !== null,
    hasReviewNote: task.reviewNote !== null,
    updatedAt: task.updatedAt,
  };
}

export function toModelTaskDetail(
  task: BoardTask,
  taskMap: ReadonlyMap<string, BoardTask>,
  blocks: ReadonlyMap<string, readonly string[]>,
): BoardModelTaskDetail {
  const derived = deriveTaskState(task, taskMap, blocks);
  return {
    id: task.id,
    title: task.title,
    groupId: task.groupId,
    status: task.status,
    owner: toModelActor(task.owner),
    reviewer: toModelActor(task.reviewer),
    blockedBy: [...task.blockedBy],
    blocks: derived.blocks,
    blocker: task.blocker,
    isDependencyBlocked: derived.isDependencyBlocked,
    isBlocked: derived.isBlocked,
    isReady: derived.isReady,
    description: task.description,
    acceptance: task.acceptance,
    outcome: task.outcome,
    reviewNote: task.reviewNote,
    revision: task.revision,
    createdBy: toModelActor(task.createdBy)!,
    createdAt: task.createdAt,
    updatedBy: toModelActor(task.updatedBy)!,
    updatedAt: task.updatedAt,
  };
}

export function formatBoardActorLabel(actor: BoardModelActor): string {
  if (actor.kind === "user") return "User";
  return actor.kind === "reactor" ? `${actor.title} (Reactor)` : actor.title;
}

/** Format a Board task and its non-empty sections as portable Markdown for clipboard export. */
export function formatBoardTaskMarkdown(
  task: BoardTask,
  context: { groupTitle?: string | null; blocks?: readonly string[] } = {},
): string {
  const lines: string[] = [`# ${task.id}: ${task.title}`, "", `- Status: ${task.status}`];
  if (context.groupTitle) lines.push(`- Group: ${context.groupTitle}`);
  if (task.owner) lines.push(`- Owner: ${formatBoardActorLabel(task.owner)}`);
  if (task.reviewer) lines.push(`- Reviewer: ${formatBoardActorLabel(task.reviewer)}`);
  if (task.revision > 0) lines.push(`- Revision: R${task.revision}`);
  if (task.blockedBy.length) lines.push(`- Blocked by: ${task.blockedBy.join(", ")}`);
  if (context.blocks?.length) lines.push(`- Blocks: ${context.blocks.join(", ")}`);

  const sections: [string, string | null | undefined][] = [
    ["Blocker", task.blocker],
    ["Description", task.description.trim() ? task.description : null],
    ["Acceptance", task.acceptance],
    ["Outcome", task.outcome],
    ["Review note", task.reviewNote],
  ];
  for (const [heading, body] of sections) {
    if (!body) continue;
    lines.push("", `## ${heading}`, "", body);
  }
  return lines.join("\n");
}
