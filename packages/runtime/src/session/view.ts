import type { RecordQuery } from "@asterism-app/sdk/contracts";
import type { SessionNode, SessionNodeInfo } from "../shared/session.ts";
import { sessionTimeline } from "../shared/session-timeline.ts";
import { selectNodes } from "./query.ts";
import type { FoldedState } from "./fold.ts";

/** Query ranges and contract filters; omitted edge returns all matching nodes. */
export type NodeQuery = RecordQuery;
export interface SequencedNode { node: SessionNode; sequence: number }
/** Fixed-position node read handle; consumers own domain decoding. */
export interface NodeView {
  readonly id: string;
  readonly title: string;
  readonly nodeId: string | null;
  /** Look up an existing frozen fold at this committed position without retaining it for record-only readers. */
  cachedWorkbench?(): FoldedState | undefined;
  read(query: NodeQuery): SequencedNode[];
  index(query: NodeQuery): readonly SessionNodeInfo[];
  readMissing(query: NodeQuery, known: ReadonlyMap<string, unknown>): {
    selected: readonly SessionNodeInfo[];
    missing: SequencedNode[];
  };
  timelineIds(): readonly string[];
}

/** Resolve membership once. Only the view itself can turn selected positions into body reads. */
export function nodeReads(index: NodeView["index"], load: (selected: readonly SessionNodeInfo[]) => SequencedNode[]):
  Pick<NodeView, "index" | "read" | "readMissing"> {
  return {
    index,
    read: query => load(index(query)),
    readMissing(query, known) {
      const selected = index(query);
      const missing = known.size ? selected.filter(info => !known.has(info.id)) : selected;
      return { selected, missing: missing.length ? load(missing) : [] };
    },
  };
}

/** In-memory record sets construct fixed observation handles for pure projections. */
export function nodeView(id: string, title: string, nodes: readonly SessionNode[], nodeId: string | null): NodeView {
  const length = nodes.length;
  const fixedNodes = () => nodes.length === length ? nodes : nodes.slice(0, length);
  const select = (query: NodeQuery) => {
    const fixed = fixedNodes();
    return selectNodes(query.scope === "session" ? fixed : sessionTimeline(fixed, nodeId), query);
  };
  const sequence = new Map(nodes.map((node, index) => [node.id, index + 1]));
  return { id, title, nodeId,
    timelineIds: () => sessionTimeline(fixedNodes(), nodeId).map(node => node.id),
    ...nodeReads(query => select(query).map(node => nodeInfo(node, sequence.get(node.id)!)),
      selected => selected.map(({ sequence }) => ({ node: nodes[sequence - 1]!, sequence }))),
  };
}

export function nodeInfo(node: SessionNode, sequence: number): SessionNodeInfo {
  const { data: _data, model: _model, recipient: _recipient, ...info } = node;
  return { ...info, sequence };
}
