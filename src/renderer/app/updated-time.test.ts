import { describe, expect, it } from "vitest";
import { elapsedUnit, formatUpdatedTime } from "./updated-time.ts";

const now = Date.parse("2025-06-01T12:00:00Z");
const ago = (seconds: number) => now - seconds * 1000;

describe("Session updated time", () => {
  it("rounds down to the largest whole unit, so a unit appears only once fully elapsed", () => {
    expect(elapsedUnit(ago(59), now)).toEqual({ value: 0, unit: "second" });
    expect(elapsedUnit(ago(60), now)).toEqual({ value: 1, unit: "minute" });
    expect(elapsedUnit(ago(3_599), now)).toEqual({ value: 59, unit: "minute" });
    expect(elapsedUnit(ago(3_600), now)).toEqual({ value: 1, unit: "hour" });
    expect(elapsedUnit(ago(6 * 86_400 + 86_399), now)).toEqual({ value: 6, unit: "day" });
    expect(elapsedUnit(ago(7 * 86_400), now)).toEqual({ value: 1, unit: "week" });
  });

  // A commit observed after the last clock tick lies ahead of the rendered clock.
  it("treats instants ahead of the clock as just now", () => {
    expect(elapsedUnit(now + 30_000, now)).toEqual({ value: 0, unit: "second" });
    expect(formatUpdatedTime("en", now + 30_000, now)).toBe("now");
  });

  it("labels elapsed units as past values", () => {
    expect(formatUpdatedTime("en", ago(5 * 60), now)).toBe("5m ago");
    expect(formatUpdatedTime("zh-CN", ago(86_400), now)).toBe("1天前");
  });
});
