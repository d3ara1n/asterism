import type { ModelItem, ModelToolDeclaration, NativeCheckpoint, SystemPrompt } from "@asterism-app/sdk/contracts";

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
export function estimateSystemTokens(system: SystemPrompt, tools: readonly ModelToolDeclaration[]): number {
  return Math.ceil(system.blocks.reduce((size, block) => size + block.text.length, tools.length ? JSON.stringify(tools).length : 0) / 4);
}

/** Opaque payload size on the wire does not measure its contribution to model input. */
export function estimateNativeTokens(checkpoint: NativeCheckpoint, output: number | null | undefined): number {
  return output ?? Math.ceil((checkpoint.text?.length ?? 0) / 4);
}

/** Automatic triggering is separate from the compression operation; an unknown window never triggers automatically. */
export function underContextPressure(tokens: number, window: number | null | undefined): boolean {
  if (window == null) return false;
  const threshold = window - compressionReserve(window);
  if (threshold <= 0) throw new Error("The model context window must exceed the context maintenance reserve.");
  return tokens > threshold;
}

export interface CompressionPlan {
  keptFrom: string;
  /** Group counts before request transforms. Native compaction replaces exactly what it reads. */
  replace: number;
  read: number;
}

/** Limit the review to complete groups, then retain recent groups for continuity between segments. */
export function compressionRange(groups: readonly { items: ModelItem[] }[], capacity?: number) {
  let read = 0;
  let remaining = capacity ?? Infinity;
  for (const group of groups) {
    remaining -= estimateItems(group.items);
    if (remaining < 0) break;
    read++;
  }
  if (!read || groups.length < 2) return null;
  let tokens = 0;
  for (let i = read - 1; i >= 0; i--) {
    tokens += estimateItems(groups[i]!.items);
    if (tokens >= COMPRESSION_KEEP_RECENT && i > 0) return { read, desired: i };
  }
  // Aim for the smallest advance when the overlap would consume the entire segment.
  if (capacity !== undefined) return { read, desired: 1 };
  return tokens >= COMPRESSION_KEEP_RECENT ? { read, desired: 0 } : null;
}
