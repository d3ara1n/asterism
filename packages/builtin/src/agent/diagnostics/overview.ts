import { compressionReserve } from "../context-budget.ts";
import { changesContext, type DiagnosticRequest } from "./history.ts";
import { cacheUsage } from "./usage";

export interface TrendPoint {
  id: string; sequence: number; input: number; cacheRead: number | null;
  /** Exact input difference from the previous request; null when the model or system snapshot differs, or effective maintenance intervenes. */
  delta: number | null;
}
export interface MaintenanceEntry {
  id: string; kind: "compression" | "pruning"; createdAt: string; sequence: number;
  tokensBefore: number | null; after: number | null;
}
export interface DiagnosticOverview {
  /** Counts only conversation work requests with complete cache reports, excluding maintenance requests. */
  cache: { read: number; input: number } | null;
  trend: TrendPoint[];
  maintenance: MaintenanceEntry[];
  headroom: { input: number; window: number; threshold: number; remaining: number } | "updated" | "unknown" | null;
}

const sameSnapshot = (a: DiagnosticRequest, b: DiagnosticRequest) =>
  a.sent !== null && b.sent !== null && a.modelScope === b.modelScope && a.model === b.model && (a.sent.checkpointId === null || typeof a.sent.checkpointId === "string")
  && a.sent.checkpointId === b.sent.checkpointId
  && JSON.stringify([a.sent.system, a.sent.tools]) === JSON.stringify([b.sent.system, b.sent.tools]);

/** All values come from saved reported usage and request diagnostics; trend, maintenance history, and headroom are meaningful only for a single path. */
export function diagnosticOverview<R extends DiagnosticRequest>(requests: readonly R[], windowOf: (request: R) => number | null): DiagnosticOverview {
  const ordered = [...requests].sort((a, b) => a.sequence - b.sequence);
  const work = ordered.filter(request => request.kind === "response" && request.completion?.usage?.input != null);
  const effective = ordered.filter((request): request is R & { kind: "compression" | "pruning" } => changesContext(request));
  const cached = cacheUsage(ordered);
  const cache = cached ? { read: cached.read, input: cached.input } : null;
  const trend = work.map((request, index): TrendPoint => {
    const previous = work[index - 1];
    const comparable = previous && sameSnapshot(previous, request)
      && !effective.some(item => item.sequence > previous.sequence && item.sequence < request.sequence);
    const input = request.completion!.usage!.input!;
    return { id: request.id, sequence: request.sequence, input, cacheRead: request.completion!.usage!.cacheRead,
      delta: comparable ? input - previous.completion!.usage!.input! : null };
  });
  const maintenance = effective.map((request): MaintenanceEntry => ({
    id: request.id, kind: request.kind, createdAt: request.createdAt, sequence: request.sequence, tokensBefore: request.tokensBefore,
    after: trend.find(point => point.sequence > request.sequence)?.input ?? null,
  }));
  const latest = work.at(-1);
  let headroom: DiagnosticOverview["headroom"] = null;
  if (latest) {
    const window = windowOf(latest);
    if (effective.some(item => item.sequence > latest.sequence)) headroom = "updated";
    else if (!window) headroom = "unknown";
    else {
      const input = latest.completion!.usage!.input!, threshold = Math.max(window - compressionReserve(window), 0);
      headroom = { input, window, threshold, remaining: threshold - input };
    }
  }
  return { cache, trend, maintenance, headroom };
}
