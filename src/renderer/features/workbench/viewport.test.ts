import { describe, expect, it } from "vitest";
import { locateViewport, overviewMinZoom } from "./viewport";

describe("Canvas overview fitting", () => {
  it("reserves proportional space on both sides when locating a wide target", () => {
    const bounds = { x: 0, y: 0, width: 2000, height: 200 };
    for (const width of [560, 1120]) {
      const { x, zoom } = locateViewport(bounds, width, 700);
      // A 1000-unit target sits inside a 1120-unit frame, with pixel rounding on each side.
      const margin = width * 60 / 1120;
      expect(Math.abs(x - margin)).toBeLessThanOrEqual(1);
      expect(Math.abs(width - x - bounds.width * zoom - margin)).toBeLessThanOrEqual(1);
    }
  });

  it("frames distant scattered objects together, supports overview in a narrow viewport, and retains margin in the dynamic minimum", () => {
    const bounds = { x: -100_000, y: -50_000, width: 200_560, height: 100_640 };
    const width = 1000, height = 700;
    const minZoom = overviewMinZoom(bounds, width, height);
    const viewport = locateViewport(bounds, width, height);
    expect(minZoom).toBeLessThan(0.05);
    expect(minZoom).toBeLessThan(viewport.zoom);
    expect(bounds.x * viewport.zoom + viewport.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y * viewport.zoom + viewport.y).toBeGreaterThanOrEqual(0);
    expect((bounds.x + bounds.width) * viewport.zoom + viewport.x).toBeLessThanOrEqual(width);
    expect((bounds.y + bounds.height) * viewport.zoom + viewport.y).toBeLessThanOrEqual(height);
    expect(overviewMinZoom(bounds, 440, height)).toBeLessThan(minZoom);
    const narrow = locateViewport(bounds, 440, height);
    expect((bounds.x + bounds.width) * narrow.zoom + narrow.x).toBeLessThanOrEqual(440);
  });
});
