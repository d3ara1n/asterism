import { describe, expect, it } from "vitest";
import type { QuotaItem } from "@asterism-app/sdk/contracts";
import { formatQuotaCountdown, quotaPace } from "./quota-pace";

const minute = 60_000;
const hour = 3_600_000;
const day = 86_400_000;
const t0 = 1_700_000_000_000;

function ratioQuota(remaining: number, periodSeconds: number | null, resetAt: number | null, mode: QuotaItem["window"]["mode"] = "fixed"): QuotaItem {
  return {
    id: "q",
    label: "Quota",
    type: "quota",
    scope: "plan",
    value: { type: "ratio", remaining },
    window: { mode, periodSeconds, resetAt },
  };
}

function quantityQuota(remaining: number, limit: number, periodSeconds: number, resetAt: number): QuotaItem {
  return {
    id: "q-qty",
    label: "Allowance",
    type: "quota",
    scope: "plan",
    value: { type: "quantity", remaining, limit, unit: { type: "currency", code: "USD" } },
    window: { mode: "rolling", periodSeconds, resetAt },
  };
}

describe("quotaPace", () => {
  it("projects remaining quota at reset when usage is on or slower than pace", () => {
    const periodSeconds = 5 * 3_600;
    const resetAt = t0 + 5 * hour;
    // 2.5h elapsed (50%), 70% remaining -> 30% used in 50% of window -> 40% projected left
    const now = t0 + 2.5 * hour;
    const pace = quotaPace(ratioQuota(0.7, periodSeconds, resetAt), now);
    expect(pace).not.toBeNull();
    expect(pace?.kind).toBe("remaining");
    if (pace?.kind === "remaining") {
      expect(pace.expectedRemaining).toBeCloseTo(0.5, 6);
      expect(pace.projectedRemaining).toBeCloseTo(0.4, 6);
    }

    // Exact 1:1 pace: 50% elapsed, 50% remaining -> 0% projected left, still "remaining"
    const exact = quotaPace(ratioQuota(0.5, periodSeconds, resetAt), now);
    expect(exact).toEqual({ kind: "remaining", expectedRemaining: 0.5, projectedRemaining: 0 });

    // Within DEPLETION_EPSILON (0.5pp) of 0% stays "remaining" with projectedRemaining clamped to 0
    // 50% elapsed, 49.8% remaining -> used = 0.502, projected = 1 - 1.004 = -0.004 > -0.005
    const nearZero = quotaPace(ratioQuota(0.498, periodSeconds, resetAt), now);
    expect(nearZero).toEqual({ kind: "remaining", expectedRemaining: 0.5, projectedRemaining: 0 });
  });

  it("projects depletion time for both ratio and quantity quotas when usage outpaces the window", () => {
    const periodSeconds = 5 * 3_600;
    const resetAt = t0 + 5 * hour;
    // 1h elapsed (20%), 40% remaining -> 60% used in 1h -> remaining 40% lasts 1h * (0.4/0.6) = 40m
    const now = t0 + 1 * hour;
    const ratio = quotaPace(ratioQuota(0.4, periodSeconds, resetAt), now);
    expect(ratio?.kind).toBe("depleting");
    if (ratio?.kind === "depleting") {
      expect(ratio.expectedRemaining).toBeCloseTo(0.8, 6);
      expect(ratio.depletesAt).toBeCloseTo(now + 40 * minute, 2);
    }

    // Quantity quota: $15 of $20 remaining after 2h of a 10h window -> $5 used in 2h -> $15 lasts 6h
    const tenHours = 10 * 3_600;
    const qtyReset = t0 + 10 * hour;
    const qtyNow = t0 + 2 * hour;
    const qty = quotaPace(quantityQuota(15, 20, tenHours, qtyReset), qtyNow);
    expect(qty?.kind).toBe("depleting");
    if (qty?.kind === "depleting") {
      expect(qty.expectedRemaining).toBeCloseTo(0.8, 6);
      expect(qty.depletesAt).toBeCloseTo(qtyNow + 6 * hour, 2);
    }
  });

  it("returns null when bounds are missing, unreliable, untouched, exhausted, or stale", () => {
    const periodSeconds = 7 * 86_400; // 7d
    const periodMs = periodSeconds * 1_000;
    const resetAt = t0 + periodMs;
    const validNow = t0 + 2 * day;

    // Missing bounds or burst window (< 1800s)
    expect(quotaPace(ratioQuota(0.5, null, resetAt), validNow)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, periodSeconds, null), validNow)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, 60, t0 + 30_000), t0 + 15_000)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, 1_799, t0 + 1_799_000), t0 + 1_000_000)).toBeNull();

    // Expired or not started
    expect(quotaPace(ratioQuota(0.5, periodSeconds, resetAt), resetAt)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, periodSeconds, resetAt), resetAt + minute)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, periodSeconds, resetAt), t0)).toBeNull();
    expect(quotaPace(ratioQuota(0.5, periodSeconds, resetAt), t0 - minute)).toBeNull();

    // Untouched (remaining = 1) or exhausted (remaining = 0)
    expect(quotaPace(ratioQuota(1, periodSeconds, resetAt), validNow)).toBeNull();
    expect(quotaPace(ratioQuota(0, periodSeconds, resetAt), validNow)).toBeNull();

    // Too early: < 5% of 7d window (8.4h)
    expect(quotaPace(ratioQuota(0.9, periodSeconds, resetAt), t0 + 8 * hour)).toBeNull();
    // Too early: < 10m elapsed on a 1h window (5% is 3m, so 9m fails MIN_ELAPSED_MS)
    expect(quotaPace(ratioQuota(0.8, 3_600, t0 + hour), t0 + 9 * minute)).toBeNull();
    expect(quotaPace(ratioQuota(0.8, 3_600, t0 + hour), t0 + 10 * minute)).not.toBeNull();

    // Nearly reset: > 98% elapsed
    expect(quotaPace(ratioQuota(0.1, periodSeconds, resetAt), resetAt - 0.01 * periodMs)).toBeNull();

    // Stale reading: observed > 25% of window ago
    const observedAt = t0 + 1 * day;
    expect(quotaPace(ratioQuota(0.8, periodSeconds, resetAt), observedAt + 0.25 * periodMs + 1, observedAt)).toBeNull();
  });

  it("uses observedAt for pace calculation and handles observedAt slightly ahead of now", () => {
    const periodSeconds = 5 * 3_600;
    const resetAt = t0 + 5 * hour;
    const observedAt = t0 + 2 * hour;
    const laterNow = t0 + 2.5 * hour;

    // Pace uses observedAt (2h elapsed, 60% remaining -> 40% used in 40% time -> 0% left), not laterNow
    const aged = quotaPace(ratioQuota(0.6, periodSeconds, resetAt, "unknown"), laterNow, observedAt);
    expect(aged?.kind).toBe("remaining");
    if (aged?.kind === "remaining") {
      expect(aged.expectedRemaining).toBeCloseTo(0.6, 6);
      expect(aged.projectedRemaining).toBeCloseTo(0, 6);
    }

    // Fresh manual refresh where observedAt is slightly ahead of a throttled React `now`
    const fresh = quotaPace(ratioQuota(0.7, periodSeconds, resetAt), observedAt - 15_000, observedAt);
    expect(fresh?.kind).toBe("remaining");
    if (fresh?.kind === "remaining") {
      expect(fresh.expectedRemaining).toBeCloseTo(0.6, 6);
    }
  });
});

describe("formatQuotaCountdown", () => {
  it.each([
    [-5 * minute, "1m"],
    [0.5 * minute, "1m"],
    [45 * minute, "45m"],
    [134 * minute, "2h 14m"],
    [(3 * 24 + 6) * hour, "3d 6h"],
  ])("formats %d ms as %s", (delta, expected) => {
    expect(formatQuotaCountdown(t0, t0 + delta)).toBe(expected);
  });
});
