import { completionData, formatModelExpression, type LanguageModelInfo } from "@asterism-app/sdk/contracts";
import { AgentRequestContext } from "@asterism-app/builtin-api/contracts";
import { changedByPruning, reviewedSinceCheckpoint } from "./context-projection.ts";
import { estimatePruningMarkers } from "./context-pruning.ts";
import { contextMessages, type AgentContext } from "./projection.ts";
import { recordedScope } from "./model-identity.ts";
import { COMPRESSION_KEEP_RECENT, compressionReserve, compressionRange, estimateItems, estimateNativeTokens, type CompressionPlan } from "./context-budget.ts";

export function checkpointTokens(context: AgentContext) {
  const data = context.checkpoint?.data;
  if (!data) return 0;
  if (data.content.kind === "native") return estimateNativeTokens(data.content, data.completion.usage?.output);
  return estimateItems(contextMessages({ ...context, groups: [] }));
}

/** Reported input already includes cached tokens; add only output, results, and new messages after that request's starting point, without counting cacheRead again. */
export function estimateContext(context: AgentContext, model: string, systemTokens: number): number {
  const positions = new Map(context.path.map((record, index) => [record.id, index]));
  // An empty review closes the cycle without changing the input or invalidating reported usage.
  const maintenancePosition = context.path.findLastIndex(record =>
    record.id === context.checkpoint?.record.id || changedByPruning(record));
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
    if (origin === undefined || origin < maintenancePosition) continue;
    return input + estimateItems(context.groups.filter(group => group.last > origin).flatMap(group => group.items));
  }
  return systemTokens + checkpointTokens(context) + estimateItems(context.groups.flatMap(group => group.items));
}
/** Projection can move a response before intervening events; a cut is valid only when the two resulting parts also do not interleave on the timeline. */
export function planCompression(context: AgentContext, capacity?: number, keep = COMPRESSION_KEEP_RECENT): CompressionPlan | null {
  const { groups, path } = context;
  if (groups.length < 2) return null;
  const range = compressionRange(groups, capacity, keep);
  if (!range) return null;
  // A standalone background can be replaced while keeping the complete task input.
  const desired = range.desired || (path[groups[0]!.first]?.kind === "background" ? 1 : 0);
  if (!desired) return null;
  const prefixLast: number[] = [], suffixFirst: number[] = [];
  for (let i = 0; i < groups.length; i++) prefixLast[i] = Math.max(prefixLast[i - 1] ?? -1, groups[i]!.last);
  for (let i = groups.length - 1; i >= 0; i--) suffixFirst[i] = Math.min(suffixFirst[i + 1] ?? Infinity, groups[i]!.first);
  const legal = (cut: number) => prefixLast[cut - 1]! < suffixFirst[cut]!
    && groups[cut]!.items.some(item => item.kind === "input" || item.kind === "output");
  let cut = desired;
  while (cut > 0 && !legal(cut)) cut--;
  // Only segmented compaction may shorten the overlap to reach the first legal boundary.
  if (!cut && capacity !== undefined) {
    const last = Math.min(range.read, groups.length - 1);
    cut = desired + 1;
    while (cut <= last && !legal(cut)) cut++;
    if (cut > last) return null;
  }
  return cut ? { keptFrom: path[suffixFirst[cut]!]!.id, replace: cut, read: range.read } : null;
}

/** Both conversation stores budget the same projected groups and share legal checkpoint cuts. */
export function maintenanceBudget(context: AgentContext, info: LanguageModelInfo | undefined, model: string, systemTokens: number) {
  const fixedTokens = systemTokens + checkpointTokens(context);
  const window = info?.contextWindow;
  const capacity = window == null ? undefined : window - compressionReserve(window) - fixedTokens;
  // Keep at most half the usable history budget, leaving room to make progress after the cut.
  const keep = capacity === undefined ? COMPRESSION_KEEP_RECENT : Math.min(COMPRESSION_KEEP_RECENT, Math.max(1, Math.floor(capacity / 2)));
  return {
    tokensBefore: estimateContext(context, model, systemTokens),
    capacity, window,
    native: info?.compaction === "native",
    reviewed: reviewedSinceCheckpoint(context),
    pruningMarkers: () => estimatePruningMarkers(context.groups.flatMap(group => group.resultRecords ? [...group.resultRecords.values()] : [])),
    planCompression: (segmented: boolean) => planCompression(context, segmented ? capacity : undefined, keep),
  };
}
