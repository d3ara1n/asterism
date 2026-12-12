import { describe, expect, it } from "vitest";
import { z } from "zod";
import { workbenchSnapshotSchema } from "../../../shared/workbench";
import { defineData, present } from "@asterism-app/sdk/contracts";
import { cardRenderer } from "@asterism-app/sdk/renderer";
import { ViewRegistry } from "../../modules/registry";
import { canvasProjection, routingGeometry, sameGeometry, workbenchNodes } from "./nodes";

const contract = defineData("test.card", z.null());
const registry = new ViewRegistry([{ resources: [], tools: [], cards: [cardRenderer(contract, {
  width: 560, height: 640, minWidth: 480, minHeight: 480, Body: () => null,
})] }]);
const snapshot = () => workbenchSnapshotSchema.parse({
  id: "00000000-0000-4000-8000-000000000001", title: "Test",
  objects: [{ id: "a", kind: "test", title: "Card", presentation: present(contract, null), receivesLinks: false }],
  views: [{ objectId: "a", position: { x: 10, y: 20 }, hidden: false, collapsed: false, size: { width: 800, height: 900 } }],
  viewport: { x: 0, y: 0, zoom: 1 }, islands: [], focusedIslandId: null, canvasVisible: true, links: [],
});
const onView = () => {};

describe("Card size and projection coordination", () => {
  it("updates selection and content independently of routing, but invalidates routes on motion and measurement", () => {
    const nodes = workbenchNodes(snapshot(), [], registry, onView, new Map());
    const original = routingGeometry(nodes);
    const card = nodes[0];
    const updated = { ...card, selected: true, data: { ...card.data, object: { ...card.data.object, title: "New" } } };
    expect(sameGeometry(original, routingGeometry([updated]))).toBe(true);
    expect(sameGeometry(original, routingGeometry([{ ...card, position: { x: 80, y: 20 } }]))).toBe(false);
    expect(sameGeometry(original, routingGeometry([{ ...card, measured: { width: 800, height: 40 } }]))).toBe(false);
  });

  it("retains the stationary card's subscription identity unless its ports also move", () => {
    const [card] = workbenchNodes(snapshot(), [], registry, onView, new Map());
    const other = { ...card, id: "b", position: { x: 900, y: 20 } };
    const before = canvasProjection([card, other], new Map(), new Map());
    const prior = new Map(before.map(node => [node.id, node]));
    const moved = [card, { ...other, position: { x: 1000, y: 20 } }];
    const after = canvasProjection(moved, new Map(), prior);
    expect(after[0]).toBe(before[0]);
    expect(after[1].position.x).toBe(1000);
    const changed = canvasProjection(moved, new Map([["a", [{ id: "a:b", side: "right", offset: 0.5 }]]]), prior);
    expect(changed[0].data.ports?.[0].side).toBe("right");
  });

  it("collapsing removes only the current height, expanding restores saved width and height, and resetting defaults clears size overrides", () => {
    const state = snapshot();
    const expanded = workbenchNodes(state, [], registry, onView, new Map());
    state.views[0].collapsed = true;
    const collapsed = workbenchNodes(state, expanded, registry, onView, new Map());
    expect(collapsed[0]).toMatchObject({ width: 800, height: undefined });
    state.views[0].collapsed = false;
    expect(workbenchNodes(state, collapsed, registry, onView, new Map())[0]).toMatchObject({ width: 800, height: 900 });
    expect(workbenchNodes(state, expanded, registry, onView, new Map([["a", { size: null }]]))[0])
      .toMatchObject({ width: 560, height: 640 });
  });

  it("old projections do not overwrite dragging or unconfirmed dimensions after release, while content and selection still update", () => {
    const state = snapshot();
    const previous = workbenchNodes(state, [], registry, onView, new Map());
    previous[0] = { ...previous[0], width: 1000, height: 1100, resizing: true, selected: true };
    state.objects[0] = { ...state.objects[0], title: "Updated" };
    const resizing = workbenchNodes(state, previous, registry, onView, new Map());
    expect(resizing[0]).toMatchObject({ width: 1000, height: 1100, selected: true, data: { object: { title: "Updated" } } });
    resizing[0].resizing = false;
    const pending = new Map([["a", { size: { width: 1200, height: 1300 } }]]);
    expect(workbenchNodes(state, resizing, registry, onView, pending)[0]).toMatchObject({ width: 1200, height: 1300 });
    state.views[0].size = pending.get("a")!.size;
    expect(workbenchNodes(state, resizing, registry, onView, new Map())[0]).toMatchObject({ width: 1200, height: 1300 });
  });

  it("uses the module's minimum dimensions, and viewport zoom does not change card dimensions", () => {
    const state = snapshot();
    state.views[0].size = { width: 300, height: 200 };
    state.viewport.zoom = 0.25;
    expect(workbenchNodes(state, [], registry, onView, new Map())[0]).toMatchObject({ width: 480, height: 480 });
  });
});
