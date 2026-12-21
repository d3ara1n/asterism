import type { Json } from "@asterism-app/sdk/contracts";
import type { PluginStorageDeclaration } from "@asterism-app/sdk/runtime";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

/** Delegations and check results store steps under output; wait entries carry a short activity list directly. */
function migrateTask(value: Json): Json {
  const data = object(value);
  if (!data) return value;
  const status = object(data.status);
  const output = object(data.output);
  const activity = (output ?? data).activity;
  const next = { ...data };
  if (status?.phase === "running") {
    if (status.activity === "shaking") next.status = { ...status, activity: "pruning" };
    if (status.activity === "compressing") next.status = { ...status, activity: "compacting" };
  }
  if (!Array.isArray(activity)) return next;
  const steps = activity.map(item => {
    const step = object(item);
    if (step?.kind === "shake") return { ...step, kind: "pruning" };
    if (step?.kind === "compression") return { ...step, kind: "compaction" };
    return item;
  });
  if (output) next.output = { ...output, activity: steps };
  else next.activity = steps;
  return next;
}

/** Version 5 tool history. The original model-facing text is a historical observation, not task state. */
export function migrateSubagentOutcome(value: Json | undefined) {
  const outcome = object(value);
  const data = object(outcome?.data);
  if (!outcome || !data) return null;
  switch (object(outcome.implementation)?.id) {
    case "asterism.builtin/subagent.delegate-result":
    case "asterism.builtin/subagent.check-result":
    case "asterism.builtin/subagent.cancel-result":
      return { ...outcome, data: migrateTask(data) };
    case "asterism.builtin/subagent.wait-result":
    case "asterism.builtin/subagent-pool.list":
      return Array.isArray(data.tasks) ? { ...outcome, data: { ...data, tasks: data.tasks.map(migrateTask) } } : null;
    default: return null;
  }
}

export const delegationStorage = {
  kind: "records", id: "subagent-delegations", contracts: ["asterism.builtin/subagent.delegation"], version: 2,
  migrations: {
    1(_contract: string, data: Json): Json {
      const record = object(data);
      return record?.output ? { ...record, output: migrateTask(record.output) } : data;
    },
  },
} satisfies PluginStorageDeclaration;
