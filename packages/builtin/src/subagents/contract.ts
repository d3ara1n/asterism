import { z } from "zod";
import {
  defineCall, defineChannel, defineCreation, defineImplementation, defineOperationRecord, defineTool,
  modelExpressionSchema, modelUsageSchema, thinkingSchema, type ToolInput, type Json,
} from "@asterism-app/sdk/contracts";
import { builtin, configurationIdSchema, List } from "@asterism-app/builtin-api/contracts";
import { definePrefixedLocation } from "../shared/reference-location.ts";

export const SubagentPool = builtin.resource("subagent-pool", z.strictObject({}));
export const subagentParallelism = 4;
export const createPoolSchema = z.strictObject({ title: z.string().trim().min(1).max(160).optional() })
  .describe("Create a shared pool of asynchronous subagents. Resources linked to the pool supply their access.");
export const CreateSubagentPool = defineCreation(SubagentPool, {
  id: builtin.name("subagent-pool.create"),
  schema: createPoolSchema,
});
export const taskIdSchema = z.string().regex(/^sub-[1-9]\d*$/u).describe("A task ID returned by this pool.");
export const taskIdInputSchema = z.string().trim().regex(/^(?:tasks\/)?sub-[1-9]\d*$/u)
  .describe("A task ID returned by this pool (for example \"sub-1\", or \"tasks/sub-1\" from a resource reference).");
const subagentTasksLocation = definePrefixedLocation("tasks", id => taskIdSchema.safeParse(id).success);
export const subagentTaskLocation = subagentTasksLocation.format;
/** Parse a Subagent Pool reference location (`tasks/sub-<n>` or bare `sub-<n>`) into its task ID. */
export const parseSubagentTaskLocation = subagentTasksLocation.parse;
export const normalizeSubagentTaskId = subagentTasksLocation.normalize;
export const modelOverrideSchema = z.strictObject({
  model: modelExpressionSchema.describe("Model as provider/model."),
  thinking: thinkingSchema.nullable().describe("Thinking level for this model. Null uses the provider default."),
}).describe("Model and thinking level replacing the Agent role's model selection.");
export const delegateSchema = z.strictObject({
  role: configurationIdSchema.describe("Target Agent role ID from list_agent. Availability is checked when the task is submitted; later visibility changes do not revoke the selection. Missing and unavailable target roles have the same selection error. The caller's delegates allowlist further determines which roles it can delegate to."),
  model: modelOverrideSchema.optional().describe("Optional model selection override. Other settings come from the Agent role."),
  name: z.string().optional().describe("Optional short display name for the task (not used for lookup)."),
  task: z.string().min(1).describe("Self-contained task instructions: the goal, scope, constraints, and requested report. Delivered as the task's primary input after context."),
  context: z.string().optional().describe("Background material needed for the task to run without the caller's conversation, such as prior decisions, findings, relevant file paths, symbols, or excerpts. Delivered before task as separate background context."),
}).describe("An Agent role and self-contained task material.");
export const usageSchema = modelUsageSchema.extend({
  model: z.string().nullable(), requests: z.number().int().nonnegative(), elapsedMs: z.number().nonnegative(),
});
export const finishedSchema = z.strictObject({
  phase: z.literal("finished"),
  outcome: z.enum(["succeeded", "partial", "failed", "cancelled"]),
  code: z.string().nullable(), message: z.string().nullable(),
});
export const statusSchema = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("queued") }),
  z.strictObject({ phase: z.literal("running"), activity: z.string() }),
  finishedSchema,
]);
const toolStateSchema = z.enum(["running", "succeeded", "partial", "rejected", "failed", "cancelled", "unknown"]);
export const activityEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("thinking"), state: z.enum(["running", "done"]) }),
  z.strictObject({ kind: z.literal("text"), preview: z.string() }),
  z.strictObject({ kind: z.literal("tool"), name: z.string(), implementation: z.string().nullable(), subject: z.string().nullable(), state: toolStateSchema }),
  z.strictObject({ kind: z.literal("steer"), text: z.string() }),
  z.strictObject({ kind: z.literal("compaction"), state: z.enum(["running", "done", "failed", "cancelled"]) }),
  z.strictObject({ kind: z.literal("pruning"), state: z.enum(["running", "done", "failed", "cancelled"]) }),
]);
export const outputSchema = z.strictObject({
  result: z.string().nullable(), usage: usageSchema,
  activity: z.array(activityEntrySchema).describe("Thinking, text, tool, context pruning and compaction steps in order, with delivered steering at its position."),
  undelivered: z.array(z.string()).describe("Steering messages queued but not delivered before the task ended."),
});
export const delegationInputSchema = z.strictObject({
  id: taskIdSchema, name: z.string().optional(), runId: z.string(), role: z.string(), model: modelOverrideSchema.nullable(),
  task: z.string(), context: z.string().nullable(),
  submittedBy: z.strictObject({ id: z.string(), title: z.string() }),
});
export const completionSchema = z.strictObject({ status: finishedSchema, output: outputSchema, finishedAt: z.string() });
export const Delegation = defineOperationRecord(builtin.name("subagent.delegation"), {
  preview: "primary",
  input: delegationInputSchema, output: completionSchema,
});
export const snapshotSchema = z.strictObject({
  input: delegationInputSchema, status: statusSchema, output: outputSchema,
  createdAt: z.string(), finishedAt: z.string().nullable(),
}).describe("Task identity and input, current status, report, and measured usage.");
export const summarySchema = snapshotSchema.omit({ input: true, output: true }).extend({
  id: taskIdSchema, name: delegationInputSchema.shape.name, role: z.string(), task: z.string(), usage: usageSchema,
});
export const recentActivity = 8;
export const waitEntrySchema = summarySchema.extend({
  activity: z.array(activityEntrySchema).max(recentActivity).describe("Most recent process steps."),
  steps: z.number().int().nonnegative().describe("Total process steps, including earlier ones not listed."),
});
/** The card and reference picker display phase or outcome, never live activity or measurements. */
const taskRowSchema = summarySchema.pick({ id: true, name: true, role: true, task: true }).extend({
  state: z.union([z.literal("queued"), z.literal("running"), finishedSchema.shape.outcome]),
});
export type TaskRow = z.infer<typeof taskRowSchema>;
export const PoolView = builtin.data("subagent-pool.card", z.strictObject({ tasks: z.array(taskRowSchema) }));
export const PoolList = defineImplementation({
  ...builtin.data("subagent-pool.list", z.strictObject({ tasks: z.array(summarySchema), truncated: z.boolean() })
    .describe("Task summaries on this pool's current timeline, including queued, running, and finished tasks.")),
  resource: SubagentPool, tool: List, targetSchema: z.null().describe("List the tasks in this pool."),
  effect: "read", execution: "parallel",
});

