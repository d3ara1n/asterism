import { describe, expect, it } from "vitest";
import { characterCount, formatCount } from "./format-count";

it("counts code points across detail blocks without adding characters for their visual separation", () => {
  expect(characterCount("中😀a")).toBe(3);
  expect(characterCount(["中😀a", "", "\nb"])).toBe(5);
});

// Read-only token/character counts use English compact K/M/B/T, with symbols independent of the UI language.
describe("Compact abbreviations for read-only counts", () => {
  it("leaves values below one thousand unabbreviated and uses fixed English compact symbols for larger values", () => {
    expect([0, 999, 1_000, 128_000, 1_000_000, 1_000_000_000, 1_000_000_000_000].map(value => formatCount(value)))
      .toEqual(["0", "999", "1K", "128K", "1M", "1B", "1T"]);
  });

  it("retains at most one decimal place and lets the formatter advance the magnitude when rounding carries", () => {
    expect(formatCount(1_234_567)).toBe("1.2M");
    expect(formatCount(999_950)).toBe("1M");
  });

  it("preserves the direction of diagnostic deltas and omits the plus sign for zero", () => {
    expect(formatCount(1_200, "exceptZero")).toBe("+1.2K");
    expect(formatCount(-1_200, "exceptZero")).toBe("-1.2K");
    expect(formatCount(0, "exceptZero")).toBe("0");
  });
});
