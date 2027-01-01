import { useCallback, useMemo } from "react";
import { modelReference } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererCatalogs, useRendererObject, useSessionRead } from "@asterism-app/sdk/renderer";
import { LanguageModelCatalog } from "@asterism-app/sdk/contracts";
import { useAgentModelSelection } from "@asterism-app/builtin-api/renderer";
import { cn, formatCount, ProgressRing, commonMessages } from "@asterism-app/sdk/ui";
import { contextMessages as messages } from "../../messages/context";
import { readAgentMeasurements } from "../renderer-history";
import { useHistoryObservation } from "./history-observation";
import { diagnosticModel } from "../diagnostics/cost";
import { percent } from "../panel-kit";
import { WindowMeter } from "../context/WindowMeter";
import { MetricCard } from "./MetricCard";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

/** Conversation measurements share their source with the context panel; the ring stays unmeasured until a saved request reports input. */
export function ContextUsage() {
  const i18n = useI18n();
  const { ref, session } = useRendererObject();
  const snapshot = useHistoryObservation(session.snapshot(), ref.id, "measurements");
  const catalogs = useRendererCatalogs();
  const configuration = useMemo(() => catalogs.get(LanguageModelCatalog), [catalogs]);
  const { model: current } = useAgentModelSelection();
  const protocol = current?.protocol, compaction = current?.compaction;
  const read = useSessionRead(snapshot, useCallback((snapshot, signal) => readAgentMeasurements(snapshot, ref.id, signal,
    protocol !== undefined && compaction !== undefined ? { protocol, compaction } : undefined),
  [ref.id, protocol, compaction]), { keepPrevious: true });
  const result = read.data;
  const usage = result?.usage;
  const measured = usage ? diagnosticModel({ model: usage.model, modelScope: usage.scope }, configuration?.languageModels ?? []) : null;
  const changed = measured && current && modelReference(measured) !== modelReference(current);
  const window = measured?.contextWindow ?? null;
  const input = usage && !usage.staleAfterMaintenance ? usage.input : null;
  const ratio = input !== null && window ? input / window : null;
  const status = !result ? read.status === "loading" ? commonMessages.loading : messages.unavailable
    : !usage ? messages.noUsage : usage.staleAfterMaintenance ? messages.awaitingRequest : null;
  const value = ratio !== null ? percent(i18n, input!, window!, 1) : input !== null ? formatCount(input) : "—";

  return <MetricCard label={i18n.text(messages.window)} value={value}
    icon={<ProgressRing value={ratio} />}>
    <div className={shared.between}>
      <h4 className="type-label">{i18n.text(messages.window)}</h4>
      {ratio !== null && <span className={cn("type-section", shared.tabular)}>{value}</span>}
    </div>
    {input !== null ? <>
      <div className={styles.contextValueRow}>
        <span className={cn("type-page", shared.tabular)}>{formatCount(input)}</span>
        <span className={cn("type-caption", shared.tabular)}>{window
          ? i18n.formatMessage(messages.windowOf, { window: formatCount(window) }) : i18n.text(messages.tokens)}</span>
      </div>
      <WindowMeter input={input} window={window} fill={styles.contextUsedFill} />
      {!window && <p className="type-caption">{i18n.text(messages.windowUnknown)}</p>}
      {changed && <p className="type-caption">{i18n.formatMessage(messages.modelChanged, { model: measured.name })}</p>}
    </> : status && <p className="type-caption">{i18n.text(status)}</p>}
  </MetricCard>;
}
