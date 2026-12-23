import type { ModelItem, ToolOutcome } from "@asterism-app/sdk/contracts";
import { escapeAttribute, escapeText } from "./input-message.ts";

export interface PruningTarget { id: string; sequence: number }
const toolRef = (sequence: number) => `T${sequence}`;
const marker = (id: string) => `<tool-record id="${id}"/>`;

/** Estimate only the text added to existing results. No markers means there is nothing to review. */
export function estimatePruningMarkers(results: Iterable<PruningTarget>): number {
  let characters = 0;
  for (const result of results) characters += marker(toolRef(result.sequence)).length + 1;
  return Math.ceil(characters / 4);
}

/** References retain the container's numbering, but eligibility belongs to this review alone. */
export function reviewResult(item: Extract<ModelItem, { kind: "result" }>, result: PruningTarget, targets: Map<string, string>): ModelItem {
  const id = toolRef(result.sequence);
  targets.set(id, result.id);
  return { ...item, outcome: { ...item.outcome, model: [{ kind: "text", text: marker(id) }, ...item.outcome.model] } };
}

export function parsePruning(text: string, targets: ReadonlyMap<string, string>): Record<string, string> {
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected a JSON object of removal reasons.");
  return Object.fromEntries(Object.entries(data).map(([id, reason]) => {
    const resultId = targets.get(id);
    if (resultId === undefined) throw new Error(`Ineligible context pruning target: ${id}`);
    if (typeof reason !== "string" || !reason.trim()) throw new Error(`Expected a removal reason for ${id}.`);
    return [resultId, reason.trim()];
  }));
}

export function removedToolCall(name: string, outcome: ToolOutcome["kind"], reason: string): string {
  return `<removed-tool-call name="${escapeAttribute(name)}" outcome="${outcome}">${escapeText(reason)}</removed-tool-call>`;
}

/** Provider call IDs pair items only within one response. */
export function applyPruning(items: ModelItem[], replacements: ReadonlyMap<string, string>): ModelItem[] {
  if (!replacements.size) return items;
  return items.filter(item => item.kind !== "result" || !replacements.has(item.callId)).map(item => {
    if (item.kind !== "output") return item;
    return { ...item, parts: item.parts.map(part => {
      const text = part.kind === "toolcall" && replacements.get(part.callId);
      return text ? { kind: "text" as const, text, continuation: null } : part;
    }) };
  });
}
