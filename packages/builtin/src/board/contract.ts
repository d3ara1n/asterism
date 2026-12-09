import { z } from "zod";
import { defineAction, defineCall, defineCreation, defineImplementation, defineRecord, defineTool, resourceTitleSchema } from "@asterism-app/sdk/contracts";
import { builtin, List, Read } from "@asterism-app/builtin-api/contracts";
import {
  boardActorInputSchema, boardActorSchema, boardCountsSchema, boardGoalSchema, boardGroupDescriptionSchema,
  boardGroupSummarySchema, boardListTargetSchema, boardModelTaskDetailSchema, boardOpSchema, boardShortNoteSchema,
  boardStateSchema, boardStatusSchema, boardTaskSummarySchema, boardTextSchema, boardTitleSchema, boardViewAgentSchema,
} from "./model.ts";

export const Board = builtin.resource("board", z.strictObject({}));

export const BoardChanged = defineRecord(builtin.name("board.changed"), {
  preview: "primary",
  schema: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("snapshot"),
      state: boardStateSchema,
      summary: z.string().min(1),
      actor: boardActorSchema,
    }),
    z.strictObject({
      kind: z.literal("ops"),
      ops: z.array(boardOpSchema).min(1),
      nextGroupSeq: z.number().int().positive(),
      nextTaskSeq: z.number().int().positive(),
      summary: z.string().min(1),
      actor: boardActorSchema,
    }),
  ]),
});

export const boardCreateSchema = z.strictObject({
  title: resourceTitleSchema.optional().describe("Optional display title for the Board."),
  goal: boardGoalSchema.optional().describe("Optional initial project goal recorded on the session timeline."),
});

export const CreateBoard = defineCreation(Board, {
  id: builtin.name("board.create"),
  schema: boardCreateSchema,
});

export const boardPreviewItemSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  status: boardStatusSchema,
  ownerTitle: z.string().nullable(),
  reviewerTitle: z.string().nullable(),
  isBlocked: z.boolean(),
  revision: z.number().int().nonnegative(),
});
export type BoardPreviewItem = z.infer<typeof boardPreviewItemSchema>;

export const BoardView = builtin.data("board.card", z.strictObject({
  goal: z.string().nullable(),
  counts: boardCountsSchema,
  groupCount: z.number().int().nonnegative(),
  latestRecordId: z.string().nullable(),
  preview: z.array(boardPreviewItemSchema),
}));
export type BoardCardData = z.infer<typeof BoardView.schema>;

export const ReadBoardState = defineCall(builtin.name("board.state"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.strictObject({
    state: boardStateSchema,
    counts: boardCountsSchema,
    agents: z.array(boardViewAgentSchema),
    latestRecordId: z.string().nullable(),
  }),
});
export type BoardFullView = z.infer<typeof ReadBoardState.output>;

export const ListBoardReferenceItems = defineCall(builtin.name("board.reference-items"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.array(z.strictObject({
    id: z.string().min(1),
    title: z.string().min(1),
    status: boardStatusSchema,
  })),
});

export const boardGroupPlanOpSchema = z.strictObject({
  action: z.enum(["upsert", "remove"]).default("upsert"),
  key: z.string().trim().min(1).max(64).optional().describe("Optional temporary intra-batch key referenced by tasks' groupId."),
  id: z.string().trim().min(1).optional().describe("Existing group ID to update or remove. Omit to create a new group."),
  title: boardTitleSchema.optional().describe("Group title (required when creating a new group)."),
  description: boardGroupDescriptionSchema.nullable().optional().describe("Optional short group description, or null to clear."),
  moveTasksTo: z.string().trim().min(1).nullable().optional().describe("When removing a group, optional destination group ID or null for ungrouped."),
});
export type BoardGroupPlanOp = z.infer<typeof boardGroupPlanOpSchema>;

