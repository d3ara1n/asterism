import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { estimateCacheSavings, estimateUsageCost } from "@asterism-app/sdk/contracts";
import { telemetryCommandSchema, type TelemetryReply } from "../shared/telemetry.ts";
import { openTelemetryDatabase } from "./storage.ts";
import { clearTelemetry, TelemetryError, TelemetryReader } from "./queries.ts";
import type { SessionUsageSummary } from "@asterism-app/sdk/runtime";
import { emptySessionUsage, type ExternalUsageRecord, type ModelUsageRecord, type UsageRecorder, type UsageSubjectRecord, type WorkspaceLookup } from "./types.ts";

export { TelemetryError };

const milliseconds = (value: number | null) => value === null || !Number.isFinite(value) ? null : Math.max(0, Math.round(value));

/**
 * Host usage ledger. Recording happens when model requests settle and never interrupts them: a failed write is logged and dropped.
 * Reads aggregate in SQLite and attach current workspace names; change notifications are throttled for live views.
 */
export class TelemetryService implements UsageRecorder {
  private readonly db: DatabaseSync;
  private notifyTimer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(root: string, private readonly lookup: WorkspaceLookup, private readonly onChanged: () => void = () => {},
    private readonly notifyThrottleMs = 1_000) {
    this.db = openTelemetryDatabase(root);
  }

  private changed(): void {
    if (this.closed || this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => { this.notifyTimer = undefined; if (!this.closed) this.onChanged(); }, this.notifyThrottleMs);
  }

