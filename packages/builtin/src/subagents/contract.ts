import { z } from "zod";
import {
  defineCall, defineChannel, defineCreation, defineImplementation, defineOperationRecord, defineTool,
  modelExpressionSchema, modelUsageSchema, modelBlockSchema, thinkingSchema, type ToolInput, type Json,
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
  name: z.string().optional().describe("A simple task name."),
  task: z.string().min(1).describe("The work and the requested report. The task conversation receives only task and context, so every requirement and constraint appears in one of them."),
  context: z.string().optional().describe("Background material for the task, such as prior findings, selected code, or file lists; delivered separately from the instructions."),
}).describe("An Agent role and explicit task material.");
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
  z.strictObject({ kind: z.literal("compression"), state: z.enum(["running", "done", "failed", "cancelled"]) }),
  z.strictObject({ kind: z.literal("shake"), state: z.enum(["running", "done", "failed", "cancelled"]) }),
]);
export const outputSchema = z.strictObject({
  result: z.string().nullable(), usage: usageSchema,
  activity: z.array(activityEntrySchema).describe("Thinking, text, tool, context shake and compression steps in order, with delivered steering at its position."),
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
export const PoolView = builtin.data("subagent-pool.card", z.strictObject({ tasks: z.array(summarySchema) }));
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
  "Submit an independent task and return its ID immediately. The task runs asynchronously with the selected Agent role's instructions and budget.",
  [
    "Use the returned ID to check, wait for, steer, or cancel the task.",
    "Several delegations run concurrently; the pool executes up to four at once and queues the rest.",
    "subagent_wait blocks until selected tasks end; subagent_check then returns each report.",
  ],
  z.null().describe("Submit to this pool."), delegateSchema, snapshotSchema, "write");
export const Check = define("check",
  "Return an instant snapshot of one task without waiting: queued, running with its current activity and usage so far, or finished with its outcome, report, and usage. Reading does not consume the result; a finished task returns the same report on every read, including after history navigation and restart.",
  [
    "A running status, or the same activity across consecutive checks, means the task is still working.",
  ],
  taskTargetSchema, empty, snapshotSchema, "read");
export const Wait = define("wait",
  "Block until all selected tasks end, then return each task's status and outcome. A failed task does not fail the wait. Cancelling the wait leaves the tasks running.",
  [
    "Reports are returned by subagent_check after the wait.",
  ],
  z.strictObject({ ids: z.array(taskIdInputSchema).min(1) }).describe('Select tasks to wait for by ID.'), empty,
  z.strictObject({ tasks: z.array(waitEntrySchema) }).describe("Status, recent process steps, and usage for each selected task."), "read");
export const Steer = define("steer",
  "Append instructions or background to a queued or running task. The task receives its whole input queue at the next request boundary and keeps its progress. Steering that arrives after the final response began is returned as undelivered with the result.",
  [
    "Steering carries a concrete change to the task's requirements. A running status or consecutive checks without a report show that the task is still working, not that its direction is wrong.",
  ],
  taskTargetSchema, z.strictObject({ message: z.string().min(1).describe("The concrete correction or additional requirement.") }).describe("Material for the task's input queue."),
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
  scope: "object", input: z.strictObject({}), output: z.array(summarySchema),
});
export const processFrameSchema = z.strictObject({
  task: snapshotSchema.nullable(),
  queued: z.array(z.string()),
  error: z.string().nullable(),
});
export const ReadSubagentTask = defineCall(builtin.name("subagent.task"), {
  scope: "object", input: z.strictObject({ id: taskIdSchema }), output: processFrameSchema,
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
export type ProcessBlock = z.infer<typeof modelBlockSchema>;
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
