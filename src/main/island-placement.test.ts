import { expect, it } from "vitest";
import { dragPosition, islandPlacement } from "./island-placement.ts";

const area = { x: 60, y: 24, width: 1000, height: 800 };

it("keeps the same relative center on a wider work area with a different origin", () => {
  const saved = dragPosition(0.5, 200, 320, area.width);
  const { bounds, offset } = islandPlacement({ ...area, x: -2000, width: 2000 }, saved);
  expect(bounds.x + bounds.width / 2 + offset).toBe(-600);
  expect(bounds.y).toBe(24);
});

it("lets the compact surface reach either edge without moving the stage offscreen", () => {
  const left = islandPlacement(area, dragPosition(0.5, -800, 320, area.width));
  expect(left.bounds.x).toBe(60);
  expect(left.bounds.width / 2 + left.offset).toBe(160);
  const right = islandPlacement(area, dragPosition(0.5, 800, 320, area.width));
  expect(right.bounds.x + right.bounds.width).toBe(1060);
  expect(right.bounds.width / 2 - right.offset).toBe(160);
});

it("starts dragging at the visible center after the surface grows at the edge", () => {
  expect(dragPosition(0.04, 30, 400, 1000)).toBe(0.23);
  expect(dragPosition(0.96, -30, 400, 1000)).toBe(0.77);
});

it("preserves the saved anchor when the surface fills a narrow display", () => {
  expect(dragPosition(0.7, -150, 400, 360)).toBe(0.7);
  const { bounds } = islandPlacement({ ...area, width: 360 }, 0.7);
  expect(bounds.x).toBe(60);
  expect(bounds.width).toBe(360);
});
