export type ObstacleRect = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Vec2 = readonly [number, number];

const commandPattern = /([MLCQ])([^MLCQ]*)/gi;
const numberPattern = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** Sample an SVG path composed of absolute M/L/C/Q commands into polyline vertices for collision checks. */
export function sampleSvgPath(path: string, bezierSteps = 16): Vec2[] {
  const points: Vec2[] = [];
  let cx = 0;
  let cy = 0;
  for (const match of path.matchAll(commandPattern)) {
    const command = match[1]!.toUpperCase();
    const values = match[2]!.match(numberPattern)?.map(Number) ?? [];
    if (command === "M") {
      for (let i = 0; i + 1 < values.length; i += 2) {
        cx = values[i]!;
        cy = values[i + 1]!;
        points.push([cx, cy]);
      }
    } else if (command === "L") {
      for (let i = 0; i + 1 < values.length; i += 2) {
        cx = values[i]!;
        cy = values[i + 1]!;
        points.push([cx, cy]);
      }
    } else if (command === "Q") {
      for (let i = 0; i + 3 < values.length; i += 4) {
        const [x0, y0] = [cx, cy];
        const [x1, y1, x2, y2] = [values[i]!, values[i + 1]!, values[i + 2]!, values[i + 3]!];
        const steps = 4;
        for (let step = 1; step <= steps; step++) {
          const t = step / steps;
          const u = 1 - t;
          points.push([u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2]);
        }
        cx = x2;
        cy = y2;
      }
    } else if (command === "C") {
      for (let i = 0; i + 5 < values.length; i += 6) {
        const [x0, y0] = [cx, cy];
        const [x1, y1, x2, y2, x3, y3] = [
          values[i]!, values[i + 1]!, values[i + 2]!, values[i + 3]!, values[i + 4]!, values[i + 5]!,
        ];
        for (let step = 1; step <= bezierSteps; step++) {
          const t = step / bezierSteps;
          const u = 1 - t;
          const u2 = u * u;
          const t2 = t * t;
          points.push([
            u2 * u * x0 + 3 * u2 * t * x1 + 3 * u * t2 * x2 + t2 * t * x3,
            u2 * u * y0 + 3 * u2 * t * y1 + 3 * u * t2 * y2 + t2 * t * y3,
          ]);
        }
        cx = x3;
        cy = y3;
      }
    }
  }
  return points;
}

/** Liang-Barsky segment-vs-AABB intersection check with uniform obstacle padding. */
export function segmentIntersectsRect(
  ax: number, ay: number, bx: number, by: number, rect: ObstacleRect, padding: number,
): boolean {
  const minX = rect.x - padding;
  const maxX = rect.x + rect.width + padding;
  const minY = rect.y - padding;
  const maxY = rect.y + rect.height + padding;
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, ax - minX) && clip(dx, maxX - ax) && clip(-dy, ay - minY) && clip(dy, maxY - ay);
}

/** True when a native connection path clips any visible card other than its own endpoints. */
export function isNativePathBlocked(
  path: string,
  obstacles: readonly ObstacleRect[],
  sourceId: string,
  targetId: string,
  padding: number,
): boolean {
  const candidates = obstacles.filter(rect => rect.id !== sourceId && rect.id !== targetId);
  if (!candidates.length) return false;
  const points = sampleSvgPath(path);
  if (points.length < 2) return false;
  let pathMinX = Infinity;
  let pathMaxX = -Infinity;
  let pathMinY = Infinity;
  let pathMaxY = -Infinity;
  for (const [x, y] of points) {
    if (x < pathMinX) pathMinX = x;
    if (x > pathMaxX) pathMaxX = x;
    if (y < pathMinY) pathMinY = y;
    if (y > pathMaxY) pathMaxY = y;
  }
  for (const rect of candidates) {
    if (
      pathMaxX < rect.x - padding || pathMinX > rect.x + rect.width + padding
      || pathMaxY < rect.y - padding || pathMinY > rect.y + rect.height + padding
    ) continue;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      if (segmentIntersectsRect(ax, ay, bx, by, rect, padding)) return true;
    }
  }
  return false;
}