const taskTargetSchema = z.strictObject({ id: taskIdInputSchema }).describe('Select one task by ID.');
const empty = z.strictObject({}).describe("No operation parameters.");
const define = <T extends ToolInput, A extends ToolInput, D extends Json>(
  name: string, description: string, guidelines: string[], target: z.ZodType<T>, args: z.ZodType<A>, result: z.ZodType<D>, effect: "read" | "write",
) => defineImplementation({
  ...builtin.data(`subagent.${name}-result`, result), resource: SubagentPool,
  tool: defineTool({ id: builtin.name(`tool.subagent_${name}`), name: `subagent_${name}`, description, guidelines, argsSchema: args }),
  targetSchema: target, effect, execution: "parallel",
});
export const Delegate = define("delegate",
  "Submit an independent asynchronous task to this Pool and return its task ID immediately.",
  [
    "The task receives only task and context at startup (plus its role instructions, Pool links, and any later subagent_steer messages). task carries the goal, scope, constraints, and requested report; context carries background needed without the caller's conversation and is delivered ahead of task.",
    "The returned task ID identifies the task for subagent_wait, subagent_check, subagent_steer, and subagent_cancel. subagent_wait waits for selected tasks to finish; subagent_check returns each report.",
    "Multiple delegations run concurrently: the Pool executes up to four tasks at once and queues the rest, each bounded by the selected role's request and duration budget.",
  ],
  z.null().describe("Submit to this pool."), delegateSchema, snapshotSchema, "write");
export const Check = define("check",
  "Return an instant snapshot of one task without waiting: current activity and usage while running, or outcome, report, usage, and undelivered steering once finished.",
  [
    "Reading does not consume the result; a finished task returns the same outcome, report, usage, and undelivered steering on every read, including after history navigation and restart.",
    "A running status, or unchanged activity across consecutive checks, means the task is still working; subagent_wait blocks until selected tasks finish.",
    "The returned runId identifies the task's diagnostic audit file described in resource_inspect.",
  ],
  taskTargetSchema, empty, snapshotSchema, "read");
