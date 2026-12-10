import { TooltipHint, ToolHeader, ToolScrollArea, Badge, ToggleGroup, ToggleGroupItem, formatCount, cn } from "@asterism-app/sdk/ui";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { motion } from "motion/react";
import { AudioLines, Brain, Check, FileText, Image, Minus, Video, Wrench } from "lucide-react";
import { modelMediaModalities, type ModelMediaModality } from "@asterism-app/sdk/contracts";
import { useI18n, type ToolRenderProps, type ToolRendererDefinition } from "@asterism-app/sdk/renderer";
import { modelMessages as messages } from "../messages/models";
import { configurationMessages } from "../messages/configuration";
import { diagnosticMessages } from "../messages/diagnostics";
import { resourceMessages } from "../messages/resources";
import { inputText } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { ease } from "../agent/panel-kit";
import { formatPrice } from "../agent/diagnostics/format";
import { useModelNames } from "./names";
import { ThinkingLevelChips } from "./thinking-levels";
import { groupByProvider, priceSections, priceTables, type PriceItem, type PriceModality } from "./view-model";
import type { GetModelResult, ListModelsResult } from "./contract";
import shared from "../shared/shared.module.css";
import styles from "./models.module.css";

/* ---------- list_models ---------- */

type ListProps = ToolRenderProps<z.infer<typeof ListModelsResult.schema>>;

function ListHeader({ result }: ListProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader label={i18n.text(messages.list)} meta={data && [
    i18n.formatMessage(configurationMessages.modelCount, { count: data.length }),
    i18n.formatMessage(messages.providerCount, { count: groupByProvider(data).length }),
  ].join(" · ")} />;
}

function ListBody({ result }: ListProps) {
  const i18n = useI18n();
  const names = useModelNames();
  const data = result?.data;
  if (!data) return null;
  if (!data.length) return <p className="type-caption">{i18n.text(messages.empty)}</p>;
  const groups = groupByProvider(data.slice(0, TOOL_BODY_LINE_LIMIT));
  return <div className={styles.listContainer}>
    <ToolScrollArea className={shared.toolScrollTall}><div className={styles.providerGrid}>
      {groups.map(group => <section key={group.provider} className={styles.providerGroup}>
        <header className={styles.providerHeader}>
          <TooltipHint content={group.provider}><h4 className={cn("type-label", styles.providerName)}>{names.provider(group.provider)}</h4></TooltipHint>
          <Badge variant="secondary" className={styles.providerCountBadge}>{group.models.length}</Badge>
        </header>
        <ul className={styles.modelList}>{group.models.map(entry => {
          const name = names.model(entry.expression);
          return <TooltipHint key={entry.expression} content={entry.expression}><li className={styles.modelItem}>
            <p className={styles.modelName}>{name ?? entry.model}</p>
            {name && <p className={cn("type-caption type-code", shared.truncate)}>{entry.model}</p>}
          </li></TooltipHint>;
        })}</ul>
      </section>)}
    </div></ToolScrollArea>
    {data.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption">
      {i18n.formatMessage(resourceMessages.omitted, { count: data.length - TOOL_BODY_LINE_LIMIT })}
    </p>}
  </div>;
}

export const listModelsView: ToolRendererDefinition<z.infer<typeof ListModelsResult.schema>> = {
  input: { headerRenderer: ListHeader },
  execution: { headerRenderer: ListHeader },
  result: { headerRenderer: ListHeader, bodyRenderer: ListBody },
};

/* ---------- get_model ---------- */

type LanguageModelInfo = z.infer<typeof GetModelResult.schema>;
type GetProps = ToolRenderProps<LanguageModelInfo>;

