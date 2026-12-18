import type { ModelItem } from "@asterism-app/sdk/contracts";
import type { CheckpointContent, AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import { estimateItems, compressionRange, type CompressionPlan } from "../agent/context-budget.ts";
import { applyShake, reviewResult } from "../agent/context-shake.ts";
import { summaryItem } from "../agent/context-projection.ts";
import { responseMessages } from "../agent/response-messages.ts";

interface MessageGroup {
  items: ModelItem[];
  /** Only completed tools have an identity in the run audit. */
  results?: ReadonlyMap<string, string>;
}

/** In-memory conversation state for a pool-hosted subagent run. */
export interface SubagentContextState {
  /** Atomic message groups since the latest compression: each input/context or response + tool results. */
  groups: MessageGroup[];
  checkpoint: CheckpointContent | null;
  nativeTokens: number;
  /** Latest provider-reported input token count and how many groups preceded that request's response. */
  anchor: { input: number; afterGroupCount: number } | null;
}

export function appendSubagentResponse(state: SubagentContextState, blocks: readonly AgentResponseBlock[], submitted: ReadonlySet<string>) {
  const items = responseMessages(blocks, submitted);
  if (!items.length) return;
  const results = new Map<string, string>();
  for (const block of blocks) {
    if (block.kind === "toolcall" && block.outcome && !block.phantom)
      results.set(block.callId, `${block.responseId}:${block.ordinal}`);
  }
  state.groups.push({ items, results });
}

export function activeSubagentMessages(state: Pick<SubagentContextState, "groups" | "checkpoint">, targets?: Set<string>): ModelItem[] {
  const messages = state.checkpoint?.kind === "summary" ? [summaryItem(state.checkpoint.text)] : [];
  for (const { items, results } of state.groups) {
    for (const item of items) {
      const id = item.kind === "result" && results?.get(item.callId);
      messages.push(targets && id && item.kind === "result" ? reviewResult(item, id, targets) : item);
    }
  }
  return messages;
}

export function shakeSubagentContext(state: SubagentContextState, reasons: Record<string, string>) {
  if (!Object.keys(reasons).length) return;
  for (const group of state.groups) {
    const { results } = group;
    if (!results?.size) continue;
    group.items = applyShake(group.items, callId => {
      const id = results.get(callId);
      return id ? reasons[id] : undefined;
    });
    group.results = new Map([...results].filter(([, id]) => !Object.hasOwn(reasons, id)));
  }
  state.anchor = null;
}

/** Reported input already includes cached tokens and system/tools; add only groups appended after that request started. */
export function estimateSubagentContext(state: SubagentContextState, systemTokens: number): number {
  if (state.anchor !== null) {
    return state.anchor.input + estimateItems(state.groups.slice(state.anchor.afterGroupCount).flatMap(group => group.items));
  }
  return systemTokens + state.nativeTokens + estimateItems(activeSubagentMessages(state));
}

/**
 * Select the oldest prefix to summarize while keeping recent atomic groups verbatim.
 * When the first group alone pushes total tokens across the recent-retention budget (for example, an oversized background context),
 * cut at index 1 so the remaining recent input/output stays verbatim.
 */
export function planSubagentCompression({ groups }: Pick<SubagentContextState, "groups">, capacity?: number): CompressionPlan<number> | null {
  const range = compressionRange(groups, capacity);
  if (!range) return null;
  for (let cut = Math.max(range.desired, 1); cut > 0; cut--) {
    if (!groups[cut]!.items.some(item => item.kind === "input" || item.kind === "output")) continue;
    return { keptFrom: cut, replace: cut, read: range.read };
  }
  return null;
}
