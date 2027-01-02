import type { RecordQuery } from "@asterism-app/sdk/contracts";
import type { SessionNodeInfo } from "@asterism-app/runtime/shared/session";
import { SessionError } from "@asterism-app/runtime/shared/session-timeline";
import { selectNodeRange } from "@asterism-app/runtime/session/query";

type Nodes = readonly SessionNodeInfo[];
const sourceOf = (node: SessionNodeInfo) => node.source?.resource?.id ?? null;

function push<K>(buckets: Map<K, SessionNodeInfo[]>, key: K, node: SessionNodeInfo) {
  const bucket = buckets.get(key);
  if (bucket) bucket.push(node);
  else buckets.set(key, [node]);
}

function pop<K>(buckets: Map<K, SessionNodeInfo[]>, key: K) {
  const bucket = buckets.get(key)!;
  bucket.pop();
  if (!bucket.length) buckets.delete(key);
}

/** Number of entries through the given append position, including a previous tip on the indexed path. */
function upperBound(nodes: Nodes, sequence: number): number {
  if (!nodes.length || nodes[nodes.length - 1]!.sequence <= sequence) return nodes.length;
  let low = 0, high = nodes.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (nodes[mid]!.sequence <= sequence) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * One append order and one movable ancestor path per session baseline. Only identity, order
 * and immutable filter fields are shared. A completion never changes the position it fills.
 */
export class SessionRecordIndex {
  private readonly sequences = new Map<string, number>();
  private readonly path: SessionNodeInfo[] = [];
  private readonly members = new Set<string>();
  private readonly sources = new Map<string | null, SessionNodeInfo[]>();
  private readonly contracts = new Map<string, SessionNodeInfo[]>();

  append(nodes: Nodes) {
    for (const node of nodes) this.sequences.set(node.id, node.sequence);
  }

  sequence(id: string): number {
    const sequence = this.sequences.get(id);
    if (sequence === undefined) throw new SessionError("not_found", "Session node not found.");
    return sequence;
  }

  /** Extend the path or replace its divergent suffix. An ancestor read needs no mutation. */
  private locate(nodes: Nodes, cursor: string | null): number {
    if (cursor === null) return 0;
    const tip = this.sequence(cursor);
    if (this.members.has(cursor)) return tip;
    const tail: SessionNodeInfo[] = [];
    let id: string | null = cursor;
    while (id !== null && !this.members.has(id)) {
      const node: SessionNodeInfo | undefined = nodes[this.sequence(id) - 1];
      if (!node) throw new SessionError("not_found", "Session node not found.");
      if (tail.length >= nodes.length) throw new SessionError("conflict", "Session tree contains a cycle.");
      tail.push(node);
      id = node.parentId;
    }
    while (this.path.length && this.path.at(-1)!.id !== id) {
      const node = this.path.pop()!;
      this.members.delete(node.id);
      pop(this.sources, sourceOf(node));
      pop(this.contracts, node.contract);
    }
    for (let i = tail.length - 1; i >= 0; i--) {
      const node = tail[i]!;
      this.members.add(node.id);
      this.path.push(node);
      push(this.sources, sourceOf(node), node);
      push(this.contracts, node.contract, node);
    }
    return tip;
  }

  /** Select synchronously. No reader, including an async body read, borrows a mutable bucket. */
  select(nodes: Nodes, cursor: string | null, query: RecordQuery): SessionNodeInfo[] {
    const timeline = query.scope === "timeline";
    const upper = timeline ? this.locate(nodes, cursor) : nodes.length;
    const { ids, contracts, source, from, before } = query;
    const scopedSequence = (id: string) => {
      const sequence = this.sequences.get(id);
      return sequence !== undefined && sequence <= upper && (!timeline || this.members.has(id)) ? sequence : undefined;
    };
    // Resolve anchors in the unfiltered scope. Even a bucket missing both anchors
    // can then use the same (after, through] interval in session append order.
    const after = from === undefined ? 0 : (scopedSequence(from) ?? 0) - 1;
    const through = before === undefined ? upper : (scopedSequence(before) ?? 0) - 1;
    if (after < 0 || after > through) throw new SessionError("invalid_argument", "The record range is outside the selected scope.");
    // Bucket entries can predate completion. The captured array owns the observed pending flag.
    const scan = (ordered: Nodes) => selectNodeRange(query,
      after ? upperBound(ordered, after) : 0, upperBound(ordered, through), i => nodes[ordered[i]!.sequence - 1]!);
    if (ids) {
      const candidates: SessionNodeInfo[] = [];
      for (const id of new Set(ids)) {
        const sequence = scopedSequence(id);
        if (sequence !== undefined) candidates.push(nodes[sequence - 1]!);
      }
      return scan(candidates.sort((a, b) => a.sequence - b.sequence));
    }
    if (!timeline) return selectNodeRange(query, after, through, i => nodes[i]!);
    let candidates: Nodes = this.path;
    if (source !== undefined) candidates = this.sources.get(source) ?? [];
    if (contracts?.length === 1) {
      const bucket = this.contracts.get(contracts[0]!) ?? [];
      if (bucket.length < candidates.length) candidates = bucket;
    } else if (source === undefined && contracts && query.edge === "last" && (query.limit ?? 1) === 1) {
      // A multi-contract lookup needs just the newest match from each ordered bucket.
      let latest: SessionNodeInfo | undefined;
      for (const contract of contracts) {
        const [match] = scan(this.contracts.get(contract) ?? []);
        if (match && (!latest || match.sequence > latest.sequence)) latest = match;
      }
      return latest ? [latest] : [];
    }
    return scan(candidates);
  }
}