export const boardTaskPlanCreateSchema = z.strictObject({
  key: z.string().trim().min(1).max(64).optional().describe("Optional temporary intra-batch key referenced by other tasks' blockedBy."),
  title: boardTitleSchema.describe("Single-line task title."),
  groupId: z.string().trim().min(1).nullable().optional().describe("Existing group ID, intra-batch group key, or null for ungrouped."),
  status: boardStatusSchema.optional().describe("Initial status (defaults to \"todo\")."),
  owner: boardActorInputSchema.nullable().optional().describe("Optional initial owner, or null for unassigned."),
  reviewer: boardActorInputSchema.nullable().optional().describe("Optional reviewer, or null for none."),
  blockedBy: z.array(z.string().trim().min(1)).optional().describe("Upstream task IDs or intra-batch task keys that must reach done before this task is ready."),
  blocker: boardShortNoteSchema.nullable().optional().describe("Optional explicit external blocker note."),
  description: boardTextSchema.optional().describe("Task description, context, and Asterism reference links (Markdown)."),
  acceptance: boardShortNoteSchema.nullable().optional().describe("Optional completion or verification criteria."),
  outcome: boardShortNoteSchema.nullable().optional().describe("Optional initial outcome note."),
});
export type BoardTaskPlanCreate = z.infer<typeof boardTaskPlanCreateSchema>;

export const boardPlanArgsSchema = z.strictObject({
  goal: boardGoalSchema.nullable().optional().describe("Set or replace the Board goal, or pass null to clear it."),
  groups: z.array(boardGroupPlanOpSchema).max(50).optional().describe("Group additions, updates, or removals."),
  tasks: z.array(boardTaskPlanCreateSchema).max(100).optional().describe("New tasks to create atomically, optionally wired via intra-batch keys."),
}).describe("Batch project planning operations applied atomically on this Board.");
export type BoardPlanArgs = z.infer<typeof boardPlanArgsSchema>;

export const boardUpdateArgsSchema = z.strictObject({
  title: boardTitleSchema.optional().describe("Updated single-line title."),
  groupId: z.string().trim().min(1).nullable().optional().describe("Move task to another group ID, or null for ungrouped."),
  status: boardStatusSchema.optional().describe("Target status. Moving from review back to in_progress or todo increments revision."),
  owner: boardActorInputSchema.nullable().optional().describe("Assign owner (\"user\", \"self\", Agent ID/title) or null to unassign."),
  reviewer: boardActorInputSchema.nullable().optional().describe("Assign reviewer (\"user\", \"self\", Agent ID/title) or null to clear."),
  blockedBy: z.array(z.string().trim().min(1)).optional().describe("Replace the full blockedBy dependency list (DAG validated). Cannot combine with addBlockedBy or removeBlockedBy."),
  addBlockedBy: z.array(z.string().trim().min(1)).optional().describe("Add upstream task IDs to blockedBy (DAG validated)."),
  removeBlockedBy: z.array(z.string().trim().min(1)).optional().describe("Remove upstream task IDs from blockedBy."),
  blocker: boardShortNoteSchema.nullable().optional().describe("Set explicit external blocker note, or null to clear."),
  description: boardTextSchema.optional().describe("Replace task description Markdown."),
  acceptance: boardShortNoteSchema.nullable().optional().describe("Replace acceptance criteria, or null to clear."),
  outcome: boardShortNoteSchema.nullable().optional().describe("Set deliverable summary and reference links, or null to clear."),
  reviewNote: boardShortNoteSchema.nullable().optional().describe("Set review feedback or refine request note, or null to clear."),
}).refine(
  value => !(value.blockedBy !== undefined && (value.addBlockedBy !== undefined || value.removeBlockedBy !== undefined)),
  "blockedBy cannot be combined with addBlockedBy or removeBlockedBy.",
).describe("Partial update fields for a single task.");
export type BoardUpdateArgs = z.infer<typeof boardUpdateArgsSchema>;

