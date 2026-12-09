import type { ModelItem } from "@asterism-app/sdk/contracts";
import { COMPRESSION_KEEP_RECENT, estimateItems } from "../agent/compression.ts";
import { summaryItem } from "../agent/context-projection.ts";

/** In-memory conversation state for a pool-hosted subagent run. */
export interface SubagentContextState {
  /** Atomic message groups since the latest compression: each input/context or response + tool results. */
  groups: ModelItem[][];
  summary: string | null;
  /** Latest provider-reported input token count and how many groups preceded that request's response. */
  anchor: { input: number; afterGroupCount: number } | null;
}

export interface SubagentCompressionPlan {
  keptFrom: number;
  messages: ModelItem[];
  previousSummary?: string;
}

export function activeSubagentMessages(state: Pick<SubagentContextState, "groups" | "summary">): ModelItem[] {
  return [...(state.summary === null ? [] : [summaryItem(state.summary)]), ...state.groups.flat()];
}

/** Reported input already includes cached tokens and system/tools; add only groups appended after that request started. */
export function estimateSubagentContext(state: SubagentContextState, systemTokens: number): number {
  if (state.anchor !== null) {
    return state.anchor.input + estimateItems(state.groups.slice(state.anchor.afterGroupCount).flat());
  }
  return systemTokens + estimateItems(activeSubagentMessages(state));
}

/**
 * Select the oldest prefix to summarize while keeping recent atomic groups verbatim.
 * When the first group alone pushes total tokens across the recent-retention budget (for example, an oversized background context),
 * cut at index 1 so the remaining recent input/output stays verbatim.
 */
export function planSubagentCompression(state: Pick<SubagentContextState, "groups" | "summary">): SubagentCompressionPlan | null {
  const { groups, summary } = state;
  if (groups.length < 2) return null;
  let tokens = 0, desired = groups.length - 1;
  for (; desired >= 0; desired--) {
    tokens += estimateItems(groups[desired]!);
    if (tokens >= COMPRESSION_KEEP_RECENT) break;
  }
  if (desired < 0) return null;
  const start = desired === 0 ? 1 : desired;
  for (let cut = start; cut > 0; cut--) {
    if (!groups[cut]!.some(item => item.kind === "input" || item.kind === "output")) continue;
    return {
      keptFrom: cut,
      messages: groups.slice(0, cut).flat(),
      ...(summary !== null ? { previousSummary: summary } : {}),
    };
  }
  return null;
}
