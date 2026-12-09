import { defineMessages, pluginNamespace, quotaRemaining, usageItemLevel, type QuotaItem } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { formatQuotaCountdown, type QuotaPace } from "./quota-pace";
import { usageLevelTones } from "./usage-level";
import { cn } from "./utils";

const messages = pluginNamespace("asterism.host").messages("en", defineMessages({
  projectedRemaining: { id: "providerUsage.pace.projectedRemaining", defaultMessage: "Projected {value} left" },
  depletesIn: { id: "providerUsage.pace.depletesIn", defaultMessage: "Runs out in {duration}" },
  depletesBeforeReset: { id: "providerUsage.pace.depletesBeforeReset", defaultMessage: "Runs out before reset" },
}));

export interface QuotaBarProps {
  item: QuotaItem;
  pace?: QuotaPace | null;
  className?: string;
  "aria-label"?: string;
  "aria-valuetext"?: string;
  "aria-hidden"?: boolean;
}

export function QuotaBar({
  item,
  pace,
  className,
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
  "aria-hidden": ariaHidden,
}: QuotaBarProps) {
  const remaining = quotaRemaining(item);
  const level = usageItemLevel(item);
  const tone = usageLevelTones[level];
  const meterProps = ariaHidden
    ? { "aria-hidden": true as const }
    : {
        role: "meter" as const,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(remaining * 100),
        "aria-label": ariaLabel,
        "aria-valuetext": ariaValueText,
      };

  return (
    <div {...meterProps} className={cn("relative h-1.5 w-full", className)}>
      <div className={cn("relative size-full overflow-hidden rounded-full", level === "exhausted" ? tone.track : "bg-foreground/12")}>
        {pace?.kind === "depleting" && (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 bg-warning/35 transition-[width] duration-(--motion-layout) ease-(--ease-out)"
            style={{ width: `${pace.expectedRemaining * 100}%` }}
          />
        )}
        <div
          className={cn("relative z-[1] h-full rounded-full transition-[width] duration-(--motion-layout) ease-(--ease-out)", tone.dot)}
          style={{ width: `${remaining * 100}%` }}
        />
      </div>
      {pace && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-[2.5px] -bottom-[2.5px] z-[2] w-[2px] -translate-x-1/2 rounded-full bg-foreground/90 ring-1 ring-background/75"
          style={{ left: `${pace.expectedRemaining * 100}%` }}
        />
      )}
    </div>
  );
}

export function QuotaPaceText({ pace, now, className }: { pace: QuotaPace | null | undefined; now: number; className?: string }) {
  const i18n = useI18n();
  if (!pace) return null;

  if (pace.kind === "depleting") {
    const text = pace.depletesAt > now
      ? i18n.formatMessage(messages.depletesIn, { duration: formatQuotaCountdown(now, pace.depletesAt) })
      : i18n.text(messages.depletesBeforeReset);
    return <span className={cn("text-warning tabular-nums", className)}>{text}</span>;
  }

  const value = i18n.formatNumber(pace.projectedRemaining, { style: "percent", maximumFractionDigits: 0 });
  return (
    <span className={cn("text-muted-foreground tabular-nums", className)}>
      {i18n.formatMessage(messages.projectedRemaining, { value })}
    </span>
  );
}
