import { thinkingLevels } from "@asterism-app/sdk/contracts";
import { decodeExecution, ContextShake, ContextSummary } from "@asterism-app/builtin-api/contracts";
import { contextMessages, type AgentContext } from "./projection.ts";
import { estimateItems, retentionStart } from "./context-budget.ts";

/** Reported input already includes cached tokens; add only output, results, and new messages after that request's starting point, without counting cacheRead again. */
export function estimateContext(context: AgentContext, agentId: string, model: string, systemTokens: number): number {
  const positions = new Map(context.path.map((record, index) => [record.id, index]));
  // An empty review closes the cycle without changing the input or invalidating reported usage.
  const maintenancePosition = context.path.findLastIndex(record => {
    if (record.source?.resource?.id !== agentId) return false;
    if (record.contract.id === ContextSummary.id) return true;
    const shake = ContextShake.decode(record);
    return shake?.status === "known" && Object.keys(shake.data.reasons).length > 0;
  });
  for (let index = context.path.length - 1; index >= 0; index--) {
    const record = context.path[index]!;
    if (record.source?.resource?.id !== agentId) continue;
    const decoded = decodeExecution(record);
    if (decoded?.status !== "known") continue;
    const block = decoded.data.block, input = block.completion?.usage?.input;
    if (input == null || !(block.source.model === model || thinkingLevels.some(level => block.source.model === `${model}:${level}`))) continue;
    const origin = block.requestParentId === null ? -1 : positions.get(block.requestParentId);
    if (origin === undefined || origin < maintenancePosition) continue;
    return input + estimateItems(context.groups.filter(group => group.last > origin).flatMap(group => group.items));
  }
  return systemTokens + estimateItems(contextMessages(context));
}
/** Projection can move a response before intervening events; a cut is valid only when the two resulting parts also do not interleave on the timeline. */
export function planCompression(context: AgentContext): { keptFrom: string } | null {
  const { groups, path } = context;
  if (groups.length < 2) return null;
  const desired = retentionStart(groups, group => group.items);
  if (desired <= 0) return null;
  const prefixLast: number[] = [], suffixFirst: number[] = [];
  for (let i = 0; i < groups.length; i++) prefixLast[i] = Math.max(prefixLast[i - 1] ?? -1, groups[i]!.last);
  for (let i = groups.length - 1; i >= 0; i--) suffixFirst[i] = Math.min(suffixFirst[i + 1] ?? Infinity, groups[i]!.first);
  for (let cut = desired; cut > 0; cut--) {
    if (prefixLast[cut - 1]! >= suffixFirst[cut]!) continue;
    if (!groups[cut]!.items.some(item => item.kind === "input" || item.kind === "output")) continue;
    return { keptFrom: path[suffixFirst[cut]!]!.id };
  }
  return null;
}
