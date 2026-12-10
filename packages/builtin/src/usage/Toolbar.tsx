import { useEffect, useState } from "react";
import { AlertCircle, Coins, CircleDashed } from "lucide-react";
import { primaryQuota, quotaRemaining, usageItemLevel, usageLevel, type UsageItem } from "@asterism-app/sdk/contracts";
import { formatUsageAmount, formatUsageQuantity, useI18n, usageItemLabel } from "@asterism-app/sdk/renderer";
import { useProviderUsage } from "./use-usage";
import { AgentToolbarItem, useAgentModelSelection } from "@asterism-app/builtin-api/renderer";
import { QuotaBar, QuotaPaceText, formatQuotaCountdown, quotaPace, Spinner, usageLevelTones, UsageReadingStatus, cn } from "@asterism-app/sdk/ui";
import { MetricCard } from "../agent/conversation/MetricCard";
import { usageMessages as messages } from "../messages/usage";
import shared from "../shared/shared.module.css";
import styles from "./usage.module.css";

/** Query consumers understand only public result types; they import no vendor query implementations or presets. */
export function UsageToolbarItem() {
  const { model } = useAgentModelSelection();
  const { state } = useProviderUsage(model?.providerId ?? null);
  const i18n = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!state || state.state === "disabled" || (!state.usage && !state.error)) return null;
  const primary = primaryQuota(state.items);
  const balances = state.items.filter(item => item.type === "balance");
  const title = primary?.category === "rate_limit" ? messages.rateLimits : messages.title;
  const percentage = (value: number) => i18n.formatNumber(value, { style: "percent", maximumFractionDigits: 0 });
  const amount = (item: UsageItem) => item.type === "balance"
    ? formatUsageAmount(i18n, item.remaining, item.unit) : percentage(quotaRemaining(item));
  // Several balances (key and account) read side by side; a successful empty result is a quiet dash, not a warning.
  const value = primary ? percentage(quotaRemaining(primary))
    : balances.length ? balances.map(item => formatUsageAmount(i18n, item.remaining, item.unit, { compact: true })).join(" | ") : "—";
  const level = usageLevel(state.items);
  const clock = Math.max(now, state.updatedAt ?? now);
  const primaryPace = primary ? quotaPace(primary, clock, state.updatedAt) : null;
  const hasData = primary !== null || balances.length > 0;
  return <AgentToolbarItem><MetricCard label={i18n.text(title)} value={value}
    icon={<>
      {primary ? <QuotaBar item={primary} pace={primaryPace} className={styles.compactBar}
        aria-label={usageItemLabel(i18n, primary)} aria-valuetext={i18n.formatMessage(messages.remaining, { value })} />
        : balances.length ? <Coins />
        : state.state === "loading" ? <Spinner />
        : state.state === "waiting" ? <CircleDashed />
        : state.error ? <AlertCircle /> : null}
      {level === "exhausted" ? <AlertCircle size={14} className={shared.destructive} />
        : state.error && hasData && <AlertCircle size={14} className={shared.warning} />}
    </>}>
    <h4 className="type-label">{i18n.text(title)}</h4>
    {state.items.map(item => {
      const pace = item.type === "quota" ? quotaPace(item, clock, state.updatedAt) : null;
      return <div key={item.id} className={styles.item}>
        <div className={styles.itemHeader}>
          <span>{usageItemLabel(i18n, item)}</span><span className={cn(shared.tabular, usageItemLevel(item) !== "available" && usageLevelTones[usageItemLevel(item)].text)}>
            {i18n.formatMessage(messages.remaining, { value: amount(item) })}</span>
        </div>
        {item.type === "quota" && <>
          <QuotaBar item={item} pace={pace} className={styles.detailBar} aria-label={usageItemLabel(i18n, item)} />
          {pace && <p className="type-caption"><QuotaPaceText pace={pace} now={clock} /></p>}
          {item.value.type === "quantity" && <p className={cn("type-caption", shared.tabular)}>
            {formatUsageQuantity(i18n, item.value.remaining, item.value.limit, item.value.unit)}
          </p>}
          <p className={cn("type-caption", shared.tabular)}>{item.window.resetAt === null ? i18n.text(messages.resetUnknown)
            : item.window.resetAt <= clock ? i18n.text(messages.resetPending)
            : i18n.formatMessage(messages.resets, { duration: formatQuotaCountdown(clock, item.window.resetAt) })}</p>
          {item.window.resetAt !== null && <p className="type-caption">{i18n.formatDate(item.window.resetAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>}
        </>}
      </div>;
    })}
    {state.items.length === 0 && !state.error && <p className="type-caption">{i18n.text(state.state === "loading" ? messages.loading
      : state.state === "waiting" ? messages.waiting : messages.empty)}</p>}
    {state.model && <p className="type-caption">{i18n.formatMessage(messages.reportedModel, { model: state.model })}</p>}
    {state.error && <p className="type-caption">{i18n.text(messages[state.error])}</p>}
    {state.updatedAt !== null && <div className="type-caption"><UsageReadingStatus state={state} /></div>}
  </MetricCard></AgentToolbarItem>;
}
