import type { ErrorDetails } from "@asterism-app/sdk/contracts";
import type { ObjectExecutor, ObjectReader } from "@asterism-app/sdk/runtime";
import type { AgentFeedback, InlineFeedback, MaintenanceActivity, MaintenanceOperation, AgentActivity } from "./feedback.ts";

type FeedbackState = { manualThrough: string | null; inline: readonly InlineFeedback[]; maintenance: readonly MaintenanceActivity[]; activity: AgentActivity | null };
const empty: FeedbackState = { manualThrough: null, inline: [], maintenance: [], activity: null };

/** Feedback within the resource lifecycle; positions reference only existing nodes, and neither saving nor rewinding creates history records. */
export function createAgentFeedback() {
  const states = new Map<string, FeedbackState>();
  let nextId = 0;
  return {
    get: (object: ObjectReader): FeedbackState => states.get(object.ref.id) ?? empty,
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
      const afterNodeId = object.session.snapshot().position.nodeId;
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, {
        ...previous,
        inline: [...previous.inline, { ...value, id: `feedback:${++nextId}`, afterNodeId }],
      });
      object.invalidate();
    },
    beginMaintenance(object: ObjectExecutor, operation: MaintenanceOperation) {
      const activity: MaintenanceActivity = { id: `maintenance:${++nextId}`, operation,
        afterNodeId: object.session.snapshot().position.nodeId, status: "running" };
      const previous = states.get(object.ref.id) ?? empty;
      states.set(object.ref.id, { ...previous, maintenance: [...previous.maintenance, activity] });
      object.invalidate();
      return (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => {
        const current = states.get(object.ref.id) ?? empty;
        const maintenance = current.maintenance.flatMap(value => value.id !== activity.id ? [value]
          : status === "completed" ? [] : [{ ...value, status, ...(details ? { details } : {}) }]);
        states.set(object.ref.id, { ...current, maintenance });
        object.invalidate();
      };
    },
    delete: (id: string) => { states.delete(id); },
    clear: () => { states.clear(); },
  };
}
