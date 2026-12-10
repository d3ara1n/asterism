import { afterEach, describe, expect, it } from "vitest";
import {
  WIDGET_INLINE_MAX_HEIGHT,
  WIDGET_INLINE_MIN_HEIGHT,
  cachedWidgetHeight,
  clampInlineWidgetHeight,
  clearWidgetHeightCache,
  rememberWidgetHeight,
  widgetContentHash,
} from "./theme.ts";

describe("widget theme and height cache helpers", () => {
  afterEach(() => {
    clearWidgetHeightCache();
  });

  it("clamps measured heights into the inline widget bounds", () => {
    expect(clampInlineWidgetHeight(0)).toBe(WIDGET_INLINE_MIN_HEIGHT);
    expect(clampInlineWidgetHeight(-20)).toBe(WIDGET_INLINE_MIN_HEIGHT);
    expect(clampInlineWidgetHeight(Number.NaN)).toBe(WIDGET_INLINE_MIN_HEIGHT);
    expect(clampInlineWidgetHeight(24.2)).toBe(WIDGET_INLINE_MIN_HEIGHT);
    expect(clampInlineWidgetHeight(240.3)).toBe(241);
    expect(clampInlineWidgetHeight(1200)).toBe(WIDGET_INLINE_MAX_HEIGHT);
  });

  it("caches clamped heights by content hash and evicts oldest entries past the limit", () => {
    const sample = "<div>hello</div>";
    expect(cachedWidgetHeight(sample)).toBeNull();
    expect(rememberWidgetHeight(sample, 310.1)).toBe(311);
    expect(cachedWidgetHeight(sample)).toBe(311);
    expect(widgetContentHash(sample)).not.toBe(widgetContentHash("<div>world</div>"));

    for (let i = 0; i < 130; i += 1) {
      rememberWidgetHeight(`<div>item-${i}</div>`, 100 + i);
    }
    expect(cachedWidgetHeight(sample)).toBeNull();
    expect(cachedWidgetHeight("<div>item-129</div>")).toBe(229);
  });
});