function GetHeader({ args, result }: GetProps) {
  const i18n = useI18n();
  const names = useModelNames();
  const data = result?.data;
  const expression = data?.model ?? inputText(args, "model");
  const slash = expression?.indexOf("/") ?? -1;
  const provider = data?.provider ?? (slash > 0 ? expression!.slice(0, slash) : undefined);
  return <ToolHeader label={i18n.text(messages.get)} subject={provider && names.provider(provider)}
    summary={data?.name ?? (expression && (names.model(expression) ?? (slash > 0 ? expression.slice(slash + 1) : expression)))}
    meta={data?.contextWindow != null && i18n.formatMessage(configurationMessages.tokens, { count: formatCount(data.contextWindow) })} />;
}

function Capability({ icon, label, supported }: { icon: ReactNode; label: string; supported: boolean }) {
  const i18n = useI18n();
  const state = i18n.text(supported ? configurationMessages.supported : configurationMessages.unsupported);
  return <TooltipHint content={state}><span className={cn("type-caption", styles.capability,
    supported ? styles.capabilitySupported : styles.capabilityUnsupported)}>
    {icon}<span>{label}</span>
    {supported ? <Check size={14} aria-hidden="true" className={shared.success} /> : <Minus size={14} aria-hidden="true" />}
    <span className={shared.srOnly}>{state}</span>
  </span></TooltipHint>;
}

function Bar({ share, className }: { share: number | null; className: string }) {
  return <div className={cn(styles.barTrack, share === null ? styles.barTrackEmpty : styles.barTrackFilled)}>
    {share !== null && <motion.div className={cn(styles.barFill, className)} initial={{ width: 0 }}
      animate={{ width: `${Math.max(share, 0) * 100}%` }} transition={{ duration: 0.6, ease }} />}
  </div>;
}

