import type { CardSize, WorkbenchSnapshot } from "../../../shared/workbench";
import type { ViewRegistry } from "../../modules/registry";
import { cardDragHandle, type ViewPatch } from "./ObjectCard";
import type { ObjectNodeType } from "./ObjectNode";
import { samePorts, type ConnectionPort } from "./connections";
import { defaultCardPosition } from "./layout";
import { cardSize, fallbackCardAppearance } from "./sizing";

/** Backend projections update content; local intent continues to own active dragging and unconfirmed size overrides. */
export function workbenchNodes(
  snapshot: WorkbenchSnapshot, previous: readonly ObjectNodeType[], registry: ViewRegistry,
  onView: (objectId: string, patch: ViewPatch) => void,
  pendingSizes: ReadonlyMap<string, { size: CardSize | null }>,
): ObjectNodeType[] {
  const views = new Map(snapshot.views.map(view => [view.objectId, view]));
  const byId = new Map(previous.map(node => [node.id, node]));
  return snapshot.objects.flatMap(object => {
    const view = views.get(object.id)
      ?? { position: defaultCardPosition, hidden: false, collapsed: false, size: null };
    if (view.hidden) return [];
    const current = byId.get(object.id);
    const pending = pendingSizes.get(object.id);
    const appearance = registry.card(object.presentation) ?? fallbackCardAppearance;
    const size = cardSize(appearance, pending ? pending.size : view.size);
    const data = current && current.data.object === object && current.data.collapsed === view.collapsed
      && current.data.expandedHeight === size.height && current.data.onView === onView
      ? current.data : { object, collapsed: view.collapsed, expandedHeight: size.height, onView };
    const resizing = !!current?.resizing && !view.collapsed;
    const node: ObjectNodeType = {
      id: object.id, type: "object", position: current?.dragging ? current.position : view.position,
      dragHandle: cardDragHandle, deletable: false, data,
      draggable: !object.retiring, selectable: !object.retiring, connectable: !object.retiring,
      width: resizing ? current.width : size.width,
      height: view.collapsed ? undefined : resizing ? current.height : size.height,
      measured: current?.measured, selected: current?.selected,
      dragging: current?.dragging, resizing,
    };
    return [node];
  });
}

/** The router consumes measured card shells and drag state, never selection or card content. */
export function routingGeometry(nodes: ObjectNodeType[]) {
  return nodes.map(({ id, position, measured, dragging }) => ({ id, position, measured, dragging, data: {} }));
}

export function sameGeometry(a: ReturnType<typeof routingGeometry>, b: ReturnType<typeof routingGeometry>) {
  return a.length === b.length && a.every((node, index) => {
    const other = b[index];
    return node.id === other.id && node.position.x === other.position.x && node.position.y === other.position.y
      && node.measured?.width === other.measured?.width && node.measured?.height === other.measured?.height
      && !!node.dragging === !!other.dragging;
  });
}

/** Preserve unchanged node identities for React Flow's per-node subscriptions. Only the card owns its target height. */
export function canvasProjection(nodes: ObjectNodeType[], ports: ReadonlyMap<string, ConnectionPort[]>, previous: ReadonlyMap<string, ObjectNodeType>) {
  return nodes.map(node => {
    const last = previous.get(node.id);
    const before = last?.data;
    const endpoints = ports.get(node.id);
    const expandedHeight = node.height ?? node.data.expandedHeight;
    const resizing = !!node.resizing;
    const data = before && before.object === node.data.object && before.collapsed === node.data.collapsed
      && before.expandedHeight === expandedHeight && before.resizing === resizing
      && before.onView === node.data.onView && samePorts(before.ports, endpoints)
      ? before : { ...node.data, expandedHeight, resizing, ports: endpoints };
    if (last && data === before && last.width === node.width && last.measured === node.measured
      && last.selected === node.selected && last.dragging === node.dragging && last.resizing === node.resizing
      && last.position.x === node.position.x && last.position.y === node.position.y) return last;
    return { ...node, height: undefined, data };
  });
}
