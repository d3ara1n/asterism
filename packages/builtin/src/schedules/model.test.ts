import { afterEach, describe, expect, it, vi } from "vitest";
import type { AlarmData, TimerData } from "./contract.ts";
import { alarmToModel, localIso, spanText, timerStatusToModel } from "./model.ts";
import { remainingFraction, weekdayPattern } from "./time.ts";

const timer: TimerData = { durationSeconds: 1500, repeat: false, message: "Check the build.", nextAt: null, remainingMs: 1_500_000 };
afterEach(() => vi.unstubAllEnvs());

describe("schedule model receipts", () => {
  it("writes local time with the computer's UTC offset, including negative half-hour offsets", () => {
    vi.stubEnv("TZ", "Asia/Shanghai");
    expect(localIso(Date.parse("2026-05-21T06:32:05Z"))).toBe("2026-05-21T14:32:05+08:00");
    vi.stubEnv("TZ", "America/St_Johns");
    expect(localIso(Date.parse("2026-01-10T12:00:00Z"))).toBe("2026-01-10T08:30:00-03:30");
  });

  it("rounds partial seconds up, as the countdown displays them", () => {
    expect(spanText(761_200)).toBe("12m42s");
    expect(spanText(3_600_000)).toBe("1h");
    expect(spanText(0)).toBe("0s");
  });

  it("distinguishes a paused countdown from a stopped one at full duration and a finished one", () => {
    expect(timerStatusToModel({ ...timer, remainingMs: 761_000 })).toBe("Paused; 12m41s left.");
    expect(timerStatusToModel(timer)).toBe("Stopped; 25m left.");
    expect(timerStatusToModel({ ...timer, remainingMs: 0 })).toBe("Finished.");
  });

  it("lists alarm weekdays Monday first with Sunday last, naming the working week", () => {
    const alarm: AlarmData = { time: "09:30", weekdays: [0, 3], message: "", enabled: false, nextAt: null };
    expect(alarmToModel(alarm)).toBe("Disabled. 09:30 on Wednesday, Sunday. No message set.");
    expect(alarmToModel({ ...alarm, weekdays: [1, 2, 3, 4, 5] })).toContain("on Monday–Friday.");
  });
});

describe("snapshot calculations", () => {
  it("measures a running countdown from the snapshot time, not the current clock", () => {
    expect(remainingFraction({ ...timer, nextAt: 1_000_000 }, 250_000)).toBe(0.5);
    expect(remainingFraction({ ...timer, nextAt: 1_000_000 }, 2_000_000)).toBe(0);
  });

  it("shows a finished countdown as complete and a paused one by its preserved remainder", () => {
    expect(remainingFraction({ ...timer, remainingMs: 0 }, 0)).toBe(1);
    expect(remainingFraction({ ...timer, remainingMs: 375_000 }, 0)).toBe(0.25);
  });

  it("names weekday sets regardless of order and lists other selections", () => {
    expect(weekdayPattern([5, 4, 3, 2, 1])).toBe("weekdays");
    expect(weekdayPattern([6, 0])).toBe("weekends");
    expect(weekdayPattern([1, 3, 5])).toBeNull();
  });
});
