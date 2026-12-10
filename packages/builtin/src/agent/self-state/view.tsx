import { TooltipHint, ToolHeader, Progress, StatusText, formatCount, thinkingLabels, modelSelectionMessages, usageLevelTones, cn } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import type { z } from "zod";
import { Bot, Coins, Cpu, Gauge, Timer } from "lucide-react";
import { availableThinkingLevels, LanguageModelCatalog, modelReference, parseModelExpression } from "@asterism-app/sdk/contracts";
import { formatUsageAmount, formatUsagePeriod, formatUsageQuantity, toolRenderer, useI18n, useRendererCatalogs, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { agentsMessages as messages } from "../../messages/agents";
import { contextMessages } from "../../messages/context";
import { usageMessages } from "../../messages/usage";
import { useModelNames } from "../../models/names";
import { ThinkingMeter } from "../../models/thinking-levels";
import { WindowMeter } from "../context/WindowMeter";
import { percent } from "../panel-kit";
import { balanceLevel, balanceUnit, quotaLevel } from "./usage";
import { GetAgentStateResult } from "./contract";
import shared from "../../shared/shared.module.css";
import styles from "../agent.module.css";

type State = z.infer<typeof GetAgentStateResult.schema>;
type Props = ToolRenderProps<State>;

const ratioOf = ({ used, max }: State["context"]) => used !== null && max ? Math.min(used / max, 1) : null;

function Header({ result }: Props) {
  const i18n = useI18n();
  const names = useModelNames();
  const data = result?.data;
  const ratio = data ? ratioOf(data.context) : null;
  return <ToolHeader label={i18n.text(messages.getState)} subject={data?.role}
    summary={data && (names.model(data.model) ?? data.model)}
    meta={ratio !== null && percent(i18n, data!.context.used!, data!.context.max!)} />;
}

function Panel({ icon, title, aside, children }: { icon: ReactNode; title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className={styles.statePanel}>
    <header className={cn("type-label", styles.statePanelHeader)}>
      {icon}<h4 className={shared.truncateGrow}>{title}</h4>{aside}
    </header>
    {children}
  </section>;
}

function Identity({ state }: { state: State }) {
  const i18n = useI18n();
  const names = useModelNames();
  const catalog = useRendererCatalogs().get(LanguageModelCatalog);
  const expression = parseModelExpression(state.model);
  const model = catalog?.languageModels.find(entry => modelReference(entry) === state.model) ?? null;
  // Levels come from current configuration; without it the selected level still reads as text.
  const levels = model ? availableThinkingLevels(model) : [];
  return <Panel icon={<Bot aria-hidden="true" />} title={i18n.text(messages.identity)}>
    <div className={styles.stateIdentityBlock}>
      <TooltipHint content={state.role}><p className={cn("type-section", shared.truncate)}>{state.role}</p></TooltipHint>
      <TooltipHint content={state.model}><p className={styles.stateModelRow}>
        <Cpu aria-hidden="true" size={14} className={shared.shrinkMuted} />
        <span className={shared.truncate}>{model?.name ?? expression?.model ?? state.model}</span>
      </p></TooltipHint>
      {expression && <p className={cn("type-caption", shared.truncate)}>{names.provider(expression.provider)}</p>}
    </div>
    <div className={cn("type-caption", styles.stateThinkingRow)}>
      <span>{i18n.text(messages.thinking)}</span>
      <span className={cn(styles.stateThinkingValue, state.thinking !== null && shared.foreground)}>
        <ThinkingMeter levels={levels} value={state.thinking} />
        {state.thinking === null ? i18n.text(modelSelectionMessages.providerDefault) : i18n.text(thinkingLabels[state.thinking])}
      </span>
    </div>
  </Panel>;
}

function Context({ context }: { context: State["context"] }) {
  const i18n = useI18n();
  const ratio = ratioOf(context);
  return <Panel icon={<Gauge aria-hidden="true" />} title={i18n.text(contextMessages.window)}>
    <div className={shared.between}>
      <p className={styles.stateContextCounts}>
        <span className={cn("type-page", shared.tabular)}>{context.used !== null ? formatCount(context.used) : "—"}</span>
        <span className={cn("type-caption", shared.truncate, shared.tabular)}>{context.max !== null
          ? i18n.formatMessage(contextMessages.windowOf, { window: formatCount(context.max) }) : i18n.text(contextMessages.tokens)}</span>
      </p>
      {ratio !== null && <span className={cn("type-section", shared.tabular)}>{percent(i18n, context.used!, context.max!)}</span>}
    </div>
    {context.used === null && <p className="type-caption">{i18n.text(contextMessages.noUsage)}</p>}
    {context.max === null && <p className="type-caption">{i18n.text(contextMessages.windowUnknown)}</p>}
    {context.used !== null && context.max !== null && <WindowMeter input={context.used} window={context.max} fill={styles.stateMeterFill} />}
  </Panel>;
}

function BalanceRow({ item }: { item: NonNullable<State["balance"]>[number] }) {
  const i18n = useI18n();
  const unit = balanceUnit(item.unit);
  const level = balanceLevel(item.remaining, unit);
  return <li className={styles.stateBalanceRow}>
    <p className={cn("type-caption", shared.rowSm)}>
      <span aria-hidden="true" className={cn(styles.stateLevelDot, usageLevelTones[level].dot)} />
      <TooltipHint content={item.name}><span className={shared.truncate}>{item.name}</span></TooltipHint>
    </p>
    <p className={cn("type-page", shared.tabular, level !== "available" && usageLevelTones[level].text)}>
      {formatUsageAmount(i18n, item.remaining, unit)}
    </p>
  </li>;
}

/** Results record absolute reset times; a countdown would drift as the call ages in history. */
function QuotaRow({ item }: { item: NonNullable<State["quota"]>[number] }) {
  const i18n = useI18n();
  const level = quotaLevel(item.remaining);
  const tone = usageLevelTones[level];
  const label = [item.name, item.periodSeconds === null ? null : formatUsagePeriod(i18n, item.periodSeconds)]
    .filter(part => part !== null).join(" · ") || i18n.text(messages.quota);
  const share = i18n.formatNumber(item.remaining, { style: "percent", maximumFractionDigits: 0 });
  return <li className={styles.stateQuotaRow}>
    <div className={cn("type-caption", shared.between)}>
      <TooltipHint content={label}><span className={shared.truncate}>{label}</span></TooltipHint>
      <span className={cn(shared.shrink, shared.tabular, level === "available" ? shared.foreground : tone.text)}>
        {i18n.formatMessage(usageMessages.remaining, { value: share })}
      </span>
    </div>
    <Progress className={cn(styles.stateQuotaBar, tone.track, tone.bar)} value={item.remaining * 100} aria-label={label} aria-valuetext={share} />
    {(item.amount || item.resetsAt) && <div className={cn("type-caption", shared.tabular, styles.stateQuotaMeta)}>
      {item.amount && <span>{formatUsageQuantity(i18n, item.amount.remaining, item.amount.limit, item.amount.unit)}</span>}
      {item.resetsAt && <span className={styles.stateQuotaReset}>{i18n.formatMessage(messages.resetsAt, {
        time: i18n.formatDate(Date.parse(item.resetsAt), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) })}</span>}
    </div>}
  </li>;
}

function Usage({ balance, quota, failed }: { balance: State["balance"]; quota: State["quota"]; failed: boolean }) {
  const i18n = useI18n();
  const allowances = quota?.filter(item => item.category === "allowance") ?? [];
  const rateLimits = quota?.filter(item => item.category === "rate_limit") ?? [];
  const empty = !balance && !quota;
  return <Panel icon={<Coins aria-hidden="true" />} title={i18n.text(messages.usage)}
    aside={failed && <StatusText tone="warning">{i18n.text(messages.usageUnavailable)}</StatusText>}>
    {balance && <ul className={styles.stateBalanceList}>{balance.map((item, index) => <BalanceRow key={index} item={item} />)}</ul>}
    {allowances.length > 0 && <ul className={styles.stateQuotaList}>{allowances.map((item, index) => <QuotaRow key={index} item={item} />)}</ul>}
    {rateLimits.length > 0 && <div className={styles.stateRateLimitGroup}>
      <p className={cn("type-label", shared.rowSm)}><Timer aria-hidden="true" size={14} />{i18n.text(usageMessages.rateLimits)}</p>
      <ul className={styles.stateQuotaList}>{rateLimits.map((item, index) => <QuotaRow key={index} item={item} />)}</ul>
    </div>}
    {empty && !failed && <p className="type-caption">{i18n.text(messages.noUsage)}</p>}
  </Panel>;
}

function Body({ result }: Props) {
  const data = result?.data;
  if (!data) return null;
  return <div className={styles.stateContainer}>
    <div className={styles.stateGrid}>
      <Identity state={data} />
      <Context context={data.context} />
      <Usage balance={data.balance} quota={data.quota} failed={result.kind === "partial"} />
    </div>
  </div>;
}

const header = { headerRenderer: Header };
export const agentStateToolRenderer = toolRenderer(GetAgentStateResult, {
  label: messages.getState, icon: <Bot size={14} />,
  input: header, execution: header, result: { headerRenderer: Header, bodyRenderer: Body },
});