  recordModelUsage(record: ModelUsageRecord): void {
    if (this.closed) return;
    try {
      const session = record.sessionId ? this.lookup.session(record.sessionId) : null;
      const folder = session?.folderId ? this.lookup.folders().get(session.folderId) ?? null : null;
      const estimate = estimateUsageCost(record.usage, record.cost, record.hasFiles);
      const line = (item: "input" | "cacheRead" | "cacheWrite" | "output" | "reasoning") =>
        estimate.lines.find(entry => entry.modality === "text" && entry.item === item)?.amount ?? null;
      const usage = record.usage;
      this.db.exec("BEGIN IMMEDIATE;");
      try {
        this.db.prepare(`INSERT INTO model_usage_events (id, started_at, duration_ms, first_output_ms, plugin_id, purpose_id,
          session_id, session_title_snapshot, folder_id_snapshot, folder_name_snapshot, folder_color_snapshot,
          provider_id, provider_name_snapshot, model_id, thinking,
          input_tokens, output_tokens, total_tokens, reasoning_tokens, cache_read_tokens, cache_write_tokens, tool_calls,
          cost_usd, cost_status, cost_input_usd, cost_cache_read_usd, cost_cache_write_usd, cost_output_usd, cost_reasoning_usd,
          cache_saved_usd, tier_from_input_tokens, outcome, error_origin, error_code, model_kind)
          VALUES (${Array(35).fill("?").join(", ")})`).run(
          record.id, Math.max(0, Math.round(record.startedAt)), milliseconds(record.durationMs), milliseconds(record.firstOutputMs),
          record.pluginId, record.purposeId,
          record.sessionId, session?.title ?? null, session?.folderId ?? null, folder?.name ?? null, folder?.color ?? null,
          record.providerId, record.providerName, record.modelId, record.thinking,
          usage?.input ?? null, usage?.output ?? null, usage?.total ?? null, usage?.reasoning ?? null, usage?.cacheRead ?? null, usage?.cacheWrite ?? null,
          record.tools.length,
          estimate.amount, estimate.status, line("input"), line("cacheRead"), line("cacheWrite"), line("output"), line("reasoning"),
          estimateCacheSavings(record.usage, record.cost, record.hasFiles), estimate.fromInputTokens,
          record.outcome, record.errorOrigin, record.errorCode, record.modelKind,
        );
        const tool = this.db.prepare(`INSERT INTO tool_usage_events (id, model_event_id, started_at, duration_ms, tool_name, implementation_id, resource_kind, outcome, error_code)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        const subject = this.db.prepare(`INSERT INTO usage_subjects (id, model_event_id, tool_event_id, declared_by, kind, subject_id, source_id, relation, part, quantity)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        const subjects = (toolEventId: string | null, items: readonly UsageSubjectRecord[]) => {
          for (const item of items) subject.run(randomUUID(), record.id, toolEventId, item.declaredBy, item.kind, item.id, item.source, item.relation, item.part, item.quantity);
        };
        subjects(null, record.subjects);
        for (const call of record.tools) {
          const id = randomUUID();
          tool.run(id, record.id, Math.max(0, Math.round(call.startedAt)), milliseconds(call.durationMs),
            call.toolName, call.implementationId, call.resourceKind, call.outcome, call.errorCode);
          subjects(id, call.subjects);
        }
        this.db.exec("COMMIT;");
      } catch (error) { this.db.exec("ROLLBACK;"); throw error; }
      this.changed();
    } catch (error) {
      console.error("Model usage could not be recorded.", error);
    }
  }

  recordExternalUsage(record: ExternalUsageRecord): void {
    if (this.closed) return;
    try {
      const session = record.sessionId ? this.lookup.session(record.sessionId) : null;
      this.db.prepare(`INSERT INTO external_usage_events (id, recorded_at, plugin_id, session_id, folder_id_snapshot, category, provider_label,
        quantity, unit, currency, amount, outcome, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        randomUUID(), Math.max(0, Math.round(record.recordedAt)), record.pluginId, record.sessionId, session?.folderId ?? null, record.category,
        record.providerLabel, record.quantity, record.unit, record.currency, record.amount, record.outcome, milliseconds(record.durationMs));
      this.changed();
    } catch (error) {
      console.error("External usage could not be recorded.", error);
    }
  }

  sessionUsage(sessionId: string): SessionUsageSummary {
    if (this.closed) return { ...emptySessionUsage, models: [] };
    const row = this.db.prepare(`SELECT
      COUNT(*) AS requests,
      COALESCE(SUM(tool_calls), 0) AS tool_calls,
      COALESCE(SUM(duration_ms), 0) AS duration_ms,
      COUNT(input_tokens) AS input_count, SUM(input_tokens) AS input_tokens,
      COUNT(output_tokens) AS output_count, SUM(output_tokens) AS output_tokens,
      COUNT(total_tokens) AS total_count, SUM(total_tokens) AS total_tokens,
      COUNT(reasoning_tokens) AS reasoning_count, SUM(reasoning_tokens) AS reasoning_tokens,
      COUNT(cache_read_tokens) AS cache_read_count, SUM(cache_read_tokens) AS cache_read_tokens,
      COUNT(cache_write_tokens) AS cache_write_count, SUM(cache_write_tokens) AS cache_write_tokens,
      COUNT(cost_usd) AS cost_count, SUM(cost_usd) AS cost_usd
      FROM model_usage_events WHERE session_id = ?`).get(sessionId) as Record<string, number | null> | undefined;
    const requests = Number(row?.requests ?? 0);
    if (!requests) return { ...emptySessionUsage, models: [] };
    const complete = (count: number | null | undefined, sum: number | null | undefined) =>
      Number(count ?? 0) === requests && sum !== null && sum !== undefined ? Number(sum) : null;
    const models = (this.db.prepare(`SELECT DISTINCT provider_id, model_id FROM model_usage_events WHERE session_id = ? ORDER BY started_at ASC`)
      .all(sessionId) as { provider_id: string; model_id: string }[])
      .map(item => `${item.provider_id}/${item.model_id}`);
    return {
      requests,
      toolCalls: Number(row?.tool_calls ?? 0),
      inputTokens: complete(row?.input_count, row?.input_tokens),
      outputTokens: complete(row?.output_count, row?.output_tokens),
      totalTokens: complete(row?.total_count, row?.total_tokens),
      reasoningTokens: complete(row?.reasoning_count, row?.reasoning_tokens),
      cacheReadTokens: complete(row?.cache_read_count, row?.cache_read_tokens),
      cacheWriteTokens: complete(row?.cache_write_count, row?.cache_write_tokens),
      costUsd: complete(row?.cost_count, row?.cost_usd),
      durationMs: Number(row?.duration_ms ?? 0),
      models,
    };
  }

  execute(raw: unknown, now = Date.now()): TelemetryReply {
    if (this.closed) throw new TelemetryError("unavailable", "The usage ledger is closed.");
    const parsed = telemetryCommandSchema.safeParse(raw);
    if (!parsed.success) throw new TelemetryError("invalid_request", "Invalid usage statistics command.");
    const command = parsed.data;
    if (command.type === "clear") {
      const reply = clearTelemetry(this.db, command.before);
      this.changed();
      return reply;
    }
    const reader = new TelemetryReader(this.db, this.lookup, now);
    if (command.type === "export") return reader.export(command.filter, command.format);
    return { kind: "query", result: reader.query(command.filter, command.query) };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.notifyTimer);
    this.db.close();
  }
}
