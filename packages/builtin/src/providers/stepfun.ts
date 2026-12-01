import { z } from "zod";
import type { UsageItem } from "@asterism-app/sdk/contracts";
import { UsageQueryError } from "@asterism-app/sdk/runtime";
import { usageMessages as messages } from "../messages/usage.ts";
import { jsonUsage, parseUsageResponse } from "./usage-http.ts";

const accountResponse = z.object({ balance: z.number() });
const credit = z.string().regex(/^\d+$/u).transform(Number).pipe(z.int().nonnegative());
const bucket = z.object({
  total: credit, remaining: credit, resets_at_ms: z.int().nonnegative().nullable(),
}).refine(value => value.remaining <= value.total);
const planResponse = z.object({
  schema_version: z.literal(1), quota: z.object({ credit_buckets: z.array(bucket) }),
});

export function parseStepFunBalance(raw: unknown): UsageItem[] {
  const { balance } = parseUsageResponse(accountResponse, raw);
  return [{ id: "balance", type: "balance", scope: "account", label: messages.balance,
    remaining: balance, unit: { type: "currency", code: "CNY" } }];
}

export function parseStepFunPlan(raw: unknown): UsageItem[] {
  const buckets = parseUsageResponse(planResponse, raw).quota.credit_buckets.filter(value => value.total > 0);
  const limit = buckets.reduce((sum, value) => sum + value.total, 0);
  if (!limit) return [];
  if (!Number.isSafeInteger(limit)) throw new UsageQueryError("protocol");
  const remaining = buckets.reduce((sum, value) => sum + value.remaining, 0);
  // Subscription and top-up credits fund the same calls. An empty bucket alone does not exhaust the plan.
  const reset = buckets[0]!.resets_at_ms;
  const resetAt = buckets.every(value => value.resets_at_ms === reset) ? reset : null;
  return [{ id: "credits", type: "quota", scope: "plan", label: messages.creditAllowance, category: "allowance",
    value: { type: "quantity", remaining, limit, unit: { type: "count", label: messages.credits } },
    window: { mode: "unknown", periodSeconds: null, resetAt } }];
}

export const createStepFunUsage = (transport: typeof fetch = fetch) => jsonUsage({
  id: "stepfun", label: "StepFun", path: "/v1/accounts", parse: parseStepFunBalance,
}, transport);

export const createStepFunPlanUsage = (transport: typeof fetch = fetch) => jsonUsage({
  id: "stepfun-plan", label: "Step Plan", path: "/step_plan/v1/usage", parse: parseStepFunPlan,
}, transport);
