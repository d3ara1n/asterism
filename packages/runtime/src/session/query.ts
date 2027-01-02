import type { RecordQuery, RecordRef } from "@asterism-app/sdk/contracts";
import type { SessionNode } from "../shared/session.ts";
import { SessionError } from "../shared/session-timeline.ts";

/** Typed queries intersect their contract with the caller's selection; edge lookups select exactly one record. */
export function contractQuery(query: RecordQuery, contract: RecordRef, edge?: "first" | "last"): RecordQuery {
  return { ...query, contracts: !query.contracts || query.contracts.includes(contract.id) ? [contract.id] : [],
    ...(edge ? { edge, limit: 1 } : {}) };
}

export function matchesSourceAndGroup(node: Pick<SessionNode, "source" | "group">, query: Pick<RecordQuery, "source" | "group">): boolean {
  return (query.source === undefined || (node.source?.resource?.id ?? null) === query.source)
    && (query.group === undefined || (node.group ?? null) === query.group);
}

type Candidate = Pick<SessionNode, "id" | "contract" | "source" | "group">;

/** Positions delimit the unfiltered scope; filters and edge limits apply within that interval. */
export function selectNodes<T extends Candidate>(nodes: readonly T[], query: RecordQuery): T[] {
  const start = query.from === undefined ? 0 : nodes.findIndex(node => node.id === query.from);
  const end = query.before === undefined ? nodes.length : nodes.findIndex(node => node.id === query.before);
  return selectNodeRange(query, start, end, index => nodes[index]!);
}

/** Scan a synchronous ordered range without copying a prefix, a contract bucket or a transaction tail. */
export function selectNodeRange<T extends Candidate>(query: RecordQuery, start: number, end: number, at: (index: number) => T): T[] {
  if (start < 0 || end < 0 || start > end) throw new SessionError("invalid_argument", "The record range is outside the selected scope.");
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit <= 0))
    throw new SessionError("invalid_argument", "The record limit must be a positive integer.");
  const limit = query.limit ?? (query.edge ? 1 : Infinity);
  const backwards = query.edge === "last", ids = query.ids ? new Set(query.ids) : null;
  const result: T[] = [];
  for (let index = backwards ? end - 1 : start; backwards ? index >= start : index < end; index += backwards ? -1 : 1) {
    const node = at(index);
    if (ids && !ids.has(node.id)) continue;
    if (query.contracts && !query.contracts.includes(node.contract)) continue;
    if (!matchesSourceAndGroup(node, query)) continue;
    result.push(node);
    if (result.length === limit) break;
  }
  return backwards ? result.reverse() : result;
}
