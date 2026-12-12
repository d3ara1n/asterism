import { EdgeChangeset } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { connectionEdges, edgeSelection, layoutPorts, type WorkbenchEdge } from "./connections";

const a = { id: "a", position: { x: 0, y: 0 } };
const b = { id: "b", position: { x: 800, y: 0 } };
const forward = { resourceId: "a", receiverId: "b" };
const reverse = { resourceId: "b", receiverId: "a" };
const ids = ["a", "b"];

describe("Workbench connections", () => {
  it("merges active directions without losing either unlink target or changing identity on reversal", () => {
    const mutual = connectionEdges(ids, [forward, reverse], "default", true, []);
    expect(mutual).toHaveLength(1);
    expect(mutual[0].data?.links).toEqual([forward, reverse]);
    const remaining = connectionEdges(ids, [reverse], "default", true, mutual);
    expect(remaining[0]).toMatchObject({ id: mutual[0].id, source: "b", target: "a" });
  });

  it("keeps a held direction distinct from an active link between the same cards", () => {
    const edges = connectionEdges(ids, [forward, { ...reverse, holds: 2 }], "default", true, []);
    expect(edges).toHaveLength(2);
    expect(edges[1].id).not.toBe(edges[0].id);
    expect(edges[1]).toMatchObject({ selectable: false, deletable: false, data: { links: [{ holds: 2 }] } });
  });

  it("drops selection when a card hides and its connection leaves the graph", () => {
    const [edge] = connectionEdges(ids, [forward], "default", true, []);
    const hidden = connectionEdges(["a"], [forward], "default", true, [{ ...edge, selected: true }]);
    expect(hidden).toHaveLength(0);
    expect(connectionEdges(ids, [forward], "default", true, hidden)[0].selected).toBe(false);
  });

  it("box selection clears previous edge selection without selecting incident links for deletion", () => {
    const changes = new EdgeChangeset<WorkbenchEdge>([
      { type: "select", id: "old", selected: false },
      { type: "select", id: "incident", selected: true },
    ]);
    expect(edgeSelection(changes, true).toArray()).toEqual([{ type: "select", id: "old", selected: false }]);
    expect(edgeSelection(changes, false).getForElement("incident")).toEqual([{ type: "select", id: "incident", selected: true }]);
  });
});

describe("Local card handles", () => {
  const edge = { source: "a", target: "b", edgeId: "ab", sourceHandle: "ab", targetHandle: "ab" };
  it("faces the neighbor on both cards and changes sides without reversing the link", () => {
    const left = { ...b, position: { x: -800, y: 0 } };
    expect(layoutPorts(a, [b], [edge]).find(p => p.id === "ab")?.side).toBe("right");
    expect(layoutPorts(b, [a], [edge]).find(p => p.id === "ab")?.side).toBe("left");
    expect(layoutPorts(a, [left], [edge]).find(p => p.id === "ab")?.side).toBe("left");
  });

  it("distributes shared-side handles in neighbor order, including incoming links", () => {
    const c = { id: "c", position: { x: 800, y: -100 } };
    const incoming = { source: "c", target: "a", edgeId: "ca", sourceHandle: "ca", targetHandle: "ca" };
    const ports = layoutPorts(a, [b, c], [edge, incoming]);
    expect(ports.filter(p => p.side === "right")).toEqual([
      { side: "right", id: "ca", offset: 1 / 3 },
      { side: "right", id: "ab", offset: 2 / 3 },
    ]);
  });
});
