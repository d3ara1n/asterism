import { quotaRemaining, type QuotaItem } from "@asterism-app/sdk/contracts";

const MIN_PERIOD_SECONDS = 1_800;
const MIN_ELAPSED_RATIO = 0.05;
const MAX_ELAPSED_RATIO = 0.98;
const MIN_ELAPSED_MS = 10 * 60_000;
const MAX_STALENESS_RATIO = 0.25;
const DEPLETION_EPSILON = 0.005;

export type QuotaPace =
  | { kind: "remaining"; expectedRemaining: number; projectedRemaining: number }
  | { kind: "depleting"; expectedRemaining: number; depletesAt: number };

/**
 * Linear pace projection for a quota window based on usage observed at `observedAt` (or `now`).
 * Returns `null` when the window lacks bounds, is too fresh/imminent, untouched/exhausted, or stale.
 */
export function quotaPace(item: QuotaItem, now: number, observedAt?: number | null): QuotaPace | null {
  const { periodSeconds, resetAt } = item.window;
  if (periodSeconds === null || periodSeconds < MIN_PERIOD_SECONDS || resetAt === null) return null;

  const at = observedAt ?? now;
  const clock = Math.max(now, at);
  if (clock >= resetAt) return null;

  const remaining = quotaRemaining(item);
  if (remaining <= 0 || remaining >= 1) return null;

  const periodMs = periodSeconds * 1_000;
  if (clock - at > periodMs * MAX_STALENESS_RATIO) return null;

  const remainingMs = resetAt - at;
  const elapsedMs = periodMs - remainingMs;
  if (remainingMs <= 0 || elapsedMs < MIN_ELAPSED_MS) return null;

  const elapsedRatio = elapsedMs / periodMs;
  if (elapsedRatio < MIN_ELAPSED_RATIO || elapsedRatio > MAX_ELAPSED_RATIO) return null;

  const used = 1 - remaining;
  const expectedRemaining = 1 - elapsedRatio;
  const projectedRemaining = 1 - used / elapsedRatio;

  if (projectedRemaining <= -DEPLETION_EPSILON) {
    return {
      kind: "depleting",
      expectedRemaining,
      depletesAt: at + elapsedMs * (remaining / used),
    };
  }

  return {
    kind: "remaining",
    expectedRemaining,
    projectedRemaining: Math.max(0, projectedRemaining),
  };
}

/** Time until a target timestamp in its two largest units: 45m, 2h 14m, 3d 6h. Minimum 1m. */
export function formatQuotaCountdown(now: number, targetAt: number): string {
  const minutes = Math.max(1, Math.ceil((targetAt - now) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
