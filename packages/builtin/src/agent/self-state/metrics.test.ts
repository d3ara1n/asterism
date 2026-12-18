import { describe, expect, it } from "vitest";
import type { UsageItem } from "@asterism-app/sdk/contracts";
import { accountBalances, accountQuotas, agentContextUsage } from "./metrics.ts";

describe("Agent context capacity and use", () => {
  it("reports only the selected model's current input measurement and preserves the configured capacity", () => {
    const usage = { model: "p/m", scope: "s", input: 1200, staleAfterMaintenance: false };
    expect(agentContextUsage(usage, null, true)).toEqual({ max: null, used: 1200 });
    expect(agentContextUsage(usage, 64000, false)).toEqual({ max: 64000, used: null });
    expect(agentContextUsage({ ...usage, staleAfterMaintenance: true }, 64000, true)).toEqual({ max: 64000, used: null });
    expect(agentContextUsage(null, 64000, null)).toEqual({ max: 64000, used: null });
  });
});

const balances: UsageItem[] = [
  { id: "account", type: "balance", scope: "account", label: "Account balance", remaining: 12.5, unit: { type: "currency", code: "USD" } },
  { id: "key", type: "balance", scope: "key", label: "Key balance", remaining: 0, unit: { type: "currency", code: "USD" } },
  { id: "custom", type: "balance", scope: "account", label: "Site balance", remaining: -2, unit: { type: "symbol", symbol: "¥" } },
];

describe("Agent monetary balance", () => {
  it("keeps separate amounts and units without adding key and account budgets or treating token quotas as money", () => {
    const items: UsageItem[] = [...balances,
      { id: "tokens", type: "balance", scope: "key", label: "Tokens", remaining: 1000, unit: { type: "count", label: "tokens" } },
      { id: "quota", type: "quota", scope: "key", label: "Rate limit", value: { type: "ratio", remaining: 0.5 },
        window: { mode: "rolling", periodSeconds: 3600, resetAt: null } },
    ];
    expect(accountBalances({ state: "ready", items })).toEqual([
      { name: "Account balance", remaining: 12.5, unit: "USD" },
      { name: "Key balance", remaining: 0, unit: "USD" },
      { name: "Site balance", remaining: -2, unit: "¥" },
    ]);
  });

  it("does not report missing or stale balances as available funds", () => {
    expect(accountBalances({ state: "ready", items: [] })).toBeNull();
    expect(accountBalances({ state: "error", items: balances })).toBeNull();
    expect(accountBalances({ state: "disabled", items: [] })).toBeNull();
  });
});

describe("Agent quota windows", () => {
  const label = { kind: "message" as const, owner: "test", sourceLocale: "en", id: "rate", defaultMessage: "Request rate limit" };
  const items: UsageItem[] = [...balances,
    { id: "plan", type: "quota", scope: "plan", value: { type: "ratio", remaining: 0.25 },
      window: { mode: "rolling", periodSeconds: 18_000, resetAt: Date.UTC(2026, 0, 1) } },
    { id: "requests", type: "quota", scope: "connection", category: "rate_limit", label,
      value: { type: "quantity", remaining: 30, limit: 120, unit: { type: "count", label } },
      window: { mode: "unknown", periodSeconds: null, resetAt: null } },
  ];

  it("defaults uncategorized windows to allowance and derives the share from reported quantities", () => {
    expect(accountQuotas({ state: "ready", items })).toEqual([
      { name: null, category: "allowance", periodSeconds: 18_000, remaining: 0.25, amount: null, resetsAt: "2026-01-01T00:00:00.000Z" },
      { name: "Request rate limit", category: "rate_limit", periodSeconds: null, remaining: 0.25,
        amount: { remaining: 30, limit: 120, unit: { type: "count", label: "Request rate limit" } }, resetsAt: null },
    ]);
  });

  it("reports no quotas when only balances exist or the query failed", () => {
    expect(accountQuotas({ state: "ready", items: balances })).toBeNull();
    expect(accountQuotas({ state: "error", items })).toBeNull();
  });
});
