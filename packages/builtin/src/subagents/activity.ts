import { parseResourceCallText, parseTimedSource, type Json, type ModelLiveBlock, type ToolCallInput, type ToolInputDraft } from "@asterism-app/sdk/contracts";
import type { ActivityEntry, ProcessBlock, TaskSnapshot } from "./contract.ts";
import { parseWriteInput } from "../shared/write-input.ts";

/** A check describes the current activity, using a tool subject only when it matches that activity. */
export function currentActivity(task: Pick<TaskSnapshot, "status" | "output">): { activity: string; subject: string | null } | null {
  if (task.status.phase !== "running") return null;
  const { activity } = task.status;
  const tool = activity.startsWith("tool:") ? activity.slice(5) : null;
  const entry = tool ? task.output.activity.findLast(entry => entry.kind === "tool" && entry.name === tool) : null;
  return { activity, subject: entry?.kind === "tool" ? entry.subject : null };
}

/** Steering delivered when this many finalized blocks existed; it precedes the next request's output. */
export interface DeliveredSteer { at: number; text: string }
/** Context maintenance precedes the next request's output. */
export type RecordedMaintenance = { at: number } & Extract<ActivityEntry, { kind: "compression" | "shake" }>;

const previewLength = 120;
function oneLine(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > previewLength ? `${flat.slice(0, previewLength)}…` : flat;
}
/** First readable string in tool arguments, without assuming any tool's schema. */
function preview(value: Json | undefined, depth = 0): string | null {
  if (typeof value === "string") return value.trim() ? oneLine(value) : null;
  if (Array.isArray(value)) {
    const strings = value.filter((item): item is string => typeof item === "string");
    return strings.length ? oneLine(strings.join(", ")) : null;
  }
  if (value === null || typeof value !== "object" || depth > 1) return null;
  for (const child of Object.values(value)) {
    const found = preview(child, depth + 1);
    if (found) return found;
  }
  return null;
}
/** Summarize the selected operation and its input independently of the dispatch envelope. */
export function toolCall(name: string, input: ToolCallInput | null, draft: ToolInputDraft | null): { name: string; subject: string | null } {
  const args = input?.kind === "structured" ? input.value : null;
  if (name === "resource_call" && args && typeof args === "object" && !Array.isArray(args) && typeof args.tool === "string")
    return { name: args.tool, subject: preview(args.target ?? null) ?? preview(args.args) };
  const text = input?.kind === "freeform" ? input.text : draft?.kind === "freeform" ? draft.text : null;
  if (text === null) return { name, subject: preview(args) };
  const selection = name === "resource_call_text" ? parseResourceCallText(text) : null;
  if (selection?.tool === "write") {
    const write = parseWriteInput(selection.body);
    return { name: selection.tool, subject: preview(write?.path ?? write?.id ?? write?.content) };
  }
  if (name === "resource_script" || selection?.tool === "exec") {
    const source = parseTimedSource(selection?.body ?? text);
    return { name: selection?.tool ?? name, subject: "body" in source ? preview(source.body) : null };
  }
  return { name: selection?.tool ?? name, subject: preview(selection?.body ?? text) };
}

/**
 * Compact process log: thinking, text, and tool steps in response order, with delivered steering and context maintenance at their actual positions.
 * Text steps carry a one-line preview. Live blocks contribute steps that have not finalized.
 */
export function activityOf(
  blocks: readonly ProcessBlock[],
  live: readonly ModelLiveBlock[],
  steers: readonly DeliveredSteer[],
  maintenance: readonly RecordedMaintenance[] = [],
): ActivityEntry[] {
  const entries: ActivityEntry[] = [];
  let steer = 0, operation = 0;
  const deliver = (count: number) => {
    while (steer < steers.length && steers[steer]!.at <= count) entries.push({ kind: "steer", text: steers[steer++]!.text });
    while (operation < maintenance.length && maintenance[operation]!.at <= count) {
      const { kind, state } = maintenance[operation++]!;
      entries.push({ kind, state });
    }
  };
  // Blocks of one response finalize contiguously, but parallel tool calls finish out of ordinal order.
  const groups: ProcessBlock[][] = [];
  for (const block of blocks) {
    const group = groups.at(-1);
    if (group?.[0]!.responseId === block.responseId) group.push(block);
    else groups.push([block]);
  }
  let count = 0;
  const finalized = new Set<string>();
  for (const group of groups) {
    deliver(count);
    for (const block of [...group].sort((a, b) => a.ordinal - b.ordinal)) {
      finalized.add(`${block.responseId}:${block.ordinal}`);
      if (block.kind === "thinking") entries.push({ kind: "thinking", state: "done" });
      else if (block.kind === "text") { const text = oneLine(block.text); if (text) entries.push({ kind: "text", preview: text }); }
      else if (block.kind === "toolcall") entries.push({ kind: "tool", ...toolCall(block.name, block.input, block.draft),
        implementation: block.outcome?.implementation?.id ?? null, state: block.outcome?.kind ?? "cancelled" });
    }
    count += group.length;
  }
  deliver(count);
  for (const block of live) {
    if (finalized.has(`${block.responseId}:${block.ordinal}`)) continue;
    if (block.kind === "thinking") entries.push({ kind: "thinking", state: block.endedAt === null ? "running" : "done" });
    else if (block.kind === "text") { const text = oneLine(block.text); if (text) entries.push({ kind: "text", preview: text }); }
    else if (block.kind === "toolcall") entries.push({ kind: "tool", ...toolCall(block.name, block.input, block.draft),
      implementation: block.invocation?.implementation?.id ?? null, state: "running" });
  }
  deliver(Infinity);
  return entries;
}
