export interface PeelPoint {
  x: number;
  y: number;
}

export interface PeelGeometry {
  /** Whether the corner has lifted far enough to render the fold and back flap. */
  active: boolean;
  /** Normalized peel travel: 0 at rest, 1 when the peeled tip reaches the opposite corner (0, size). */
  progress: number;
  /** Clamped position of the peeled top-right corner tip. */
  corner: PeelPoint;
  /** Perpendicular distance from the crease line to the peeled corner tip (in px). */
  peelDepth: number;
  /** CSS polygon clip-path for the remaining front sticker surface, or null when completely flat. */
  frontClipPath: string | null;
  /** CSS polygon clip-path for the peeled section in unreflected sticker coordinates. */
  backClipPath: string;
  /** CSS 2D reflection matrix across the crease line, mapping the peeled corner onto `corner`. */
  backTransform: string;
  /** Midpoint of the visible crease segment inside the sticker bounds (falls back to fold midpoint). */
  creaseMidpoint: PeelPoint;
  /** CSS rotation angle (deg) aligning local +Y from the crease toward the unreflected origin corner. */
  backShadingAngleDeg: number;
  /** CSS rotation angle (deg) aligning local +Y from the crease into the remaining front sticker. */
  frontShadowAngleDeg: number;
}

const EPSILON = 1e-4;
const ACTIVE_DISTANCE = 0.5;
const EMPTY_POLYGON = "polygon(0px 0px, 0px 0px, 0px 0px)";

/** Clamp a raw corner target into the peel half-space (left/down from the top-right corner). */
export function clampPeelCorner(size: number, target: PeelPoint): PeelPoint {
  return {
    x: Math.min(size, target.x),
    y: Math.max(0, target.y),
  };
}

/**
 * Clip a convex polygon against the half-plane `sign * ((P - origin) · normal) >= 0`.
 * Used to split the square sticker along the perpendicular bisector crease.
 */
export function clipConvexPolygon(
  polygon: readonly PeelPoint[],
  origin: PeelPoint,
  normal: PeelPoint,
  keepPositive: boolean,
): PeelPoint[] {
  if (polygon.length === 0) return [];
  const sign = keepPositive ? 1 : -1;
  const dist = (p: PeelPoint) => sign * ((p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y);

  const output: PeelPoint[] = [];
  const pushUnique = (point: PeelPoint) => {
    const prev = output[output.length - 1];
    if (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < EPSILON) return;
    output.push(point);
  };

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const da = dist(a);
    const db = dist(b);
    const aInside = da >= -EPSILON;
    const bInside = db >= -EPSILON;

    if (aInside && bInside) {
      pushUnique(b);
    } else if (aInside && !bInside) {
      const t = da / (da - db);
      pushUnique({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    } else if (!aInside && bInside) {
      const t = da / (da - db);
      pushUnique({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      pushUnique(b);
    }
  }

  if (output.length > 1) {
    const first = output[0]!;
    const last = output[output.length - 1]!;
    if (Math.hypot(first.x - last.x, first.y - last.y) < EPSILON) output.pop();
  }

  return output.length >= 3 ? output : [];
}

function formatPolygon(points: readonly PeelPoint[]): string {
  if (points.length < 3) return EMPTY_POLYGON;
  return `polygon(${points.map(p => `${p.x.toFixed(2)}px ${p.y.toFixed(2)}px`).join(", ")})`;
}

/**
 * Compute exact three-layer corner-peel geometry for a square sticker of side `size`
 * peeled from its top-right corner `(size, 0)` toward `targetCorner`.
 */
export function computePeelGeometry(size: number, targetCorner: PeelPoint): PeelGeometry {
  const origin: PeelPoint = { x: size, y: 0 };
  const corner = clampPeelCorner(size, targetCorner);
  const dx = corner.x - origin.x;
  const dy = corner.y - origin.y;
  const distance = Math.hypot(dx, dy);

  if (size <= 0 || distance < ACTIVE_DISTANCE) {
    return {
      active: false,
      progress: 0,
      corner: origin,
      peelDepth: 0,
      frontClipPath: null,
      backClipPath: EMPTY_POLYGON,
      backTransform: "matrix(1, 0, 0, 1, 0, 0)",
      creaseMidpoint: origin,
      backShadingAngleDeg: -135,
      frontShadowAngleDeg: 45,
    };
  }

  // Unit normal pointing from the original corner toward the pulled tip (into the remaining sticker).
  const nx = dx / distance;
  const ny = dy / distance;
  const foldMid: PeelPoint = { x: (origin.x + corner.x) / 2, y: (origin.y + corner.y) / 2 };

  const square: PeelPoint[] = [
    { x: 0, y: 0 },
    { x: size, y: 0 },
    { x: size, y: size },
    { x: 0, y: size },
  ];

  const frontPoly = clipConvexPolygon(square, foldMid, { x: nx, y: ny }, true);
  const backPoly = clipConvexPolygon(square, foldMid, { x: nx, y: ny }, false);

  // 2D Householder reflection across the crease line (X - foldMid) · n = 0:
  // X' = (I - 2 n n^T) X + 2 (foldMid · n) n
  const k = 2 * (foldMid.x * nx + foldMid.y * ny);
  const a = 1 - 2 * nx * nx;
  const b = -2 * nx * ny;
  const d = 1 - 2 * ny * ny;
  const tx = k * nx;
  const ty = k * ny;

  // Locate where the crease intersects the sticker bounds for accurate shading placement.
  const creaseHits = backPoly.filter(p => Math.abs((p.x - foldMid.x) * nx + (p.y - foldMid.y) * ny) < 0.25);
  const creaseMidpoint = creaseHits.length >= 2
    ? { x: (creaseHits[0]!.x + creaseHits[1]!.x) / 2, y: (creaseHits[0]!.y + creaseHits[1]!.y) / 2 }
    : foldMid;

  // CSS rotate(theta) maps local (0, 1) to (-sin(theta), cos(theta)).
  // Align local +Y with (-nx, -ny) on the unreflected back flap (toward the corner tip),
  // and with (nx, ny) on the front sticker (casting shadow onto the remaining face).
  const backShadingAngleDeg = (Math.atan2(nx, -ny) * 180) / Math.PI;
  const frontShadowAngleDeg = (Math.atan2(-nx, ny) * 180) / Math.PI;

  return {
    active: true,
    progress: distance / (Math.SQRT2 * size),
    corner,
    peelDepth: distance / 2,
    frontClipPath: formatPolygon(frontPoly),
    backClipPath: formatPolygon(backPoly),
    backTransform: `matrix(${a.toFixed(6)}, ${b.toFixed(6)}, ${b.toFixed(6)}, ${d.toFixed(6)}, ${tx.toFixed(2)}, ${ty.toFixed(2)})`,
    creaseMidpoint,
    backShadingAngleDeg,
    frontShadowAngleDeg,
  };
}
