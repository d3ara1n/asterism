import { TooltipHint, StatusIcon, type StatusTone, ScrollArea, cn } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import { Download, Search } from "lucide-react";
import { CardHeader, useI18n, type I18n } from "@asterism-app/sdk/renderer";
import type { WebCardData } from "./contract";
import { webMessages as messages } from "../messages/web";
import shared from "../shared/shared.module.css";
import styles from "./web.module.css";

type Stats = WebCardData["stats"];
type Counts = Stats["search"];
const outcomeTone: Record<Stats["recent"][number]["outcome"], StatusTone> = { succeeded: "success", failed: "error", cancelled: "neutral" };

function duration(i18n: I18n, ms: number) {
  return ms < 1000
    ? i18n.formatNumber(Math.round(ms), { style: "unit", unit: "millisecond", unitDisplay: "short" })
    : i18n.formatNumber(ms / 1000, { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 1 });
}
function cost(i18n: I18n, items: Stats["cost"]) {
  return items.map(item => i18n.formatNumber(item.amount, { style: "currency", currency: item.currency, minimumFractionDigits: 2, maximumFractionDigits: 4 })).join(" · ");
}

/** Metric block: main value above and secondary explanation below; tabular numerals support side-by-side comparison. */
function Metric({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className={cn("surface-group", styles.metric)}>
    <dt className={cn("type-label", shared.truncate)}>{label}</dt>
    <dd className={cn("type-body", styles.metricValue)}>{value}</dd>
    {note && <dd className={cn("type-caption", styles.metricNote)}>{note}</dd>}
  </div>;
}
function countNote(i18n: I18n, counts: Counts) {
  const parts = [counts.failed > 0 && i18n.formatMessage(messages.failedCount, { count: counts.failed }),
    counts.cancelled > 0 && i18n.formatMessage(messages.cancelledCount, { count: counts.cancelled })].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}
const total = (counts: Counts) => counts.succeeded + counts.failed + counts.cancelled;

/** Requests in flight are live work worth noticing while the card is collapsed. */
export function WebHeader({ data }: { data: WebCardData }) {
  const i18n = useI18n(), { inFlight } = data.stats;
  return <CardHeader status={inFlight > 0 ? { tone: "progress", label: i18n.formatMessage(messages.inFlight, { count: inFlight }) } : undefined} />;
}

/** The Web card is this session's network usage panel: statistics exist only in memory for this run, and provider configuration is managed in settings. */
export function WebCard({ data }: { data: WebCardData }) {
  const i18n = useI18n(), { stats } = data;
  const requests = total(stats.search) + total(stats.fetch);
  if (!data.configured && !requests) return <div className={cn("nodrag nopan", styles.emptyCard)}>
    <p className={cn("type-caption", styles.emptyText)}>{i18n.text(messages.empty)}</p>
  </div>;
  return <ScrollArea className={cn("nodrag nopan", styles.scrollArea)}>
    <div className={styles.cardBody}>
      <dl className={styles.metricsGrid}>
        <Metric label={i18n.text(messages.searches)} value={i18n.formatNumber(total(stats.search))} note={countNote(i18n, stats.search)} />
        <Metric label={i18n.text(messages.fetches)} value={i18n.formatNumber(total(stats.fetch))} note={countNote(i18n, stats.fetch)} />
        <Metric label={i18n.text(messages.cost)} value={stats.cost.length ? cost(i18n, stats.cost) : "—"} />
      </dl>
      <p className={cn("type-caption", styles.durationSummary)}>
        <span className={shared.truncate}>{stats.averageMs === null ? i18n.text(messages.noRequests)
          : i18n.formatMessage(messages.durations, { average: duration(i18n, stats.averageMs), last: duration(i18n, stats.lastMs ?? stats.averageMs) })}</span>
      </p>
      {stats.recent.length > 0 && <section className={shared.stackXs}>
        <h4 className={cn("type-label", styles.recentHeading)}>{i18n.text(messages.recent)}</h4>
        <ol className={styles.recentList}>
          {stats.recent.map(item => {
            const Icon = item.kind === "search" ? Search : Download;
            const when = i18n.formatDate(item.at, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
            return <TooltipHint key={`${item.at}/${item.kind}/${item.subject}`} content={`${when} · ${item.subject}`}><li className={styles.recentItem}>
              <Icon aria-hidden="true" size={14} className={shared.shrinkMuted} />
              <span className={cn("type-caption", styles.recentSubject, item.kind === "fetch" && shared.mono)} translate="no">{item.subject}</span>
              <span className={cn("type-caption", styles.recentMeta)}>{[item.cost.length > 0 && cost(i18n, item.cost), duration(i18n, item.durationMs)].filter(Boolean).join(" · ")}</span>
              <StatusIcon tone={outcomeTone[item.outcome]} className={shared.iconSm} />
              <span className={shared.srOnly}>{i18n.formatMessage(messages.outcome, { outcome: item.outcome })}</span>
            </li></TooltipHint>;
          })}
        </ol>
      </section>}
    </div>
  </ScrollArea>;
}
