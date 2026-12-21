import { parseResourceCallText, parseTimedSource, type Json, type ModelLiveBlock, type ToolCallInput, type ToolInputDraft } from "@asterism-app/sdk/contracts";
import type { TimelineEntry, ExecutionEntry } from "@asterism-app/builtin-api/contracts";
import type { ActivityEntry, TaskSnapshot } from "./contract.ts";
import { parseWriteInput } from "../shared/write-input.ts";

/** A check describes the current activity, using a tool subject only when it matches that activity. */
export function currentActivity(task: Pick<TaskSnapshot, "status" | "output">): { activity: string; subject: string | null } | null {
  if (task.status.phase !== "running") return null;
  const { activity } = task.status;
  const tool = activity.startsWith("tool:") ? activity.slice(5) : null;
  const entry = tool ? task.output.activity.findLast(entry => entry.kind === "tool" && entry.name === tool) : null;
  return { activity, subject: entry?.kind === "tool" ? entry.subject : null };
}

/** Only ongoing and unsuccessful maintenance lack a timeline record. */
export type MaintenanceActivity = { at: number } & Extract<ActivityEntry, { kind: "compression" | "pruning" }>;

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
    return { name: selection.tool, subject: preview(write?.path ?? write?.id ?? write?.content ?? selection.body) };
  }
  if (name === "resource_script" || selection?.tool === "exec") {
    const source = parseTimedSource(selection?.body ?? text);
    return { name: selection?.tool ?? name, subject: preview("body" in source ? source.body : selection?.body ?? text) };
  }
  return { name: selection?.tool ?? name, subject: preview(selection?.body ?? text) };
}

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
      entries.push({ kind: entry.kind === "checkpoint" ? "compression" : "pruning", state: "done" });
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
        else entries.push({ kind: "tool", ...toolCall(block.name, block.input, block.draft),
          implementation: block.outcome?.implementation?.id ?? block.invocation?.implementation?.id ?? null,
          state: block.outcome?.kind ?? (!submitted ? "cancelled" : running ? "running" : "unknown") });
      }
    }
  }
  for (const block of live) {
    if (finalized.has(`${block.responseId}:${block.ordinal}`)) continue;
    if (block.kind === "thinking") entries.push({ kind: "thinking", state: block.endedAt === null ? "running" : "done" });
    else if (block.kind === "text") { const text = oneLine(block.text); if (text) entries.push({ kind: "text", preview: text }); }
    else if (block.kind === "toolcall") entries.push({ kind: "tool", ...toolCall(block.name, block.input, block.draft),
      implementation: block.invocation?.implementation?.id ?? null, state: "running" });
  }
  return entries;
}
