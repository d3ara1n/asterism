import type { WorkbenchSnapshot } from "@asterism-app/runtime/shared/workbench";
import type { ViewRegistry } from "../../modules/registry";
import { cardDragHandle } from "./ObjectCard";
import type { ObjectNodeType } from "./ObjectNode";
import { defaultCardPosition } from "./layout";
import { cardSize } from "./sizing";

/** Reconcile saved layout and content without interrupting an active gesture. */
export function workbenchNodes(snapshot: Pick<WorkbenchSnapshot, "objects" | "views">, previous: ObjectNodeType[], registry: ViewRegistry): ObjectNodeType[] {
  const views = new Map(snapshot.views.map(view => [view.objectId, view]));
  const byId = new Map(previous.map(node => [node.id, node]));
  const nodes: ObjectNodeType[] = [];
  for (const object of snapshot.objects) {
    const view = views.get(object.id);
    if (view?.hidden) continue;
    const current = byId.get(object.id);
    const collapsed = view?.collapsed ?? false;
    const position = current?.dragging ? current.position : view?.position ?? defaultCardPosition;
    const size = cardSize(registry.cardAppearance(object.presentation), view?.size);
    const resizing = !!current?.resizing && !collapsed;
    const width = resizing ? current.width : size.width;
    const height = collapsed ? undefined : resizing ? current.height : size.height;
    const data = current?.data.object === object && current.data.collapsed === collapsed ? current.data : { object, collapsed };
    if (current && current.data === data && current.width === width && current.height === height
      && current.position.x === position.x && current.position.y === position.y) {
      nodes.push(current);
      continue;
    }
    nodes.push({
      id: object.id, type: "object", data, position, width, height, resizing,
      dragHandle: cardDragHandle, deletable: false, draggable: !object.retiring, selectable: !object.retiring,
      connectable: object.retiring ? false : undefined,
      measured: current?.measured, selected: !object.retiring && current?.selected, dragging: current?.dragging,
    });
  }
  return nodes.length === previous.length && nodes.every((node, index) => node === previous[index]) ? previous : nodes;
}
