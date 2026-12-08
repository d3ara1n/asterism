import { describe, expect, it } from "vitest";
import { islandDisplayLabels } from "./island-navigation";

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
});