export const MutateBoard = defineAction(Board, {
  id: builtin.name("board.mutate"),
  schema: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("set_goal"), goal: boardGoalSchema.nullable() }),
    z.strictObject({
      action: z.literal("upsert_group"),
      id: z.string().trim().min(1).optional(),
      title: boardTitleSchema,
      description: boardGroupDescriptionSchema.nullable().optional(),
    }),
    z.strictObject({
      action: z.literal("delete_group"),
      id: z.string().trim().min(1),
      moveTasksTo: z.string().trim().min(1).nullable().optional(),
    }),
    boardTaskPlanCreateSchema.omit({ key: true }).extend({ action: z.literal("create_task") }),
    z.strictObject({ action: z.literal("update_task"), id: z.string().trim().min(1), patch: boardUpdateArgsSchema }),
    z.strictObject({ action: z.literal("delete_task"), id: z.string().trim().min(1) }),
  ]),
});
export const InvokeBoardMutation = defineCall(builtin.name("board.mutate-call"), {
  scope: "object",
  input: MutateBoard.schema,
  output: z.null(),
});

const notifiedAgentSchema = z.strictObject({
  title: z.string().min(1),
  events: z.array(z.string().min(1)),
});

export const BoardList = defineImplementation({
  ...builtin.data("board.list", z.strictObject({
    goal: z.string().nullable(),
    counts: boardCountsSchema,
    groups: z.array(boardGroupSummarySchema),
    tasks: z.array(boardTaskSummarySchema),
    totalTasks: z.number().int().nonnegative(),
  }).describe("Board goal, stage counts, group summaries, and matching compact task summaries.")),
  resource: Board,
  tool: List,
  targetSchema: boardListTargetSchema.nullable().describe("Null lists all tasks and group summaries. Filter by view (all, ready, blocked, review, mine), groupId, status, owner, or reviewer."),
  effect: "read",
  execution: "parallel",
});

export const BoardRead = defineImplementation({
  ...builtin.data("board.read", z.strictObject({
    tasks: z.array(boardModelTaskDetailSchema),
    missingIds: z.array(z.string().min(1)),
  }).describe("Full details for the requested tasks, including description, acceptance, outcome, reviewNote, revision, and downstream blocks.")),
  resource: Board,
  tool: Read,
  targetSchema: z.strictObject({
    taskIds: z.array(z.string().trim().min(1)).min(1).max(50)
      .describe("One or more task IDs (for example [\"T-1\", \"T-2\"] or \"items/T-1\" from a resource reference)."),
  }).describe("Select one or more tasks on this Board to read in full."),
  effect: "read",
  execution: "parallel",
});

export const BoardPlan = defineImplementation({
  ...builtin.data("board.plan", z.strictObject({
    goal: z.string().nullable(),
    createdGroups: z.array(z.strictObject({ id: z.string().min(1), key: z.string().nullable(), title: z.string().min(1) })),
    updatedGroups: z.array(z.string().min(1)),
    removedGroups: z.array(z.string().min(1)),
    createdTasks: z.array(z.strictObject({ id: z.string().min(1), key: z.string().nullable(), title: z.string().min(1), isReady: z.boolean() })),
    counts: boardCountsSchema,
    notified: z.array(notifiedAgentSchema),
  }).describe("Committed batch plan summary, allocated IDs mapped from intra-batch keys, updated counts, and notified Agents.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_plan"),
    name: "board_plan",
    description: "Atomically set the Board goal, manage groups, and create tasks with dependency wiring in a single call.",
    guidelines: [
      "Use temporary intra-batch keys on groups and tasks so new tasks can reference each other in blockedBy and groupId within one call.",
      "Validation is atomic: unknown IDs, duplicate keys, or dependency cycles reject the entire batch without partial writes.",
      "Only explicitly assigned owners of actionable tasks (and explicitly mentioned Agents) are notified when exposed via Board -> Agent links; unassigned tasks never broadcast.",
    ],
    argsSchema: boardPlanArgsSchema,
  }),
  targetSchema: z.null().describe("Applies to this Board."),
  effect: "write",
  execution: "sequential",
});