function Row({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return <li className={cn("type-caption", styles.metricRow)}>
    <TooltipHint content={label}><span className={shared.truncate}>{label}</span></TooltipHint>{children}
    <span className={styles.metricValue}>{value}</span>
  </li>;
}

const modalityLabels = { text: messages.text, image: messages.image, audio: messages.audio, video: messages.video } satisfies Record<PriceModality, unknown>;
const inputModalities = {
  image: { label: messages.image, icon: Image }, audio: { label: messages.audio, icon: AudioLines },
  video: { label: messages.video, icon: Video }, document: { label: messages.document, icon: FileText },
} satisfies Record<ModelMediaModality, unknown>;

/** Every media modality with configured ones filled, matching the thinking level scale; text input is always accepted and not listed. */
function InputModalityChips({ supported }: { supported: readonly ModelMediaModality[] }) {
  const i18n = useI18n();
  return <ul className={styles.chipList}>{modelMediaModalities.map(modality => {
    const on = supported.includes(modality), { label, icon: Icon } = inputModalities[modality];
    return <li key={modality} className={cn("type-caption", styles.chip,
      on ? styles.chipSupported : styles.chipUnsupported)}>
      <Icon size={12} aria-hidden="true" className={shared.shrink} />
      <span className={on ? undefined : styles.chipStruck}>{i18n.text(label)}</span>
      {!on && <span className={shared.srOnly}> · {i18n.text(configurationMessages.unsupported)}</span>}
    </li>;
  })}</ul>;
}
const itemLabels = {
  input: diagnosticMessages.input, cacheRead: diagnosticMessages.cacheRead, cacheWrite: diagnosticMessages.cacheWrite,
  output: diagnosticMessages.output, reasoning: diagnosticMessages.reasoning,
} satisfies Record<PriceItem, unknown>;
const itemColors: Record<PriceItem, string> = {
  input: styles.barInput, cacheRead: styles.barCacheRead, cacheWrite: styles.barCacheWrite, output: styles.barOutput, reasoning: styles.barReasoning,
};

function Prices({ cost }: { cost: LanguageModelInfo["cost"] }) {
  const i18n = useI18n();
  const tables = priceTables(cost);
  const [selected, setSelected] = useState(0);
  const table = tables[Math.min(selected, tables.length - 1)];
  const sections = table ? priceSections(table.rates) : [];
  return <section className={shared.toolStack}>
    <div className={styles.sectionHeader}>
      <h4 className="type-label">{i18n.text(messages.prices)}</h4>
      {tables.length > 1 && <ToggleGroup type="single" variant="segmented" size="sm" value={String(selected)}
        onValueChange={value => value && setSelected(Number(value))} aria-label={i18n.text(messages.priceTier)}>
        {tables.map((entry, index) => <ToggleGroupItem key={index} value={String(index)} className={cn("type-caption", styles.tierToggle)}>
          {entry.fromInputTokens === null ? i18n.text(diagnosticMessages.basePrice)
            : i18n.formatMessage(messages.tierFrom, { count: formatCount(entry.fromInputTokens) })}
        </ToggleGroupItem>)}
      </ToggleGroup>}
    </div>
    {sections.length ? sections.map(section => <div key={section.modality} className={shared.stackSm}>
      {(sections.length > 1 || section.modality !== "text") && <p className="type-caption">{i18n.text(modalityLabels[section.modality])}</p>}
      <ul className={shared.stackSm}>{section.rows.map(row => <Row key={row.item} label={i18n.text(itemLabels[row.item])} value={formatPrice(i18n, row.price)}>
        <Bar share={row.share} className={itemColors[row.item]} />
      </Row>)}</ul>
    </div>) : <p className="type-caption">{i18n.text(messages.noPrices)}</p>}
  </section>;
}

function GetBody({ result }: GetProps) {
  const i18n = useI18n();
  const model = result?.data;
  if (!model) return null;
  const unknown = i18n.text(diagnosticMessages.unknown);
  const tokens = (value: number | null) => value === null ? unknown : i18n.formatMessage(configurationMessages.tokens, { count: formatCount(value) });
  const window = model.contextWindow, output = model.generation.maxOutputTokens;
  const scale = Math.max(window ?? 0, output ?? 0);
  const share = (value: number | null) => value === null || !scale ? null : value / scale;
  return <div className={styles.detailBody}>
    <header className={styles.detailHeader}>
      <div className={shared.minW0}>
        <h3 className={cn("type-section", styles.wrapAnywhere)}>{model.name}</h3>
        <p className={cn("type-caption type-code", styles.wrapAnywhere)}>{model.model}</p>
      </div>
      <div className={styles.capabilityList}>
        <Capability icon={<Brain size={14} aria-hidden="true" />} label={i18n.text(configurationMessages.thinkingCapability)} supported={model.capabilities.reasoning} />
        <Capability icon={<Wrench size={14} aria-hidden="true" />} label={i18n.text(configurationMessages.toolCapability)} supported={model.capabilities.tools} />
      </div>
    </header>
    {model.capabilities.reasoning && <section className={shared.toolStack}>
      <h4 className="type-label">{i18n.text(messages.thinkingLevels)}</h4>
      <ThinkingLevelChips supported={model.capabilities.thinkingLevels} />
    </section>}
    <section className={shared.toolStack}>
      <h4 className="type-label">{i18n.text(messages.inputModalities)}</h4>
      <InputModalityChips supported={model.capabilities.inputModalities ?? []} />
    </section>
    <section className={shared.toolStack}>
      <h4 className="type-label">{i18n.text(messages.capacity)}</h4>
      <ul className={shared.stackSm}>
        <Row label={i18n.text(configurationMessages.contextWindow)} value={tokens(window)}><Bar share={share(window)} className={styles.barContext} /></Row>
        <Row label={i18n.text(messages.outputLimit)} value={tokens(output)}><Bar share={share(output)} className={styles.barOutput} /></Row>
      </ul>
    </section>
    <Prices cost={model.cost} />
  </div>;
}

const getHeader = { headerRenderer: GetHeader };
export const getModelView: ToolRendererDefinition<LanguageModelInfo> = {
  input: getHeader, execution: getHeader,
  result: { headerRenderer: GetHeader, bodyRenderer: GetBody },
};
