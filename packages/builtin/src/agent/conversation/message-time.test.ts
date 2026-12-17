import { describe, expect, it } from "vitest";
import { elapsedMessageUnit, formatRelativeMessageTime, messageTimeOptions } from "./message-time";

const format = (date: Date, now: Date) => new Intl.DateTimeFormat("en-GB", {
  ...messageTimeOptions(date, now), hourCycle: "h23",
}).format(date);

describe("Message timestamp calendar context", () => {
  it("omits the date for earlier times on the same local day", () => {
    expect(format(new Date(2026, 6, 21, 0, 5), new Date(2026, 6, 21, 23, 50))).toBe("00:05");
  });

  it("includes the date across local midnight even when only minutes have elapsed", () => {
    expect(format(new Date(2026, 6, 20, 23, 59), new Date(2026, 6, 21, 0, 1))).toBe("20 Jul, 23:59");
  });

  it("distinguishes equal day numbers in different months", () => {
    expect(format(new Date(2026, 5, 21, 14, 32), new Date(2026, 6, 21, 14, 32))).toBe("21 Jun, 14:32");
  });

  it("includes the year rather than treating a matching month and day as today", () => {
    expect(format(new Date(2025, 6, 21, 14, 32), new Date(2026, 6, 21, 14, 32))).toBe("21 Jul 2025, 14:32");
  });
});

describe("Relative message timestamps", () => {
  const now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const ago = (seconds: number) => now - seconds * 1000;

  it("picks the largest whole elapsed unit at each boundary", () => {
    expect(elapsedMessageUnit(ago(0), now)).toBeNull();
    expect(elapsedMessageUnit(ago(59), now)).toBeNull();
    expect(elapsedMessageUnit(ago(60), now)).toEqual({ value: 1, unit: "minute" });
    expect(elapsedMessageUnit(ago(3_599), now)).toEqual({ value: 59, unit: "minute" });
    expect(elapsedMessageUnit(ago(3_600), now)).toEqual({ value: 1, unit: "hour" });
    expect(elapsedMessageUnit(ago(6 * 86_400 + 86_399), now)).toEqual({ value: 6, unit: "day" });
    expect(elapsedMessageUnit(ago(7 * 86_400), now)).toEqual({ value: 1, unit: "week" });
    expect(elapsedMessageUnit(ago(30 * 86_400), now)).toEqual({ value: 1, unit: "month" });
    expect(elapsedMessageUnit(ago(365 * 86_400), now)).toEqual({ value: 1, unit: "year" });
  });

  it("treats timestamps ahead of the local clock as just now", () => {
    expect(elapsedMessageUnit(now + 30_000, now)).toBeNull();
    expect(formatRelativeMessageTime("en", now + 30_000, now, "just now")).toBe("just now");
  });

  it("formats short localized relative timestamps across recent and older messages", () => {
    expect(formatRelativeMessageTime("en", ago(30), now, "just now")).toBe("just now");
    expect(formatRelativeMessageTime("en", ago(5 * 60), now, "just now")).toBe("5 min. ago");
    expect(formatRelativeMessageTime("en", ago(86_400), now, "just now")).toBe("yesterday");
    expect(formatRelativeMessageTime("en", ago(2 * 365 * 86_400), now, "just now")).toBe("2 yr. ago");

    expect(formatRelativeMessageTime("zh-Hans", ago(30), now, "刚刚")).toBe("刚刚");
    expect(formatRelativeMessageTime("zh-Hans", ago(5 * 60), now, "刚刚")).toBe("5分钟前");
    expect(formatRelativeMessageTime("zh-Hans", ago(86_400), now, "刚刚")).toBe("昨天");
    expect(formatRelativeMessageTime("zh-Hans", ago(2 * 365 * 86_400), now, "刚刚")).toBe("2年前");
  });
});
