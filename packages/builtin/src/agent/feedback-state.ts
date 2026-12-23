import type { ErrorDetails } from "@asterism-app/sdk/contracts";
import type { ObjectExecutor, ObjectReader } from "@asterism-app/sdk/runtime";
import type { TaskResult, AgentFeedback, ConversationFeedback, MaintenanceActivity, MaintenanceOperation, MaintenanceOutcome, AgentActivity } from "./feedback.ts";

interface FeedbackState {
  lastTask?: { nodeId: string | null; result: TaskResult };
  manualThrough: string | null;
  /** Shared anchors retain occurrence order, including operations that write no record. */
  entries: readonly ConversationFeedback[];
  activity: AgentActivity | null;
}
const empty: FeedbackState = { manualThrough: null, entries: [], activity: null };

/** Feedback within the resource lifecycle; positions reference only existing nodes, and neither saving nor rewinding creates history records. */
export function createAgentFeedback(group?: string) {
  const anchor = (object: ObjectReader) => {
    const snapshot = object.session.snapshot();
    return group === undefined ? snapshot.position.nodeId
      : snapshot.records.index({ scope: "timeline", source: object.ref.id, group, edge: "last" })[0]?.id ?? null;
  };
  const states = new Map<string, FeedbackState>();
  let nextId = 0;
  return {
    get: (object: ObjectReader): FeedbackState => states.get(object.ref.id) ?? empty,
    /** A standalone operation can fail without changing the last conversational reply. */
    ended(object: ObjectReader, result: TaskResult) {
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, { ...previous, lastTask: { nodeId: anchor(object), result } });
    },
    result(object: ObjectReader) {
      const task = states.get(object.ref.id)?.lastTask;
      if (!task) return null;
      const snapshot = object.session.snapshot();
      if (task.nodeId && !snapshot.records.index({ scope: "timeline", edge: "last", ids: [task.nodeId] }).length) return null;
      return task.result;
    },
    /** Only a completed command moves an open reader. Automatic and intermediate checkpoints do not. */
    compacted(object: ObjectExecutor, through: string) {
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, { ...previous, manualThrough: through });
      object.invalidate();
    },
    activity(object: ObjectExecutor, activity: AgentActivity | null): void {
      const previous = states.get(object.ref.id) ?? empty;
      const before = previous.activity;
      if (before === activity || (before && activity && before.attempt === activity.attempt
        && before.max === activity.max && before.resumeAt === activity.resumeAt)) return;
      states.set(object.ref.id, { ...previous, activity });
      object.invalidate();
    },
    report(object: ObjectExecutor, value: AgentFeedback): void {
      const afterNodeId = anchor(object);
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, {
        ...previous,
        entries: [...previous.entries, { ...value, id: `feedback:${++nextId}`, afterNodeId }],
      });
      object.invalidate();
    },
    beginMaintenance(object: ObjectExecutor, operation: MaintenanceOperation) {
      const activity: MaintenanceActivity = { id: `maintenance:${++nextId}`, operation,
        afterNodeId: anchor(object), status: "running" };
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, { ...previous, entries: [...previous.entries, activity] });
      object.invalidate();
      return (status: MaintenanceOutcome, details?: ErrorDetails) => {
        const current = states.get(object.ref.id) ?? empty;
        const entries = current.entries.flatMap(value => value.id !== activity.id ? [value]
          : status === "completed" ? [] : [{ ...activity, status, ...(details ? { details } : {}) }]);
        states.set(object.ref.id, { ...current, entries });
        object.invalidate();
      };
    },
    delete: (id: string) => { states.delete(id); },
    clear: () => { states.clear(); },
  };
}
