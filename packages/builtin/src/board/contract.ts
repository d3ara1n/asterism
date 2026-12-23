import { z } from "zod";
import { defineAction, defineCall, defineCreation, defineImplementation, defineRecord, defineTool, resourceTitleSchema } from "@asterism-app/sdk/contracts";
import { builtin, List, Read } from "@asterism-app/builtin-api/contracts";
import {
  boardActorInputSchema, boardActorSchema, boardCountsSchema, boardGoalSchema, boardGroupDescriptionSchema,
  boardGroupSummarySchema, boardListTargetSchema, boardModelTaskDetailSchema, boardOpSchema, boardShortNoteSchema,
  boardRecipientSchema, boardStateSchema, boardStatusSchema, boardTaskSummarySchema, boardTextSchema, boardTitleSchema,
} from "./model.ts";

export const Board = builtin.resource("board", z.strictObject({
  initialGoal: z.string().nullable().optional(),
}));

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

export const BoardView = builtin.data("board.card", z.strictObject({
  counts: boardCountsSchema,
  groupCount: z.number().int().nonnegative(),
  latestRecordId: z.string().nullable(),
  recipientStamp: z.string(),
  unavailable: z.boolean().optional(),
}));
export type BoardCardData = z.infer<typeof BoardView.schema>;

export const ReadBoardState = defineCall(builtin.name("board.state"), {
  scope: "object",
  input: z.strictObject({}),
  output: z.strictObject({
    state: boardStateSchema,
    counts: boardCountsSchema,
    recipients: z.array(boardRecipientSchema),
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

const ownerSelector = boardActorInputSchema.nullable().optional()
  .describe("Owner: \"user\", \"self\", an Agent or Reactor resource ID or unique session title, or null for unassigned.");
const reviewerSelector = boardActorInputSchema.nullable().optional()
  .describe("Reviewer: \"user\", \"self\", an Agent or Reactor resource ID or unique session title, or null for none.");

export const boardTaskPlanCreateSchema = z.strictObject({
  key: z.string().trim().min(1).max(64).optional().describe("Optional temporary intra-batch key referenced by other tasks' blockedBy."),
  title: boardTitleSchema.describe("Single-line task title."),
  groupId: z.string().trim().min(1).nullable().optional().describe("Existing group ID, intra-batch group key, or null for ungrouped."),
  status: boardStatusSchema.optional().describe("Initial status (defaults to \"todo\")."),
  owner: ownerSelector,
  reviewer: reviewerSelector,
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
  owner: ownerSelector,
  reviewer: reviewerSelector,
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

const notifiedRecipientSchema = boardRecipientSchema.omit({ resourceId: true }).extend({
  events: z.array(z.string().min(1)),
});
export type NotifiedRecipient = z.infer<typeof notifiedRecipientSchema>;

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
      .describe("Task IDs or task locations from Board resource references."),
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
    notified: z.array(notifiedRecipientSchema),
  }).describe("Committed batch plan summary, allocated IDs mapped from intra-batch keys, updated counts, and notified recipients.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_plan"),
    name: "board_plan",
    description: "Atomically set the Board goal, manage groups, and create tasks with dependency wiring in a single call.",
    guidelines: [
      "Temporary intra-batch keys on groups and tasks resolve in blockedBy and groupId within one call.",
      "Validation is atomic: unknown IDs, duplicate keys, or dependency cycles reject the entire batch without partial writes.",
      "Actionable assignments notify exposed owners. Tasks created in review notify exposed reviewers. Either role can be an Agent or Reactor.",
      "Markdown agent: links in blocker or outcome mention exposed Agents by percent-encoded title. Mentions address Agents only.",
    ],
    argsSchema: boardPlanArgsSchema,
  }),
  targetSchema: z.null().describe("Applies to this Board."),
  effect: "write",
  execution: "sequential",
});

const taskTargetSchema = z.strictObject({
  id: z.string().trim().min(1).describe("Task ID or task location from a Board resource reference."),
}).describe("Select an existing task on this Board.");

export const BoardUpdate = defineImplementation({
  ...builtin.data("board.update", z.strictObject({
    changed: z.boolean(),
    task: boardModelTaskDetailSchema,
    unblockedTaskIds: z.array(z.string().min(1)),
    notified: z.array(notifiedRecipientSchema),
  }).describe("Updated task details, downstream task IDs that became ready as a result, and notified recipients.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_update"),
    name: "board_update",
    description: "Update fields on a single Board task, including status transitions, owner/reviewer assignment, dependencies, blocker, outcome, and review feedback.",
    guidelines: [
      "Moving a task from review back to in_progress or todo increments revision and notifies the explicit owner (when exposed) with reviewNote.",
      "Moving a task to done clears its explicit blocker and satisfies that prerequisite for downstream tasks.",
      "Exposed Agents and Reactors receive targeted owner and reviewer events. Markdown agent: links in updated blocker, outcome, or reviewNote text mention exposed Agents only, by percent-encoded title.",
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
    description: "Atomically claim a ready todo task for the calling Agent or Reactor and move it to in_progress.",
    guidelines: [
      "A ready todo task can be unassigned or already assigned to the caller.",
      "If the caller already owns the task in in_progress, the result has changed: false. Tasks owned by another actor or still blocked are rejected.",
    ],
    argsSchema: z.strictObject({}).describe("No parameters; the runtime supplies the caller's identity."),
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
    notified: z.array(notifiedRecipientSchema),
  }).describe("Deleted entity ID, task IDs whose dependencies or group membership changed, and notified recipients.")),
  resource: Board,
  tool: defineTool({
    id: builtin.name("tool.board_delete"),
    name: "board_delete",
    description: "Delete a task or a group from this Board.",
    guidelines: [
      "Deleting a task removes its ID from other tasks' blockedBy lists, reports affectedTaskIds, and notifies any exposed explicit owners whose tasks become ready.",
      "Deleting a group reassigns its tasks to moveTasksTo (or null/ungrouped when omitted).",
    ],
    argsSchema: z.strictObject({}).describe("No parameters."),
  }),
  targetSchema: boardDeleteTargetSchema,
  effect: "write",
  execution: "sequential",
});
