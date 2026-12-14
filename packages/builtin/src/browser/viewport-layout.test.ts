import { describe, expect, it } from "vitest";
import { computeCanvasFit, mapClientToLogical, resolveViewportSelectionKey } from "./viewport-layout.ts";

describe("viewport-layout", () => {
  it("resolves toolbar selection keys for auto, built-in presets, and custom sizes", () => {
    expect(resolveViewportSelectionKey("auto", { width: 390, height: 844 })).toBe("auto");
    expect(resolveViewportSelectionKey("fixed", { width: 390, height: 844 })).toBe("mobile");
    expect(resolveViewportSelectionKey("fixed", { width: 768, height: 1024 })).toBe("tablet");
    expect(resolveViewportSelectionKey("fixed", { width: 1280, height: 720 })).toBe("desktop");
    expect(resolveViewportSelectionKey("fixed", { width: 1440, height: 900 })).toBe("custom");
  });

  it("fills stage 1:1 in auto mode and preserves aspect ratio without upscaling in fixed mode", () => {
    expect(computeCanvasFit("auto", { width: 640, height: 460 }, { width: 390, height: 844 })).toEqual({
      displayWidth: 640,
      displayHeight: 460,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
    });

    // Tall mobile viewport inside a 640x460 card -> constrained by height (460 - 32 = 428)
    const mobileFit = computeCanvasFit("fixed", { width: 640, height: 460 }, { width: 390, height: 844 });
    expect(mobileFit.scale).toBeLessThan(1);
    expect(mobileFit.displayHeight).toBe(428);
    expect(mobileFit.displayWidth).toBe(Math.round(390 * (428 / 844)));
    expect(mobileFit.offsetY).toBe(16);
    expect(mobileFit.offsetX).toBe(Math.floor((640 - mobileFit.displayWidth) / 2));

    // Smaller fixed viewport inside a large Detail Island -> never upscales past 100%
    const unscaled = computeCanvasFit("fixed", { width: 1600, height: 1200 }, { width: 390, height: 844 });
    expect(unscaled.scale).toBe(1);
    expect(unscaled.displayWidth).toBe(390);
    expect(unscaled.displayHeight).toBe(844);
    expect(unscaled.offsetX).toBe(Math.floor((1600 - 390) / 2));
    expect(unscaled.offsetY).toBe(Math.floor((1200 - 844) / 2));
  });

  it("maps scaled canvas client coordinates accurately into logical viewport pixels", () => {
    const rect = { left: 100, top: 50, width: 195, height: 422 }; // 50% scale of 390x844
    expect(mapClientToLogical(100, 50, rect, { width: 390, height: 844 })).toEqual({ x: 0, y: 0 });
    expect(mapClientToLogical(197.5, 261, rect, { width: 390, height: 844 })).toEqual({ x: 195, y: 422 });
    expect(mapClientToLogical(295, 472, rect, { width: 390, height: 844 })).toEqual({ x: 390, y: 844 });
    // Out-of-bounds coordinates clamp cleanly
    expect(mapClientToLogical(50, 10, rect, { width: 390, height: 844 })).toEqual({ x: 0, y: 0 });
    expect(mapClientToLogical(100, 50, { left: 0, top: 0, width: 0, height: 100 }, { width: 390, height: 844 })).toBeNull();
  });
});
