import { completionData, formatModelExpression, type LanguageModelInfo } from "@asterism-app/sdk/contracts";
import { AgentRequestContext } from "@asterism-app/builtin-api/contracts";
import { reviewedSinceCheckpoint } from "./context-projection.ts";
import { estimatePruningMarkers, removedToolCall } from "./context-pruning.ts";
import { contextMessages, type AgentContext } from "./projection.ts";
import { recordedScope } from "./model-identity.ts";
import { COMPACTION_KEEP_RECENT, maintenanceReserve, compactionRange, estimateItems, estimateNativeTokens, pruningDelta, type CompactionPlan } from "./context-budget.ts";

export function checkpointTokens(context: AgentContext) {
  const data = context.checkpoint?.data;
  if (!data) return 0;
  if (data.content.kind === "native") return estimateNativeTokens(data.content, data.completion.usage?.output);
  return estimateItems(contextMessages({ ...context, groups: [] }));
}

/** Only edits to the measured prefix need a delta. Later calls already appear in their current form in the projected additions. */
function measuredPrefixDelta(context: AgentContext, positions: ReadonlyMap<string, number>, origin: number): number {
  let delta = 0;
  for (let index = origin + 1; index < context.path.length; index++) {
    const review = context.path[index]!;
    if (review.kind !== "pruning") continue;
    for (const [id, reason] of Object.entries(review.data.reasons)) {
      const position = positions.get(id);
      if (position === undefined || position > origin) continue;
      const entry = context.path[position]!;
      if (entry.kind !== "execution") continue;
      const { block } = entry;
      if (block.kind !== "toolcall" || block.phantom || !block.input || !block.outcome) continue;
      delta += pruningDelta(block.input, block.outcome.model, removedToolCall(block.name, block.outcome.kind, reason));
    }
  }
  return delta;
}

/** Reported input includes cached tokens. Adjust it for pruning and add only groups after the request's starting point. */
export function estimateContext(context: AgentContext, model: string, systemTokens: number): number {
  const positions = new Map(context.path.map((record, index) => [record.id, index]));
  const checkpointPosition = context.checkpoint ? positions.get(context.checkpoint.record.id)! : -1;
  for (let index = context.path.length - 1; index >= 0; index--) {
    const record = context.path[index]!;
    if (record.kind !== "execution") continue;
    const { block } = record, input = block.completion?.usage?.input;
    if (input == null) continue;
    const scope = recordedScope(block.source.scope);
    if (!scope || formatModelExpression({ provider: scope[0], model: scope[3] }) !== model) continue;
    const used = completionData(block.completion!, AgentRequestContext)?.checkpointId;
    if (used !== (context.checkpoint?.record.id ?? null)) continue;
    const origin = block.requestParentId === null ? -1 : positions.get(block.requestParentId);
    if (origin === undefined || origin < checkpointPosition) continue;
    const delta = measuredPrefixDelta(context, positions, origin);
    // Pruning cannot remove the system prompt, tools or selected checkpoint.
    const prefix = delta < 0 ? Math.max(systemTokens + checkpointTokens(context), input + delta) : input + delta;
    return prefix + estimateItems(context.groups.filter(group => group.last > origin).flatMap(group => group.items));
  }
  return systemTokens + checkpointTokens(context) + estimateItems(context.groups.flatMap(group => group.items));
}
/** Projection can move a response before intervening events; a cut is valid only when the two resulting parts also do not interleave on the timeline. */
export function planCompaction(context: AgentContext, capacity?: number, keep = COMPACTION_KEEP_RECENT): CompactionPlan | null {
  const { groups, path } = context;
  const range = compactionRange(groups, capacity, keep);
  if (!range) return null;
  // A standalone background can be replaced while keeping the complete task input.
  const desired = range.desired || (path[groups[0]!.first]?.kind === "background" ? 1 : 0);
  if (!desired) return null;
  const prefixLast: number[] = [], suffixFirst: number[] = [];
  suffixFirst[groups.length] = path.length;
  for (let i = 0; i < groups.length; i++) prefixLast[i] = Math.max(prefixLast[i - 1] ?? -1, groups[i]!.last);
  for (let i = groups.length - 1; i >= 0; i--) suffixFirst[i] = Math.min(suffixFirst[i + 1]!, groups[i]!.first);
  // Only a retained overlap needs to start with a conversational input or response.
  const legal = (cut: number) => prefixLast[cut - 1]! < suffixFirst[cut]!
    && (keep === 0 || groups[cut]!.items.some(item => item.kind === "input" || item.kind === "output"));
  let cut = desired;
  while (cut > 0 && !legal(cut)) cut--;
  // Only segmented compaction may shorten the overlap to reach the first legal boundary.
  if (!cut && capacity !== undefined) {
    const last = Math.min(range.read, groups.length - 1);
    cut = desired + 1;
    while (cut <= last && !legal(cut)) cut++;
    if (cut > last) return null;
  }
  return cut ? { compactedThrough: path[suffixFirst[cut]! - 1]!.id, replace: cut, read: range.read } : null;
}

/** Segments use fresh checkpoints but stop at the history captured when the command started. */
export function contextThrough(context: AgentContext, through: string): AgentContext {
  const end = context.path.findIndex(record => record.id === through);
  if (end < 0) throw new Error("The compaction target is outside the active context.");
  return { ...context, path: context.path.slice(0, end + 1), groups: context.groups.filter(group => group.last <= end) };
}

/** Both conversation stores budget the same projected groups and share legal checkpoint cuts. */
export function maintenanceBudget(context: AgentContext, info: LanguageModelInfo | undefined, model: string, systemTokens: number, keepRecent = COMPACTION_KEEP_RECENT) {
  const fixedTokens = systemTokens + checkpointTokens(context);
  const window = info?.contextWindow;
  const capacity = window == null ? undefined : window - maintenanceReserve(window) - fixedTokens;
  // Keep at most half the usable history budget, leaving room to make progress after the cut.
  const keep = capacity === undefined ? keepRecent : Math.min(keepRecent, Math.max(1, Math.floor(capacity / 2)));
  return {
    tokensBefore: estimateContext(context, model, systemTokens),
    capacity, window,
    native: info?.compaction === "native",
    reviewed: reviewedSinceCheckpoint(context),
    pruningMarkers: () => estimatePruningMarkers(context.groups.flatMap(group => group.resultRecords ? [...group.resultRecords.values()] : [])),
    planCompaction: (segmented: boolean) => planCompaction(context, segmented ? capacity : undefined, keep),
  };
}