export const Wait = define("wait",
  "Block until all selected tasks end, then return each task's status and outcome.",
  [
    "The model result contains each task's status and outcome without its report; subagent_check returns the report, usage, and any undelivered steering.",
    "A failed task does not fail the wait. Cancelling the wait leaves the tasks running.",
  ],
  z.strictObject({ ids: z.array(taskIdInputSchema).min(1) }).describe('Select tasks to wait for by ID.'), empty,
  z.strictObject({ tasks: z.array(waitEntrySchema) }).describe("Status, recent process steps, and usage for each selected task."), "read");
export const Steer = define("steer",
  "Append follow-up instructions, corrections, or additional context to a queued or running task without restarting it.",
  [
    "Queued steering messages are delivered together at the task's next request boundary while keeping the task's progress.",
    "Steering carries a concrete update (changed requirements, corrections, or missing context). A running status or unchanged activity across checks indicates ongoing work rather than a stall.",
    "Steering accepted after the final response began is returned in undelivered by subagent_check. Finished or cancelled tasks reject steering.",
  ],
  taskTargetSchema, z.strictObject({ message: z.string().min(1).describe("Follow-up instructions, corrections, or additional context to append to the task's input queue.") }).describe("Material for the task's input queue."),
  z.strictObject({ id: taskIdSchema, accepted: z.literal(true) }).describe("Confirmation that the material entered this task's input queue."), "write");
export const Cancel = define("cancel",
  "Cancel a task in this shared pool.",
  [
    "A queued or running task is stopped; the call waits for its execution to end.",
    "Its outcome becomes cancelled with the recorded reason; output produced so far remains available through subagent_check.",
    "A finished task is returned unchanged.",
  ],
  taskTargetSchema, z.strictObject({ reason: z.string().optional().describe("Why the task is no longer needed; recorded with its outcome.") }).describe("Optional reason for cancellation."),
  summarySchema.describe("Final task state."), "write");
export const CancelSubagent = defineCall(builtin.name("subagent.cancel"), {
  scope: "object", input: z.strictObject({ id: taskIdSchema }), output: z.null(),
});
export const SteerSubagent = defineCall(builtin.name("subagent.steer"), {
  scope: "object", input: z.strictObject({ id: taskIdSchema, message: z.string().min(1) }), output: z.null(),
});
export const ListSubagentReferenceItems = defineCall(builtin.name("subagent.reference-items"), {
  scope: "object", input: z.strictObject({}), output: z.array(taskRowSchema),
});
export const ReadSubagentTaskName = defineCall(builtin.name("subagent.task-name"), {
  scope: "object", input: z.strictObject({ id: taskIdSchema }), output: z.string().nullable(),
});
export type DelegateInput = z.infer<typeof delegateSchema>;
export type ModelOverride = z.infer<typeof modelOverrideSchema>;
export type DelegationInput = z.infer<typeof delegationInputSchema>;
export type TaskSnapshot = z.infer<typeof snapshotSchema>;
export type TaskSummary = z.infer<typeof summarySchema>;
export type WaitEntry = z.infer<typeof waitEntrySchema>;
export type ActivityEntry = z.infer<typeof activityEntrySchema>;
export type TaskOutput = z.infer<typeof outputSchema>;
export type TaskCompletion = z.infer<typeof completionSchema>;
export type FinishedStatus = z.infer<typeof finishedSchema>;
/** One task as observed now: its snapshot with the live activity log, and steering still waiting in its input queue. */
export type ProcessFrame = { task: TaskSnapshot | null; queued: string[]; error: string | null };
export const PoolChannel = defineChannel<{ id: string | null }, ProcessFrame>(builtin.name("subagent-pool.process"));

export function summary(task: TaskSnapshot): TaskSummary {
  const { id, name, role } = task.input, preview = task.input.task.split("\n")[0]!;
  return { id, ...(name === undefined ? {} : { name }), role, task: preview.length > 160 ? `${preview.slice(0, 160)}…` : preview, status: task.status,
    usage: task.output.usage, createdAt: task.createdAt, finishedAt: task.finishedAt };
}
export function emptyOutput(): TaskOutput {
  return { result: null, activity: [], undelivered: [], usage: { model: null, requests: 0, elapsedMs: 0,
    input: null, output: null, total: null, reasoning: null, cacheRead: null, cacheWrite: null } };
}
export function ended(outcome: FinishedStatus["outcome"], code: string | null = null, message: string | null = null): FinishedStatus {
  return { phase: "finished", outcome, code, message };
}
