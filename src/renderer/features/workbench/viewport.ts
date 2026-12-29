import { getViewportForBounds, type Rect } from "@xyflow/react";
import { minimumViewportZoom } from "@asterism-app/runtime/shared/workbench";

// Fit a frame 12% larger than the target, distributing the extra room equally on both sides.
const locatePadding = `${100 * 0.06 / 1.12}%` as const;
export const defaultOverviewMinZoom = 0.05;
export const cardDetailZoom = 0.35;

/** A detail request favors readable content over fitting an oversized card in full. */
export function locateViewport(bounds: Rect, width: number, height: number, mode: "fit" | "detail" = "fit") {
  return getViewportForBounds(bounds, width, height, mode === "detail" ? cardDetailZoom : minimumViewportZoom, 1, locatePadding);
}

/** Ordinary overview stops at 5%; distant objects allow further zooming out with roughly 20% margin beyond the full graph. */
export function overviewMinZoom(bounds: Rect, width: number, height: number): number {
  if (!width || !height || !bounds.width || !bounds.height) return defaultOverviewMinZoom;
  const fitted = locateViewport(bounds, width, height);
  return Math.max(minimumViewportZoom, Math.min(defaultOverviewMinZoom, fitted.zoom * 0.8));
}
