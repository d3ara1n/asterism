import { z } from "zod";
import type { UsageItem } from "@asterism-app/sdk/contracts";
import { UsageQueryError, type QueryUsageProvider } from "@asterism-app/sdk/runtime";
import { usageMessages as messages } from "../messages/usage.ts";
import { parseUsageResponse, requestUsageJson, timestamp } from "./usage-http.ts";

const billingUrl = "https://cli-chat-proxy.grok.com/v1/billing?format=credits";
const periodBoundary = timestamp.nullish().catch(null);
const billing = z.object({
  config: z.object({
    creditUsagePercent: z.number().min(0).max(100).nullish(),
    currentPeriod: z.object({
      type: z.unknown().optional(), start: periodBoundary, end: periodBoundary,
    }).nullish().catch(null),
  }),
});

export function parseXSubscription(raw: unknown): UsageItem[] {
  const { creditUsagePercent, currentPeriod } = parseUsageResponse(billing, raw).config;
  // A period can be reported without a reading. Prepaid and on-demand spend are not included usage.
  if (creditUsagePercent == null) return [];
  const { type, start, end } = currentPeriod ?? {};
  // A nominal month can shift the start used for pace projections by a full day or more.
  const periodSeconds = start != null && end != null && end > start ? (end - start) / 1_000
    : type === "USAGE_PERIOD_TYPE_WEEKLY" ? 604_800
    : type === "USAGE_PERIOD_TYPE_MONTHLY" ? 2_592_000 : null;
  return [{ id: "included", type: "quota", scope: "plan", category: "allowance",
    label: messages.creditAllowance, value: { type: "ratio", remaining: (100 - creditUsagePercent) / 100 },
    window: { mode: "fixed", periodSeconds, resetAt: end ?? null } }];
}

export function createXSubscriptionUsage(transport: typeof fetch = fetch): QueryUsageProvider {
  return {
    id: "x-subscription", label: messages.xSubscription,
    async query({ credential, signal }) {
      if (credential.kind !== "oauth" || credential.provider !== "xai") throw new UsageQueryError("credential");
      return parseXSubscription(await requestUsageJson(new URL(billingUrl), `Bearer ${credential.accessToken}`, signal, transport));
    },
  };
}
