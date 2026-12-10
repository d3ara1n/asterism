import type { ReactNode } from "react";
import type { UnitPrice } from "@asterism-app/sdk/contracts";
import type { CatalogLanguageModel } from "@asterism-app/builtin-api/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Separator, formatCount, cn } from "@asterism-app/sdk/ui";
import { configurationMessages as messages } from "../../../messages/configuration";
import { diagnosticMessages } from "../../../messages/diagnostics";
import { formatPrice } from "../../diagnostics/format";
import styles from "./configuration.module.css";

import shared from "../../../shared/shared.module.css";
/** Reads only current catalog data; the output limit is configured, and reference prices do not represent actual account charges. */
export function ModelPreview({ model, providerName }: { model: CatalogLanguageModel; providerName: string }) {
  const i18n = useI18n();
  const unknown = i18n.text(diagnosticMessages.unknown);
  const tokens = (value: number | null) => value === null ? unknown : i18n.formatMessage(messages.tokens, { count: formatCount(value) });
  const support = (value: boolean) => i18n.text(value ? messages.supported : messages.unsupported);
  const price = (value: UnitPrice | null | undefined) => value == null ? unknown : formatPrice(i18n, value);
  const rates = model.cost?.rates.text;
  return <div className={shared.toolStackSpacious}>
    <header className={shared.stackXs}>
      <h3 className={cn("type-label", styles.wrapAnywhere)}>{model.name}</h3>
      <p className="type-caption">{providerName}</p>
      <p className={cn("type-caption", styles.wrapAnywhere)}>{model.modelId}</p>
    </header>
    <dl className={shared.toolStack}>
      <Detail label={i18n.text(messages.contextWindow)}>{tokens(model.contextWindow)}</Detail>
      <Detail label={i18n.text(messages.outputLimit)}>{tokens(model.generation.maxOutputTokens)}</Detail>
      <Detail label={i18n.text(messages.thinkingCapability)}>{support(model.capabilities.reasoning)}</Detail>
      <Detail label={i18n.text(messages.toolCapability)}>{support(model.capabilities.tools)}</Detail>
    </dl>
    <Separator />
    <h4 className="type-label">{i18n.text(messages.baseTextPrices)}</h4>
    <dl className={shared.toolStack}>
      <Detail label={i18n.text(diagnosticMessages.input)}>{price(rates?.input)}</Detail>
      <Detail label={i18n.text(diagnosticMessages.cacheRead)}>{price(rates?.cacheRead)}</Detail>
      <Detail label={i18n.text(diagnosticMessages.output)}>{price(rates?.output)}</Detail>
      {rates?.cacheWrite && <Detail label={i18n.text(diagnosticMessages.cacheWrite)}>{price(rates.cacheWrite)}</Detail>}
      {rates?.reasoning && <Detail label={i18n.text(diagnosticMessages.reasoning)}>{price(rates.reasoning)}</Detail>}
    </dl>
    <p className="type-caption">{i18n.text(messages.referencePricesHint)}</p>
    {!!model.cost?.tiers.length && <p className="type-caption">
      {i18n.formatMessage(messages.priceTiersHint, { count: model.cost.tiers.length })}
    </p>}
  </div>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className={cn("type-caption", shared.between)}>
    <dt className={shared.muted}>{label}</dt>
    <dd className={styles.previewValue}>{children}</dd>
  </div>;
}
