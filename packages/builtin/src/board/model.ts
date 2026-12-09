import { z } from "zod";

export const boardStatusSchema = z.enum(["todo", "in_progress", "review", "done", "cancelled"]);
export type BoardStatus = z.infer<typeof boardStatusSchema>;

export const boardStatuses: readonly BoardStatus[] = ["todo", "in_progress", "review", "done", "cancelled"];

export const boardActorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user") }),
  z.strictObject({ kind: z.literal("agent"), resourceId: z.string().min(1), title: z.string().min(1) }),
]);
export type BoardActor = z.infer<typeof boardActorSchema>;

export const boardModelActorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user") }),
  z.strictObject({ kind: z.literal("agent"), title: z.string().min(1) }),
]);
export type BoardModelActor = z.infer<typeof boardModelActorSchema>;

export const boardActorInputSchema = z.string().trim().min(1).max(160)
  .describe("Actor selector: \"user\", \"self\", or an Agent's resource ID or unique title in this session.");

export const boardTitleSchema = z.string().trim().min(1).max(160)
  .refine(value => !/[\r\n]/u.test(value), "Title must be a single line.");

export const boardGoalSchema = z.string().trim().max(4000);
export const boardGroupDescriptionSchema = z.string().trim().max(1000);
export const boardTextSchema = z.string().max(64 * 1024);
export const boardShortNoteSchema = z.string().trim().max(8000);

export const boardGroupSchema = z.strictObject({
  id: z.string().min(1),
  title: boardTitleSchema,
  description: z.string().nullable(),
});
export type BoardGroup = z.infer<typeof boardGroupSchema>;

export const boardTaskSchema = z.strictObject({
  id: z.string().min(1),
  title: boardTitleSchema,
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

export const boardViewAgentSchema = z.strictObject({
  resourceId: z.string().min(1),
  title: z.string().min(1),
  type: z.string(),
  exposed: z.boolean(),
});
export type BoardViewAgent = z.infer<typeof boardViewAgentSchema>;

export const boardListViewFilterSchema = z.enum(["all", "ready", "blocked", "review", "mine"]);
export type BoardListViewFilter = z.infer<typeof boardListViewFilterSchema>;

export const boardListTargetSchema = z.strictObject({
  view: boardListViewFilterSchema.optional().describe("Preset filter: all (default), ready (actionable todo tasks), blocked (dependency-blocked or explicit blocker), review (in review), or mine (tasks where caller is owner or reviewer)."),
  groupId: z.string().min(1).nullable().optional().describe("Filter by group ID, or null for ungrouped tasks."),
  status: z.array(boardStatusSchema).optional().describe("Filter by allowed statuses."),
  owner: z.union([z.literal("self"), z.literal("unassigned"), z.literal("user"), z.string().min(1)]).optional()
    .describe("Filter by owner: \"self\", \"unassigned\", \"user\", or an Agent ID/title."),
  reviewer: z.union([z.literal("self"), z.literal("unassigned"), z.literal("user"), z.string().min(1)]).optional()
    .describe("Filter by reviewer: \"self\", \"unassigned\", \"user\", or an Agent ID/title."),
});
export type BoardListTarget = z.infer<typeof boardListTargetSchema>;

export const boardOpSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("set_goal"), goal: z.string().nullable() }),
  z.strictObject({
    kind: z.literal("upsert_group"),
    group: boardGroupSchema,
    orderIndex: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({
    kind: z.literal("remove_group"),
    id: z.string().min(1),
    moveTasksTo: z.string().min(1).nullable(),
  }),
  z.strictObject({ kind: z.literal("create_task"), task: boardTaskSchema }),
  z.strictObject({ kind: z.literal("replace_task"), task: boardTaskSchema }),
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

export function normalizeTaskId(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith("items/") ? trimmed.slice("items/".length) : trimmed;
}

export function boardItemLocation(id: string): string {
  return `items/${id}`;
}

/** Parse a Board reference location (`items/<id>` or a bare single-segment `<id>`) into its task ID. */
export function parseBoardItemLocation(location: string): string | null {
  const trimmed = location.trim();
  if (!trimmed) return null;
  const id = trimmed.startsWith("items/") ? trimmed.slice("items/".length) : trimmed;
  return id.length > 0 && !id.includes("/") ? id : null;
}

export function actorEquals(a: BoardActor | null, b: BoardActor | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === "user" && b.kind === "user") return true;
  if (a.kind === "agent" && b.kind === "agent") return a.resourceId === b.resourceId;
  return false;
}

export function toModelActor(actor: BoardActor | null): BoardModelActor | null {
  if (!actor) return null;
  return actor.kind === "user" ? { kind: "user" } : { kind: "agent", title: actor.title };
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

export function deriveTaskState(
  task: BoardTask,
  taskMap: ReadonlyMap<string, BoardTask>,
  blocks: ReadonlyMap<string, readonly string[]>,
): BoardTaskDerived {
  const isDependencyBlocked = task.blockedBy.some(depId => {
    const dep = taskMap.get(depId);
    return !dep || dep.status !== "done";
  });
  const isBlocked = isDependencyBlocked || task.blocker !== null;
  const isReady = task.status === "todo" && !isBlocked;
  return {
    isDependencyBlocked,
    isBlocked,
    isReady,
    blocks: [...(blocks.get(task.id) ?? [])],
  };
}

export function computeCounts(tasks: readonly BoardTask[], allTasks: readonly BoardTask[] = tasks): BoardCounts {
  const taskMap = buildTaskMap(allTasks);
  const blocks = buildBlocksMap(allTasks);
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
    const derived = deriveTaskState(task, taskMap, blocks);
    if (task.status === "todo") {
      if (derived.isReady) counts.ready++;
      else counts.waiting++;
    }
    if (derived.isBlocked && task.status !== "done" && task.status !== "cancelled") {
      counts.blocked++;
    }
  }
  return counts;
}

export function summarizeGroups(state: BoardState): BoardGroupSummary[] {
  return state.groups.map(group => ({
    id: group.id,
    title: group.title,
    description: group.description,
    counts: computeCounts(state.tasks.filter(task => task.groupId === group.id), state.tasks),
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
