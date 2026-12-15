import { EdgeChangeset, Position, type Edge, type NodeConnection } from "@xyflow/react";
import type { Point, WorkbenchSnapshot } from "@asterism-app/runtime/shared/workbench";
import type { Appearance } from "../../../shared/theme";
import { fallbackCardWidth, fallbackCardHeight } from "./layout";

export type ConnectionPort = { id: string; side: Position; offset: number };
const sides = [Position.Left, Position.Right, Position.Top, Position.Bottom];

type LayoutNode = { id: string; position: Point; width?: number; height?: number; measured?: { width?: number; height?: number } };
type Endpoint = { id: string; order: number };
type DisplayLink = WorkbenchSnapshot["links"][number] & { holds?: number };
export type WorkbenchEdge = Edge<{ links: DisplayLink[] }>;

/** Link identity and direction are independent of card positions and measurements. */
export function connectionEdges(visibleIds: readonly string[], links: readonly DisplayLink[],
  type: Appearance["edgeStyle"], writable: boolean, previous: readonly WorkbenchEdge[]) {
  const visible = new Set(visibleIds);
  const pairs = new Map<string, DisplayLink[]>();
  for (const link of links) {
    if (!visible.has(link.resourceId) || !visible.has(link.receiverId)) continue;
    // Active directions share a connection; pending directions keep separate endpoints and hold labels.
    const pair = [link.receiverId, link.resourceId].sort().map(encodeURIComponent).join(":");
    const id = link.holds === undefined ? pair : `${pair}:held:${encodeURIComponent(link.resourceId)}`;
    const existing = pairs.get(id);
    if (existing) existing.push(link);
    else pairs.set(id, [link]);
  }
  const selected = new Set(previous.filter(edge => edge.selected).map(edge => edge.id));
  return Array.from(pairs, ([id, links]): WorkbenchEdge => {
    const { resourceId, receiverId, holds } = links[0]!;
    const selectable = writable && holds === undefined;
    return { id, type, source: resourceId, target: receiverId, sourceHandle: id, targetHandle: id,
      data: { links }, selectable, deletable: selectable, selected: selectable && selected.has(id), interactionWidth: 16 };
  });
}

/** Box selection includes incident edges in React Flow. Only explicit edge selection may unlink resources. */
export function edgeSelection(changes: EdgeChangeset<WorkbenchEdge>, boxing: boolean) {
  const selection = changes.getByType("select");
  return new EdgeChangeset<WorkbenchEdge>(boxing ? selection.filter(change => !change.selected) : selection);
}

function center(node: LayoutNode) {
  const width = node.measured?.width ?? node.width ?? fallbackCardWidth;
  const height = node.measured?.height ?? node.height ?? fallbackCardHeight;
  return { x: node.position.x + width / 2, y: node.position.y + height / 2, width, height };
}

/** Each card places only its own handles. The source wins ties when centers coincide. */
export function layoutPorts(node: LayoutNode, neighbors: readonly LayoutNode[], connections: readonly NodeConnection[]) {
  const here = center(node);
  const adjacent = new Map(neighbors.map(other => [other.id, center(other)]));
  const groups: Record<Position, Endpoint[]> = { left: [], right: [], top: [], bottom: [] };
  for (const edge of connections) {
    const outgoing = node.id === edge.source;
    const other = adjacent.get(outgoing ? edge.target : edge.source);
    if (!other) continue;
    const dx = other.x - here.x;
    const dy = other.y - here.y;
    const horizontal = Math.abs(dx) / (here.width + other.width) >= Math.abs(dy) / (here.height + other.height);
    const side = horizontal ? (dx > 0 || (dx === 0 && outgoing) ? Position.Right : Position.Left)
      : (dy > 0 ? Position.Bottom : Position.Top);
    groups[side].push({ id: edge.edgeId, order: horizontal ? other.y : other.x });
  }
  return sides.flatMap(side => {
    const endpoints = groups[side].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    return endpoints.length
      ? endpoints.map((endpoint, index) => ({ id: endpoint.id, side, offset: (index + 1) / (endpoints.length + 1) }))
      : [{ id: side, side, offset: 0.5 }];
  });
}

/** Moving a neighbor only requires remeasurement if a handle changes. */
export function samePorts(a: ConnectionPort[], b: ConnectionPort[]) {
  return a.length === b.length && a.every((port, index) => port.id === b[index]!.id && port.side === b[index]!.side && port.offset === b[index]!.offset);
}
