import { afterEach, describe, expect, it } from "vitest";
import {
  WIDGET_INLINE_MIN_HEIGHT,
  cachedWidgetHeight,
  clearWidgetHeightCache,
  rememberWidgetHeight,
  widgetContentHash,
} from "./theme.ts";

describe("widget theme and height cache helpers", () => {
  afterEach(() => {
    clearWidgetHeightCache();
  });

  it("keeps a minimum viewport for small or invalid measurements", () => {
    expect(rememberWidgetHeight("small", 24.2)).toBe(WIDGET_INLINE_MIN_HEIGHT);
    expect(rememberWidgetHeight("invalid", Number.NaN)).toBe(WIDGET_INLINE_MIN_HEIGHT);
  });

  it("preserves the full rounded-up height of a tall scene and its subsequent collapse", () => {
    const scene = "<div>scene</div>";
    expect(rememberWidgetHeight(scene, 1800.5)).toBe(1801);
    expect(cachedWidgetHeight(scene)).toBe(1801);
    expect(rememberWidgetHeight(scene, 160)).toBe(160);
    expect(cachedWidgetHeight(scene)).toBe(160);
  });

  it("caches heights by content hash and evicts oldest entries past the limit", () => {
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
