import type { ModelInputPart, ModelItem, ModelPart, ModelToolDeclaration, NativeCheckpoint, SystemPrompt, ToolCallInput } from "@asterism-app/sdk/contracts";

/** Context budget policy shared by both Agent containers and diagnostic displays. */
export const COMPACTION_KEEP_RECENT = 20_000;

/** Preserve working space on small models: maintenance reserves at most a quarter of the window. */
export function maintenanceReserve(window: number): number {
  return Math.min(Math.floor(window / 4), Math.max(16_384, Math.ceil(window * 0.15)));
}

function argumentLength(input: ToolCallInput): number {
  return input.kind === "structured" ? JSON.stringify(input.value).length : input.text.length;
}

/** File references and provider continuation data have no character-to-token correspondence. */
function contentLength(parts: readonly (ModelInputPart | ModelPart)[]): number {
  let length = 0;
  for (const part of parts) {
    switch (part.kind) {
      case "text": length += part.text.length; break;
      case "thinking": length += (part.text || part.summary).length; break;
      case "toolcall": length += part.name.length + argumentLength(part.input); break;
      case "file": break;
    }
  }
  return length;
}

/** Credit only removed argument and result text, not framing, attachments or protocol metadata. */
export function pruningDelta(input: ToolCallInput, result: readonly ModelInputPart[], annotation: string): number {
  return Math.ceil(annotation.length / 4) - Math.floor((argumentLength(input) + contentLength(result)) / 4);
}

/** Character-based estimates are used only for selection and triggering; they are not persisted as provider-reported measurements. */
export function estimateItems(items: readonly ModelItem[]): number {
  return items.reduce((sum, item) => {
    const content = item.kind === "result" ? item.outcome.model : item.parts;
    return sum + 4 + Math.ceil(contentLength(content) / 4);
  }, 0);
}
export function estimateSystemTokens(system: SystemPrompt, tools: readonly ModelToolDeclaration[]): number {
  return Math.ceil(system.blocks.reduce((size, block) => size + block.text.length, tools.length ? JSON.stringify(tools).length : 0) / 4);
}

/** The protocol measures any retained history; only a separate summary is directly readable here. */
export function nativeCheckpointCharacters(checkpoint: NativeCheckpoint): number {
  return (checkpoint.retainedCharacters ?? 0) + (checkpoint.text ? [...checkpoint.text].length : 0);
}

/** Opaque payload size on the wire does not measure its contribution to model input. */
export function estimateNativeTokens(checkpoint: NativeCheckpoint, output: number | null | undefined): number {
  return output ?? Math.ceil(nativeCheckpointCharacters(checkpoint) / 4);
}

/** Automatic triggering is separate from the compaction operation; an unknown window never triggers automatically. */
export function underContextPressure(tokens: number, window: number | null | undefined): boolean {
  if (window == null) return false;
  return tokens > window - maintenanceReserve(window);
}

export interface CompactionPlan {
  compactedThrough: string;
  /** Group counts before request transforms. Native compaction replaces exactly what it reads. */
  replace: number;
  read: number;
}

/** Limit the review to complete groups, then retain recent groups for continuity between segments. */
export function compactionRange(groups: readonly { items: ModelItem[] }[], capacity?: number, keep = COMPACTION_KEEP_RECENT) {
  let read = 0;
  let remaining = capacity ?? Infinity;
  for (const group of groups) {
    remaining -= estimateItems(group.items);
    if (remaining < 0) break;
    read++;
  }
  if (!read) return null;
  let desired = read, tokens = 0;
  while (desired > 0 && tokens < keep) tokens += estimateItems(groups[--desired]!.items);
  if (desired > 0) return { read, desired };
  if (groups.length < 2) return null;
  // Aim for the smallest advance when the overlap would consume the entire segment.
  if (capacity !== undefined) return { read, desired: 1 };
  return tokens >= keep ? { read, desired: 0 } : null;
}
