import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { TimelineEntry, ExecutionEntry } from "@asterism-app/builtin-api/contracts";
import type { ActivityEntry, TaskSnapshot } from "./contract.ts";
import { oneLine, summarizeToolCall } from "../shared/tool-summary.ts";

/** A check describes the current activity, using a tool subject only when it matches that activity. */
export function currentActivity(task: Pick<TaskSnapshot, "status" | "output">): { activity: string; subject: string | null } | null {
  if (task.status.phase !== "running") return null;
  const { activity } = task.status;
  const tool = activity.startsWith("tool:") ? activity.slice(5) : null;
  const entry = tool ? task.output.activity.findLast(entry => entry.kind === "tool" && entry.name === tool) : null;
  return { activity, subject: entry?.kind === "tool" ? entry.subject : null };
}

/** Only ongoing and unsuccessful maintenance lack a timeline record. */
export type MaintenanceActivity = { at: number } & Extract<ActivityEntry, { kind: "compaction" | "pruning" }>;

/** Project recorded facts once; transient maintenance occupies the gap before the next entry. */
export function activityOf(history: readonly TimelineEntry[], live: readonly ModelLiveBlock[],
  maintenance: readonly MaintenanceActivity[], running: boolean): ActivityEntry[] {
  const entries: ActivityEntry[] = [];
  const finalized = new Set<string>();
  let operation = 0;
  for (let i = 0; i <= history.length;) {
    while (operation < maintenance.length && maintenance[operation]!.at <= i) {
      const { kind, state } = maintenance[operation++]!;
      entries.push({ kind, state });
    }
    const entry = history[i++];
    if (!entry) break;
    if (entry.kind === "input" && !entry.data.startsTurn) {
      for (const part of entry.data.parts) if (part.kind === "text") entries.push({ kind: "steer", text: part.text });
    } else if (entry.kind === "checkpoint" || entry.kind === "pruning") {
      entries.push({ kind: entry.kind === "checkpoint" ? "compaction" : "pruning", state: "done" });
    } else if (entry.kind === "execution") {
      const response: ExecutionEntry[] = [entry];
      while (i < history.length) {
        const next = history[i]!;
        if (next.kind !== "execution" || next.block.responseId !== entry.block.responseId) break;
        response.push(next); i++;
      }
      for (const { block, submitted } of response.sort((a, b) => a.block.ordinal - b.block.ordinal)) {
        finalized.add(`${block.responseId}:${block.ordinal}`);
        if (block.kind === "thinking") entries.push({ kind: "thinking", state: "done" });
        else if (block.kind === "text") { const text = oneLine(block.text); if (text) entries.push({ kind: "text", preview: text }); }
        else entries.push({ kind: "tool", ...summarizeToolCall(block.name, block.input, block.draft),
          implementation: block.outcome?.implementation?.id ?? block.invocation?.implementation?.id ?? null,
          state: block.outcome?.kind ?? (!submitted ? "cancelled" : running ? "running" : "unknown") });
      }
    }
  }
  for (const block of live) {
    if (finalized.has(`${block.responseId}:${block.ordinal}`)) continue;
    if (block.kind === "thinking") entries.push({ kind: "thinking", state: block.endedAt === null ? "running" : "done" });
    else if (block.kind === "text") { const text = oneLine(block.text); if (text) entries.push({ kind: "text", preview: text }); }
    else if (block.kind === "toolcall") entries.push({ kind: "tool", ...summarizeToolCall(block.name, block.input, block.draft),
      implementation: block.invocation?.implementation?.id ?? null, state: "running" });
  }
  return entries;
}
