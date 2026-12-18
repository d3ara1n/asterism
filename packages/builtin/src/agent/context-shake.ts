import type { ModelItem } from "@asterism-app/sdk/contracts";
import { escapeAttribute, escapeText } from "./input-message.ts";

const marker = (id: string) => `<tool-record id="${escapeAttribute(id)}"/>`;

/** Estimate only the text added to existing results. No markers means there is nothing to review. */
export function estimateShakeMarkers(ids: Iterable<string>): number {
  let characters = 0;
  for (const id of ids) characters += marker(id).length + 1;
  return Math.ceil(characters / 4);
}

/** Only result IDs included in this particular review are valid removal targets. */
export function reviewResult(item: Extract<ModelItem, { kind: "result" }>, id: string, targets: Set<string>): ModelItem {
  targets.add(id);
  return { ...item, outcome: { ...item.outcome, model: [{ kind: "text", text: marker(id) }, ...item.outcome.model] } };
}

export function parseShake(text: string, targets: ReadonlySet<string>): Record<string, string> {
  const data: unknown = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Expected a JSON object of removal reasons.");
  return Object.fromEntries(Object.entries(data).map(([id, reason]) => {
    if (!targets.has(id)) throw new Error(`Ineligible context shake target: ${id}`);
    if (typeof reason !== "string" || !reason.trim()) throw new Error(`Expected a removal reason for ${id}.`);
    return [id, reason.trim()];
  }));
}

/** Provider call IDs pair items only within one response. The container supplies each result's durable or run-local identity. */
export function applyShake(items: ModelItem[], reasonFor: (callId: string) => string | undefined): ModelItem[] {
  const replacements = new Map<string, string>();
  for (const item of items) {
    if (item.kind !== "result") continue;
    const reason = reasonFor(item.callId);
    if (reason) replacements.set(item.callId,
      `<removed-tool-call name="${escapeAttribute(item.name)}" outcome="${item.outcome.kind}">${escapeText(reason)}</removed-tool-call>`);
  }
  if (!replacements.size) return items;
  return items.filter(item => item.kind !== "result" || !replacements.has(item.callId)).map(item => {
    if (item.kind !== "output") return item;
    return { ...item, parts: item.parts.map(part => {
      const text = part.kind === "toolcall" && replacements.get(part.callId);
      return text ? { kind: "text" as const, text, continuation: null } : part;
    }) };
  });
}
