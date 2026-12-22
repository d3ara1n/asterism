import { DatabaseZap, Gauge } from "lucide-react";
import { useI18n, type I18n } from "@asterism-app/sdk/renderer";
import { cn, formatCount, Separator } from "@asterism-app/sdk/ui";
import { diagnosticMessages } from "../../messages/diagnostics";
import { performanceMessages } from "../../messages/performance";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import { conversationMessages } from "../../messages/conversation";
import { percent, Stat, Stats, Swatch } from "../panel-kit";
import { rateKeys, tokensPerSecond } from "../diagnostics/performance";
import { formatDuration } from "../diagnostics/format";
import { CacheMeter, cacheFills } from "./CacheMeter";
import { MetricCard } from "./MetricCard";
import { usageFields, type TurnMetricsData } from "./turn-metrics";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

const throughput = (i18n: I18n, value: number | null) => value === null ? "—"
  : i18n.formatMessage(messages.tps, { value: i18n.formatNumber(value, { maximumFractionDigits: 1 }) });
const count = (value: number | null) => value === null ? "—" : formatCount(value);

/** Read-only summary for each settled turn; usage belongs in cache details, while duration and rates belong in throughput details. */
export function TurnMetrics({ metrics, incomplete }: { metrics: TurnMetricsData; incomplete: boolean }) {
  const i18n = useI18n();
  const title = i18n.text(messages.turn);
  const coverage = (reported: number) => reported < metrics.count
    ? i18n.formatMessage(messages.coverage, { count: reported, total: metrics.count }) : undefined;
  const cache = metrics.cache;
  const hit = cache ? percent(i18n, cache.read, cache.input, 1) : "—";
  // Usage labels double as the meter legend for the segments it draws.
  const swatch = (field: typeof usageFields[number]) => cache && (field === "cacheRead" || field === "cacheWrite" && cache.write !== null)
    ? <Swatch className={cacheFills[field]} /> : null;
  const output = metrics.performance.rates.output;
  const speed = throughput(i18n, tokensPerSecond(output));
  const header = (detail?: string) => <div className={shared.between}>
    <h4 className={cn("type-label", shared.shrink)}>{title}</h4>
    <span className={cn("type-caption", styles.turnMetricCounts)}>{incomplete && <>{i18n.text(conversationMessages.incomplete)} · </>}
      {i18n.formatMessage(messages.requests, { count: metrics.count })}
      {detail && <> · {detail}</>}</span>
  </div>;
  return <div className={styles.turnMetrics} aria-label={title}>
    <MetricCard label={`${title} · ${i18n.text(messages.cache)}`} icon={<DatabaseZap />} value={hit}>
      {header(i18n.formatMessage(conversationMessages.processToolCount, { count: metrics.toolCalls }))}
      <Stats>
        <Stat label={i18n.text(diagnosticMessages.cacheHit)} value={hit} caption={coverage(cache?.count ?? 0)} />
        <Stat label={i18n.text(diagnosticMessages.requests)} value={i18n.formatNumber(metrics.count)} />
      </Stats>
      {cache && <CacheMeter read={cache.read} write={cache.write} input={cache.input} />}
      <Separator />
      <Stats>{usageFields.map(field => <Stat key={field}
        label={<span className={shared.rowSm}>{swatch(field)}{i18n.text(diagnosticMessages[field])}</span>}
        value={count(metrics.usage[field].value)} caption={coverage(metrics.usage[field].count)} />)}</Stats>
    </MetricCard>
    <MetricCard label={`${title} · ${i18n.text(messages.throughput)}`} icon={<Gauge />} value={speed}>
      {header()}
      <Stats>
        <Stat label={i18n.text(performanceMessages.output)} value={speed} caption={coverage(output.count)} />
        <Stat label={i18n.text(performanceMessages.totalDuration)} value={formatDuration(i18n, metrics.performance.timed ? metrics.performance.durationMs : null)}
          caption={coverage(metrics.performance.timed)} />
        {rateKeys.filter(key => key !== "output").map(key => <Stat key={key}
          label={i18n.text(performanceMessages[key])} value={throughput(i18n, tokensPerSecond(metrics.performance.rates[key]))}
          caption={coverage(metrics.performance.rates[key].count)} />)}
      </Stats>
    </MetricCard>
    {metrics.performance.timed > 0 && <span className={cn("type-caption", shared.tabular)}>
      {formatDuration(i18n, metrics.performance.durationMs)}
    </span>}
    {incomplete && <span className="type-caption">{i18n.text(conversationMessages.incomplete)}</span>}
  </div>;
}
