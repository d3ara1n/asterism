import type { Rectangle } from "electron";

/** Anchor the visible center in work-area coordinates. Once the transparent stage reaches
 * an edge, its content can still travel inside it. Expansion never moves the stage. */
export function islandPlacement(area: Rectangle, position: number) {
  const width = Math.min(500, area.width);
  // 30rem of content plus 6rem of chrome at the largest interface density.
  const height = Math.min(576, Math.floor(area.height * 0.8));
  const center = Math.round(position * area.width);
  const left = Math.max(0, Math.min(area.width - width, center - Math.floor(width / 2)));
  return {
    bounds: { x: area.x + left, y: area.y, width, height },
    offset: center - left - width / 2,
  };
}

/** Screen-space deltas start at the visible center, even when a wider compact item
 * or a smaller display has pushed the saved anchor inward. */
export function dragPosition(position: number, delta: number, span: number, width: number) {
  if (width <= span) return position;
  const clamp = (x: number) => Math.max(span / 2, Math.min(width - span / 2, x));
  return clamp(clamp(position * width) + delta) / width;
}
