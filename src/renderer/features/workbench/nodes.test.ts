import { describe, expect, it } from "vitest";
import { z } from "zod";
import { workbenchSnapshotSchema } from "@asterism-app/runtime/shared/workbench";
import { defineData, present } from "@asterism-app/sdk/contracts";
import { cardRenderer } from "@asterism-app/sdk/renderer";
import { ViewRegistry } from "../../modules/registry";
import { fallbackCardAppearance } from "./sizing";
import { workbenchNodes } from "./nodes";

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

describe("Controlled workbench nodes", () => {
  it("keeps stationary node identities and local selection across layout snapshots", () => {
    const state = snapshot();
    const nodes = workbenchNodes(state, [], registry);
    nodes[0].selected = true;
    state.views[0].position = { x: 10, y: 20 };
    expect(workbenchNodes(state, nodes, registry)[0]).toBe(nodes[0]);
    state.views[0].position = { x: 100, y: 250 };
    expect(workbenchNodes(state, nodes, registry)[0]).toMatchObject({ position: { x: 100, y: 250 }, selected: true });
  });

  it("uses natural height only while collapsed and restores the expanded override or default", () => {
    const state = snapshot();
    state.views[0].collapsed = true;
    const collapsed = workbenchNodes(state, [], registry);
    expect(collapsed[0]).toMatchObject({ width: 800, height: undefined });
    state.views[0].collapsed = false;
    const expanded = workbenchNodes(state, collapsed, registry);
    expect(expanded[0]).toMatchObject({ width: 800, height: 900 });
    state.views[0].size = null;
    expect(workbenchNodes(state, expanded, registry)[0]).toMatchObject({ width: 560, height: 640 });
  });

  it("updates content without interrupting drag or resize, and takes saved layout after release", () => {
    const state = snapshot();
    const [node] = workbenchNodes(state, [], registry);
    const position = { x: 340, y: 100 };
    state.objects[0] = { ...state.objects[0], title: "Updated" };
    const moving = workbenchNodes(state, [{ ...node, position, dragging: true }], registry);
    expect(moving[0]).toMatchObject({ position, data: { object: { title: "Updated" } } });
    const resized = workbenchNodes(state, [{ ...node, width: 1000, height: 1100, resizing: true }], registry);
    expect(resized[0]).toMatchObject({ width: 1000, height: 1100, data: { object: { title: "Updated" } } });
    expect(workbenchNodes(state, [{ ...resized[0], resizing: false }], registry)[0]).toMatchObject({ width: 800, height: 900 });
  });

  it("does not reuse decoded geometry across invalid and repaired projections of the same card", () => {
    const state = snapshot();
    state.views[0].size = null;
    const valid = workbenchNodes(state, [], registry);
    const object = state.objects[0];
    state.objects[0] = { ...object, presentation: { ...object.presentation, data: "invalid" } };
    const invalid = workbenchNodes(state, valid, registry);
    expect(invalid[0]).toMatchObject(fallbackCardAppearance);
    state.objects[0] = { ...object, presentation: present(contract, null) };
    expect(workbenchNodes(state, invalid, registry)[0]).toMatchObject({ width: 560, height: 640 });
  });

  it("uses module minimum dimensions independently of viewport zoom", () => {
    const state = snapshot();
    state.views[0].size = { width: 300, height: 200 };
    state.viewport.zoom = 0.25;
    expect(workbenchNodes(state, [], registry)[0]).toMatchObject({ width: 480, height: 480 });
  });
});
