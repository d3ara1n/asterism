import { describe, expect, it } from "vitest";
import { connectionEdges, layoutPorts } from "./connections";

const nodes = [
  { id: "a", position: { x: 0, y: 0 } },
  { id: "b", position: { x: 800, y: 0 } },
  { id: "c", position: { x: 800, y: 500 } },
];
const forward = { resourceId: "a", receiverId: "b" };
const reverse = { resourceId: "b", receiverId: "a" };
const ids = nodes.map(node => node.id);

describe("Bidirectional connection projection", () => {
  it("merges reverse links into one connection while retaining both directions needed to delete the entire connection", () => {
    const links = [forward, reverse];
    const edges = connectionEdges(ids, links);
    const ports = layoutPorts(nodes, edges);
    expect(edges).toHaveLength(1);
    const edge = edges[0]!;
    expect(edge.data.links).toEqual([forward, reverse]);
    for (const id of ["a", "b"]) {
      expect(ports.get(id)!.filter(port => port.id === edge.id)).toHaveLength(1);
    }
    expect(links).toEqual([forward, reverse]);
  });

  it("preserves connection identity when either direction is added or removed or input is reordered, while one-way links still point to the receiving resource", () => {
    const single = connectionEdges(ids, [forward])[0]!;
    const mutual = connectionEdges(ids, [forward, reverse])[0]!;
    const reordered = connectionEdges(ids, [reverse, forward])[0]!;
    const remaining = connectionEdges(ids, [reverse])[0]!;
    expect(mutual.id).toBe(single.id);
    expect(reordered.id).toBe(single.id);
    expect(remaining.id).toBe(single.id);
    expect(single).toMatchObject({ source: "a", target: "b", data: { links: [forward] } });
    expect(remaining).toMatchObject({ source: "b", target: "a", data: { links: [reverse] } });
  });

  it("merges only the same object pair and hides the entire relationship connection when an endpoint is hidden", () => {
    const other = { resourceId: "a", receiverId: "c" };
    const links = [forward, reverse, other];
    const visible = connectionEdges(ids, links);
    expect(visible).toHaveLength(2);
    expect(visible.flatMap(edge => edge.data.links)).toEqual(links);
    const hidden = connectionEdges(["a", "c"], links);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]!.data.links).toEqual([other]);
  });

  it("moves ports to opposite sides when a neighbor crosses the source without reversing the link", () => {
    const edges = connectionEdges(ids, [forward]);
    const moved = nodes.map(node => node.id === "b" ? { ...node, position: { x: -800, y: 0 } } : node);
    const from = (layout: typeof nodes) => layoutPorts(layout, edges).get("a")!.find(port => port.id === edges[0].id);
    expect(from(nodes)?.side).toBe("right");
    expect(from(moved)?.side).toBe("left");
    expect(edges[0]).toMatchObject({ source: "a", target: "b" });
  });
});
