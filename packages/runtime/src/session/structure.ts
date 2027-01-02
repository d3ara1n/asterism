import { SessionError } from "../shared/session-timeline.ts";
import type { SessionNodeInfo } from "../shared/session.ts";
import { selectNodeRange, selectNodes } from "./query.ts";
import type { NodeQuery } from "./view.ts";

export interface StructuralNode extends Omit<SessionNodeInfo, "sequence"> { readonly seq: number }

/**
 * Committed structure of one session: identity, ancestry, append order, and contract, without record bodies.
 * Rows enter only outside transactions, so rollback cannot leave entries behind; rows above `head` are read from storage.
 */
export class SessionStructure {
  private readonly nodes = new Map<string, StructuralNode>();
  private readonly order: StructuralNode[] = [];
  /** Highest indexed append position; every committed row of this session at or below it is indexed. */
  head = 0;
  // One root-to-tip path reused across reads. Reads are synchronous, so a returned prefix stays valid while it is consumed.
  private readonly spine: StructuralNode[] = [];
  private readonly positions = new Map<string, number>();
  private readonly buckets = new Map<string, number[]>();

  add(node: StructuralNode): void {
    this.nodes.set(node.id, node);
    this.order.push(node);
    this.head = node.seq;
  }
  get(id: string): StructuralNode | undefined { return this.nodes.get(id); }

  /** Position the spine on an indexed node and return the length of its root-to-node prefix. */
  locate(id: string | null): number {
    if (id === null) return 0;
    const known = this.positions.get(id);
    if (known !== undefined) return known + 1;
    const branch: StructuralNode[] = [];
    let current = this.nodes.get(id), base = 0;
    if (!current) throw new SessionError("not_found", "Session node not found.");
    for (;;) {
      branch.push(current);
      if (current.parentId === null) break;
      const at = this.positions.get(current.parentId);
      if (at !== undefined) { base = at + 1; break; }
      const parent = this.nodes.get(current.parentId);
      if (!parent) throw new SessionError("not_found", "Session node not found.");
      if (parent.seq >= current.seq) throw new SessionError("conflict", "Session ancestry is outside its append order.");
      current = parent;
    }
    if (base > 0 && this.spine[base - 1]!.seq >= branch.at(-1)!.seq)
      throw new SessionError("conflict", "Session ancestry is outside its append order.");
    this.truncate(base);
    for (let index = branch.length - 1; index >= 0; index--) this.push(branch[index]!);
    return this.spine.length;
  }
  /** Consume a located prefix immediately, before another observation can reposition the spine.
   * The tail belongs to this read only: a rollback can reuse its append positions. */
  select(query: NodeQuery, length: number, tail: readonly StructuralNode[]): StructuralNode[] {
    const timeline = query.scope === "timeline";
    const prefix = timeline ? this.spine : this.order;
    const position = (id: string) => {
      const node = this.nodes.get(id);
      if (node) {
        const index = timeline ? this.positions.get(id) : this.rank(node.seq) - 1;
        return index !== undefined && index < length ? index : -1;
      }
      const offset = tail.findIndex(item => item.id === id);
      return offset === -1 ? -1 : length + offset;
    };
    // A range anchor can itself be excluded by every filter, including an empty ID set.
    if (query.from !== undefined || query.before !== undefined) {
      const start = query.from === undefined ? 0 : position(query.from);
      const end = query.before === undefined ? length + tail.length : position(query.before);
      return selectNodeRange(query, start, end, i => i < length ? prefix[i]! : tail[i - length]!);
    }

    const { scope, source, group, edge, limit } = query;
    if (query.ids) {
      const ids = new Set(query.ids);
      const lastSeq = prefix[length - 1]?.seq ?? 0;
      const found: StructuralNode[] = [];
      for (const id of ids) {
        const node = this.nodes.get(id);
        if (node && node.seq <= lastSeq && (!timeline || this.positions.has(id))) found.push(node);
      }
      found.sort((a, b) => a.seq - b.seq);
      for (const node of tail) if (ids.has(node.id)) found.push(node);
      return selectNodes(found, { scope, source, group, edge, limit, contracts: query.contracts });
    }
    const scan = (count: number, at: (i: number) => StructuralNode) =>
      selectNodeRange(query, 0, count + tail.length, i => i < count ? at(i) : tail[i - count]!);
    if (!timeline || !query.contracts) return scan(length, i => prefix[i]!);
    if (query.contracts.length === 1) {
      const bucket = this.bucket(query.contracts[0]!);
      return scan(upperBound(bucket, length), i => this.spine[bucket[i]!]!);
    }
    // The first/last k matches of a union can only come from the first/last k matches
    // of each contract. Apply source and group filters before truncating each bucket.
    const matches: StructuralNode[] = [];
    const contracts = new Set(query.contracts);
    const within = { scope, source, group, edge, limit };
    for (const contract of contracts) {
      const bucket = this.bucket(contract);
      const selected = selectNodeRange(within, 0, upperBound(bucket, length), i => this.spine[bucket[i]!]!);
      for (const node of selected) matches.push(node);
    }
    matches.sort((a, b) => a.seq - b.seq);
    for (const node of tail) if (contracts.has(node.contract)) matches.push(node);
    return selectNodes(matches, within);
  }
  /** Number of indexed nodes at or before an append position. */
  rank(seq: number): number {
    let low = 0, high = this.order.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.order[middle]!.seq <= seq) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  private bucket(contract: string): number[] {
    let bucket = this.buckets.get(contract);
    if (!bucket) {
      bucket = [];
      for (let index = 0; index < this.spine.length; index++) if (this.spine[index]!.contract === contract) bucket.push(index);
      this.buckets.set(contract, bucket);
    }
    return bucket;
  }
  private truncate(length: number): void {
    for (let index = length; index < this.spine.length; index++) this.positions.delete(this.spine[index]!.id);
    this.spine.length = length;
    for (const bucket of this.buckets.values()) while (bucket.length && bucket.at(-1)! >= length) bucket.pop();
  }
  private push(node: StructuralNode): void {
    this.positions.set(node.id, this.spine.length);
    this.buckets.get(node.contract)?.push(this.spine.length);
    this.spine.push(node);
  }
}

function upperBound(sorted: readonly number[], limit: number): number {
  let low = 0, high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle]! < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
