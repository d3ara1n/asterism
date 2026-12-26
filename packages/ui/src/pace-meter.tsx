import { defineMessages, pluginNamespace } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { cn } from "./utils";

const messages = pluginNamespace("asterism.host").messages("en", defineMessages({
  evenPace: { id: "paceMeter.evenPace", defaultMessage: "Even pace {value}" },
}));

function PaceMark({ kind, position }: { kind: "baseline" | "projection"; position?: number }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "shrink-0 rounded-full",
        kind === "baseline" ? "w-[2px] bg-foreground/90" : "w-[3px] bg-chart-1",
        position === undefined ? "h-3" : "pointer-events-none absolute -top-[2.5px] -bottom-[2.5px] z-[2] -translate-x-1/2 ring-1 ring-background/75",
      )}
      style={position === undefined ? undefined : { left: `${position * 100}%` }}
    />
  );
}

/** Plot shares of the same scale as the fill. An out-of-range projection belongs only in the legend. */
export function PaceMarks({ baseline, projection }: { baseline: number; projection: number | null }) {
  return <>
    <PaceMark kind="baseline" position={baseline} />
    {projection !== null && <PaceMark kind="projection" position={projection} />}
  </>;
}

export function PaceLegend({ baseline, outcome, warning, className }: {
  baseline: string;
  outcome: string;
  warning: boolean;
  className?: string;
}) {
  const i18n = useI18n();
  return (
    <span className={cn("flex flex-wrap items-center gap-x-3 text-muted-foreground tabular-nums", className)}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <PaceMark kind="baseline" />
        {i18n.formatMessage(messages.evenPace, { value: baseline })}
      </span>
      {warning ? <span className="text-warning">{outcome}</span> : (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <PaceMark kind="projection" />
          {outcome}
        </span>
      )}
    </span>
  );
}
