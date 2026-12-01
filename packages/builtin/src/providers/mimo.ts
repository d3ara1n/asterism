import { z } from "zod";
import type { UsageItem } from "@asterism-app/sdk/contracts";
import { UsageQueryError, type QueryUsageProvider } from "@asterism-app/sdk/runtime";
import { usageMessages as messages } from "../messages/usage.ts";
import { decimal, fetchUsageJson, jsonUsage, parseUsageResponse } from "./usage-http.ts";

const balanceResponse = z.object({ object: z.literal("balance"), balance_infos: z.array(z.object({
  currency: z.string().regex(/^[A-Z]{3}$/u), total_available: decimal, frozen_balance: decimal,
})) });

// MiMo returns zone-less billing timestamps defined as UTC, not local time.
const utcTimestamp = z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/u)
  .transform(value => `${value.replace(" ", "T")}Z`).pipe(z.iso.datetime()).transform(Date.parse);
const planResponse = z.object({
  object: z.literal("token_plan"),
  period: z.object({ start_at: utcTimestamp, end_at: utcTimestamp }).refine(value => value.end_at > value.start_at),
  quota: z.object({ total_credits: z.int().positive(), remaining_credits: z.int().nonnegative() })
    .refine(value => value.remaining_credits <= value.total_credits),
  auto_renew: z.boolean(),
});

export function parseMiMoBalance(raw: unknown): UsageItem[] {
  return parseUsageResponse(balanceResponse, raw).balance_infos.map(row => ({
    id: `balance-${row.currency}`, type: "balance", scope: "account", label: messages.balance,
    // total_available includes frozen funds; report what the account can actually spend.
    remaining: Math.round((row.total_available - row.frozen_balance) * 100) / 100,
    unit: { type: "currency", code: row.currency },
  }));
}

export function parseMiMoPlan(raw: unknown): UsageItem[] {
  const { period, quota, auto_renew } = parseUsageResponse(planResponse, raw);
  return [{ id: "credits", type: "quota", scope: "plan", label: messages.creditAllowance, category: "allowance",
    value: { type: "quantity", limit: quota.total_credits, remaining: quota.remaining_credits,
      unit: { type: "count", label: messages.credits } },
    // Without auto-renewal, the period ends but there is no scheduled replenishment.
    window: { mode: "fixed", periodSeconds: (period.end_at - period.start_at) / 1_000, resetAt: auto_renew ? period.end_at : null } }];
}

export const createMiMoUsage = (transport: typeof fetch = fetch) => jsonUsage({
  id: "mimo", label: "Xiaomi MiMo", path: "/v1/platform/balance", parse: parseMiMoBalance,
}, transport);

export const createMiMoPlanUsage = (transport: typeof fetch = fetch): QueryUsageProvider => ({
  id: "mimo-plan", label: "Xiaomi MiMo Token Plan",
  async query(context) {
    if (context.credential.kind === "api_key" && context.credential.key.startsWith("ttp-")) throw new UsageQueryError("unsupported");
    // Follow the configured cluster's API base, including any path prefix on a custom gateway.
    const endpoint = new URL(context.connection.endpoint);
    endpoint.pathname = `${endpoint.pathname.replace(/\/+$/u, "")}/platform/token_plan`;
    endpoint.search = endpoint.hash = "";
    return parseMiMoPlan(await fetchUsageJson(context, endpoint.href, transport));
  },
});
