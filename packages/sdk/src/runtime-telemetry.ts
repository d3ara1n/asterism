export type ExternalUsageOutcome = "succeeded" | "failed" | "cancelled";

/**
 * Non-model metered usage, such as a web search fee, kept in the host usage ledger. Requests are grouped by category and provider;
 * `amount` in `currency` is a cost, and `quantity` in `unit` is a count. sessionId attributes the usage to a session's folder.
 */
export interface ExternalUsageRecord {
  readonly category: string;
  readonly provider?: string;
  readonly sessionId?: string | null;
  readonly quantity?: number | null;
  readonly unit?: string | null;
  readonly currency?: string | null;
  readonly amount?: number | null;
  readonly outcome?: ExternalUsageOutcome;
  readonly durationMs?: number | null;
  readonly recordedAt?: number;
}

/** Aggregated model usage recorded for one session across all Agents, subagents, and maintenance requests. */
export interface SessionUsageSummary {
  readonly requests: number;
  readonly toolCalls: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly costUsd: number | null;
  readonly durationMs: number;
  readonly models: readonly string[];
}

/** Usage reporting; a failed write is logged by the host and never reaches the caller. */
export interface TelemetryServices {
  recordExternalUsage(record: ExternalUsageRecord): void;
  /** Read aggregated model usage recorded by the host ledger for a session; unavailable token or cost fields remain null rather than zero. */
  sessionUsage(sessionId: string): SessionUsageSummary;
}
