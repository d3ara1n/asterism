import { describe, expect, it } from "vitest";
import { clampPeelCorner, clipConvexPolygon, computePeelGeometry } from "./sticker-peel-geometry";

function parseMatrix(matrix: string): [number, number, number, number, number, number] {
  const match = /^matrix\(([^)]+)\)$/u.exec(matrix);
  if (!match) throw new Error(`Invalid matrix string: ${matrix}`);
  const values = match[1]!.split(",").map(v => Number.parseFloat(v.trim()));
  if (values.length !== 6 || values.some(Number.isNaN)) throw new Error(`Invalid matrix values: ${matrix}`);
  return values as [number, number, number, number, number, number];
}

function applyMatrix(matrix: string, x: number, y: number): { x: number; y: number } {
  const [a, b, c, d, tx, ty] = parseMatrix(matrix);
  return { x: a * x + c * y + tx, y: b * x + d * y + ty };
}

describe("sticker peel geometry", () => {
  it("stays inactive when the corner has not moved past the peel threshold or is pushed outside", () => {
    const flat = computePeelGeometry(80, { x: 80, y: 0 });
    expect(flat.active).toBe(false);
    expect(flat.frontClipPath).toBeNull();
    expect(flat.progress).toBe(0);

    const outside = computePeelGeometry(80, { x: 110, y: -20 });
    expect(outside.active).toBe(false);
    expect(outside.corner).toEqual({ x: 80, y: 0 });
  });

  it("clamps targets into the peel quadrant relative to the top-right corner", () => {
    expect(clampPeelCorner(100, { x: 130, y: 40 })).toEqual({ x: 100, y: 40 });
    expect(clampPeelCorner(100, { x: 60, y: -15 })).toEqual({ x: 60, y: 0 });
  });

  it("reflects the origin corner exactly onto the pulled corner while keeping crease points fixed", () => {
    const size = 100;
    const pulled = { x: 60, y: 40 };
    const geom = computePeelGeometry(size, pulled);

    expect(geom.active).toBe(true);
    expect(geom.peelDepth).toBeCloseTo(Math.hypot(-40, 40) / 2, 4);

    // Top-right corner (100, 0) reflects directly onto the pulled tip (60, 40).
    const reflectedOrigin = applyMatrix(geom.backTransform, size, 0);
    expect(reflectedOrigin.x).toBeCloseTo(pulled.x, 2);
    expect(reflectedOrigin.y).toBeCloseTo(pulled.y, 2);

    // Crease intersections (60, 0) and (100, 40) stay fixed under reflection.
    const topHit = applyMatrix(geom.backTransform, 60, 0);
    expect(topHit.x).toBeCloseTo(60, 2);
    expect(topHit.y).toBeCloseTo(0, 2);

    const rightHit = applyMatrix(geom.backTransform, 100, 40);
    expect(rightHit.x).toBeCloseTo(100, 2);
    expect(rightHit.y).toBeCloseTo(40, 2);
  });

  it("handles pure horizontal and vertical peels without degenerate polygons", () => {
    const horizontal = computePeelGeometry(100, { x: 40, y: 0 });
    expect(horizontal.active).toBe(true);
    // Vertical crease at x = 70 reflects (100, 0) to (40, 0) and (100, 100) to (40, 100).
    expect(applyMatrix(horizontal.backTransform, 100, 100)).toEqual({ x: 40, y: 100 });
    expect(horizontal.frontClipPath).toContain("70.00px 0.00px");

    const vertical = computePeelGeometry(100, { x: 100, y: 50 });
    expect(vertical.active).toBe(true);
    // Horizontal crease at y = 25 reflects (0, 0) to (0, 50).
    expect(applyMatrix(vertical.backTransform, 0, 0)).toEqual({ x: 0, y: 50 });
    expect(vertical.frontClipPath).toContain("0.00px 25.00px");
  });

  it("reaches progress 1 at the opposite corner and empties the front polygon once peeled past it", () => {
    const half = computePeelGeometry(100, { x: 0, y: 100 });
    expect(half.progress).toBeCloseTo(1, 5);
    expect(half.creaseMidpoint.x).toBeCloseTo(50, 2);
    expect(half.creaseMidpoint.y).toBeCloseTo(50, 2);

    const past = computePeelGeometry(100, { x: -120, y: 220 });
    expect(past.progress).toBeGreaterThan(2);
    expect(past.frontClipPath).toBe("polygon(0px 0px, 0px 0px, 0px 0px)");
  });

  it("deduplicates coincident vertices when the crease passes directly through square corners", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const normal = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };
    const front = clipConvexPolygon(square, { x: 50, y: 50 }, normal, true);
    const back = clipConvexPolygon(square, { x: 50, y: 50 }, normal, false);
    expect(front).toHaveLength(3);
    expect(back).toHaveLength(3);
  });
});
