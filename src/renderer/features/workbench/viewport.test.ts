import { describe, expect, it } from "vitest";
import { cardDetailZoom, cardPresentation, locateViewport, overviewMinZoom } from "./viewport";

describe("Card detail presentation", () => {
  const screen = { width: 800, height: 600 };

  it("uses the transformed far edge of a card and wakes it before it enters the viewport", () => {
    const card = { x: -1800, y: 100, width: 800, height: 400 };
    // At half scale the right edge moves from -400 to -10 to +10 screen pixels.
    expect(cardPresentation(card, { ...screen, transform: [100, 0, 0.5] })).toBe("offscreen");
    expect(cardPresentation(card, { ...screen, transform: [490, 0, 0.5] })).toBe("detail");
    expect(cardPresentation(card, { ...screen, transform: [510, 0, 0.5] })).toBe("detail");
    expect(cardPresentation(card, { ...screen, transform: [510, 900, 0.5] })).toBe("offscreen");
  });

  it("suppresses detail in overview but activates it at the zoom chosen by detail navigation", () => {
    const card = { x: 0, y: 0, width: 4000, height: 3000 };
    const mode = (intent: "detail" | "fit") => {
      const { x, y, zoom } = locateViewport(card, screen.width, screen.height, intent);
      return cardPresentation(card, { ...screen, transform: [x, y, zoom] });
    };
    expect(mode("fit")).toBe("overview");
    expect(mode("detail")).toBe("detail");
    expect(cardPresentation(card, { width: 0, height: 0, transform: [0, 0, cardDetailZoom] })).toBe("offscreen");
  });
});

describe("Canvas overview fitting", () => {
  it("centers an oversized card at detail zoom while ordinary framing still fits it in full", () => {
    const bounds = { x: -400, y: 120, width: 2400, height: 1600 };
    const { x, y, zoom } = locateViewport(bounds, 720, 480, "detail");
    expect(zoom).toBeGreaterThanOrEqual(0.35);
    expect(x + 800 * zoom).toBeCloseTo(360);
    expect(y + 920 * zoom).toBeCloseTo(240);
    expect(locateViewport(bounds, 720, 480).zoom * bounds.width).toBeLessThanOrEqual(720);
  });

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
