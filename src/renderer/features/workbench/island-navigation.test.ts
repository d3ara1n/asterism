import { describe, expect, it } from "vitest";
import { countHiddenIslands, islandDisplayLabels } from "./island-navigation";

describe("islandDisplayLabels", () => {
  it("keeps concise labels when all island labels are unique", () => {
    const labels = islandDisplayLabels([
      { id: "1", label: "Agent" },
      { id: "2", label: "index.ts", description: "src/app/index.ts" },
    ]);
    expect(labels.get("1")).toBe("Agent");
    expect(labels.get("2")).toBe("index.ts");
  });

  it("adds the shortest distinguishing parent segments for colliding path descriptions", () => {
    const labels = islandDisplayLabels([
      { id: "1", label: "index.ts", description: "packages/app/src/index.ts" },
      { id: "2", label: "index.ts", description: "packages/sdk/src/index.ts" },
      { id: "3", label: "index.ts", description: "packages/ui/index.ts" },
    ]);
    expect(labels.get("1")).toBe("app/src/index.ts");
    expect(labels.get("2")).toBe("sdk/src/index.ts");
    expect(labels.get("3")).toBe("ui/index.ts");
  });

  it("keeps the concise label when colliding items point to the same path (e.g. file and diff)", () => {
    const labels = islandDisplayLabels([
      { id: "file", label: "App.tsx", description: "src/renderer/app/App.tsx" },
      { id: "diff", label: "App.tsx", description: "src/renderer/app/App.tsx" },
    ]);
    expect(labels.get("file")).toBe("App.tsx");
    expect(labels.get("diff")).toBe("App.tsx");
  });

  it("handles mixed Windows separators and non-path collisions gracefully", () => {
    const labels = islandDisplayLabels([
      { id: "1", label: "config.ts", description: "a\\one\\config.ts" },
      { id: "2", label: "config.ts", description: "b/two/config.ts" },
      { id: "3", label: "config.ts" },
    ]);
    expect(labels.get("1")).toBe("one/config.ts");
    expect(labels.get("2")).toBe("two/config.ts");
    expect(labels.get("3")).toBe("config.ts");
  });

  it("disambiguates a root file colliding with a subdirectory file", () => {
    const labels = islandDisplayLabels([
      { id: "root", label: "index.ts", description: "index.ts" },
      { id: "sub", label: "index.ts", description: "src/index.ts" },
    ]);
    expect(labels.get("root")).toBe("index.ts");
    expect(labels.get("sub")).toBe("src/index.ts");
  });

  it("disambiguates strict-suffix paths without truncating the shorter path", () => {
    const labels = islandDisplayLabels([
      { id: "short", label: "index.ts", description: "src/index.ts" },
      { id: "long", label: "index.ts", description: "packages/app/src/index.ts" },
    ]);
    expect(labels.get("short")).toBe("src/index.ts");
    expect(labels.get("long")).toBe("app/src/index.ts");
  });
});

describe("countHiddenIslands", () => {
  const row = (widths: readonly number[], gap = 2) => {
    let left = 0;
    return widths.map(width => {
      const box = { left, width };
      left += width + gap;
      return box;
    });
  };

  it("never reports hidden items for zero or one island", () => {
    expect(countHiddenIslands({ items: [], scrollLeft: 0, clientWidth: 200, overflowButtonWidth: 0 })).toBe(0);
    expect(countHiddenIslands({ items: row([120]), scrollLeft: 0, clientWidth: 80, overflowButtonWidth: 0 })).toBe(0);
    expect(countHiddenIslands({ items: row([120]), scrollLeft: 0, clientWidth: 120, overflowButtonWidth: 38 })).toBe(0);
  });

  it("returns 0 when all islands fit within the viewport", () => {
    const items = row([100, 100, 100]); // total 304px
    expect(countHiddenIslands({ items, scrollLeft: 0, clientWidth: 304, overflowButtonWidth: 0 })).toBe(0);
    expect(countHiddenIslands({ items, scrollLeft: 0, clientWidth: 400, overflowButtonWidth: 0 })).toBe(0);
  });

  it("counts exact clipped and off-screen items on both sides when scrolled", () => {
    const items = row(Array.from({ length: 10 }, () => 100)); // 0..100, 102..202, ..., 918..1018
    // At scrollLeft 0, clientWidth 304: items 0, 1, 2 fit completely (0..304); items 3..9 are hidden (7).
    expect(countHiddenIslands({ items, scrollLeft: 0, clientWidth: 304, overflowButtonWidth: 38 })).toBe(7);
    // Scrolled into the middle: view [102, 406] fully contains items 1, 2, 3 (102..406); 1 left + 6 right = 7 hidden.
    expect(countHiddenIslands({ items, scrollLeft: 102, clientWidth: 304, overflowButtonWidth: 38 })).toBe(7);
    // Partially clipped on both sides: view [50, 354] fully contains only items 1 and 2 (102..304); 8 hidden.
    expect(countHiddenIslands({ items, scrollLeft: 50, clientWidth: 304, overflowButtonWidth: 38 })).toBe(8);
  });

  it("releases a mounted overflow button without hysteresis once items fit in the reclaimed width", () => {
    const items = row([100, 100, 100]); // total 304px
    // Total available center width was 320px; with a 38px overflow button mounted, list clientWidth is 282px.
    // Because 304 <= 282 + 38, unmounting the button lets all 3 items fit cleanly.
    expect(countHiddenIslands({ items, scrollLeft: 0, clientWidth: 282, overflowButtonWidth: 38 })).toBe(0);
    // If total available width is only 300px (262 + 38), 304 > 301 so the overflow button stays mounted.
    expect(countHiddenIslands({ items, scrollLeft: 0, clientWidth: 262, overflowButtonWidth: 38 })).toBe(1);
  });
});
