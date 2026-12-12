import type { ModelItem, SystemPrompt } from "@asterism-app/sdk/contracts";

/** Context budget policy shared by both Agent containers and diagnostic displays. */
export const COMPRESSION_KEEP_RECENT = 20_000;

/** Unknown windows have only the minimum reserve; automatic triggering still requires a known window. */
export function compressionReserve(window: number | null | undefined): number {
  return Math.max(16_384, Math.ceil((window ?? 0) * 0.15));
}

/** Character-based estimates are used only for selection and triggering; they are not persisted as provider-reported measurements. */
export function estimateItems(items: readonly ModelItem[]): number {
  return items.reduce((sum, item) => {
    const content = item.kind === "result" ? item.outcome.model : item.parts;
    return sum + 4 + Math.ceil(JSON.stringify(content).length / 4);
  }, 0);
}
export function estimateSystemTokens(system: SystemPrompt): number {
  return Math.ceil(system.blocks.reduce((size, block) => size + block.text.length, 0) / 4);
}

/** Automatic triggering is separate from the compression operation; an unknown window never triggers automatically. */
export function underContextPressure(tokens: number, window: number | null | undefined): boolean {
  return window != null && tokens > window - compressionReserve(window);
}

/** Oldest group needed to meet the recent-content budget, or -1 if the entire conversation fits. */
export function retentionStart<T>(groups: readonly T[], items: (group: T) => readonly ModelItem[]): number {
  let tokens = 0;
  for (let i = groups.length - 1; i >= 0; i--) {
    tokens += estimateItems(items(groups[i]!));
    if (tokens >= COMPRESSION_KEEP_RECENT) return i;
  }
  return -1;
}
