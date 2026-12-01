import { describe, expect, it } from "vitest";
import { diffStatBlocks } from "./diff-stat.ts";

describe("diff stat blocks", () => {
  it("uses one block per line while the total fits the bar", () => {
    expect(diffStatBlocks(2, 1)).toEqual({ added: 2, removed: 1 });
  });

  it("keeps a small side visible beside a dominant one", () => {
    expect(diffStatBlocks(1000, 1)).toEqual({ added: 4, removed: 1 });
  });

  it("trims rounding overflow back to the bar width", () => {
    expect(diffStatBlocks(5, 5)).toEqual({ added: 3, removed: 2 });
  });
});