const taskTargetSchema = z.strictObject({
  id: z.string().trim().min(1).describe("Task ID on this Board (for example \"T-1\", or \"items/T-1\" from a resource reference)."),
}).describe("Select an existing task on this Board.");

export const BoardUpdate = defineImplementation({
  ...builtin.data("board.update", z.strictObject({
    changed: z.boolean(),
    task: boardModelTaskDetailSchema,
    unblockedTaskIds: z.array(z.string().min(1)),
    notified: z.array(notifiedAgentSchema),
  }).describe("Updated task details, downstream task IDs that became ready as a result, and targeted Agents notified.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_update"),
    name: "board_update",
    description: "Update fields on a single Board task, including status transitions, owner/reviewer assignment, dependencies, blocker, outcome, and review feedback.",
    guidelines: [
      "Moving a task from review back to in_progress or todo increments revision and notifies the explicit owner (when exposed) with reviewNote.",
      "Moving a task to done clears any explicit blocker and unlocks downstream tasks whose remaining blockedBy dependencies are done. Cancelling a task does not auto-unblock dependents.",
      "Notifications route strictly to explicit owner, reviewer, or [Name](agent:<name>) mentions in updated blocker, outcome, or reviewNote text; unassigned roles stay silent.",
    ],
    argsSchema: boardUpdateArgsSchema,
  }),
  targetSchema: taskTargetSchema,
  effect: "write",
  execution: "sequential",
});

export const BoardClaim = defineImplementation({
  ...builtin.data("board.claim", z.strictObject({
    changed: z.boolean(),
    task: boardModelTaskDetailSchema,
  }).describe("Whether the task was newly claimed and its current full details.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_claim"),
    name: "board_claim",
    description: "Atomically claim an unassigned, ready todo task for yourself and move it to in_progress.",
    guidelines: [
      "Succeeds when the task is todo, unassigned, and neither dependency-blocked nor explicitly blocked.",
      "If you already own the task in in_progress, returns changed: false. Claiming a task owned by another actor or still blocked is rejected.",
    ],
    argsSchema: z.strictObject({}).describe("No parameters; the runtime supplies the claiming Agent's identity."),
  }),
  targetSchema: taskTargetSchema,
  effect: "write",
  execution: "sequential",
});

export const boardDeleteTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("task"),
    id: z.string().trim().min(1).describe("Task ID to delete."),
  }),
  z.strictObject({
    kind: z.literal("group"),
    id: z.string().trim().min(1).describe("Group ID to delete."),
    moveTasksTo: z.string().trim().min(1).nullable().optional().describe("Optional destination group ID for tasks in this group; omit or pass null to leave them ungrouped."),
  }),
]).describe("Select a task or group to delete from this Board.");
export type BoardDeleteTarget = z.infer<typeof boardDeleteTargetSchema>;

export const BoardDelete = defineImplementation({
  ...builtin.data("board.delete", z.strictObject({
    kind: z.enum(["task", "group"]),
    deletedId: z.string().min(1),
    affectedTaskIds: z.array(z.string().min(1)),
    notified: z.array(notifiedAgentSchema),
  }).describe("Deleted entity ID, task IDs whose dependencies or group membership changed, and any targeted Agents notified.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_delete"),
    name: "board_delete",
    description: "Delete a task or a group from this Board.",
    guidelines: [
      "Deleting a task removes its ID from other tasks' blockedBy lists and reports affectedTaskIds.",
      "Deleting a group reassigns its tasks to moveTasksTo (or null/ungrouped when omitted).",
    ],
    argsSchema: z.strictObject({}).describe("No parameters."),
  }),
  targetSchema: boardDeleteTargetSchema,
  effect: "write",
  execution: "sequential",
});
