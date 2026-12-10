import { TooltipHint, ScrollArea, Badge, cn, formatCount } from "@asterism-app/sdk/ui";
import type { CSSProperties, ReactNode } from "react";
import { motion } from "motion/react";
import { useI18n, type I18n } from "@asterism-app/sdk/renderer";
import type { AgentRequestContextData } from "@asterism-app/builtin-api/contracts";
import { contextMessages as messages } from "../messages/context";
import shared from "../shared/shared.module.css";
import styles from "./agent.module.css";

/** Layout and chart components shared by agent auxiliary panels. */
export const ease = [0.2, 0.8, 0.2, 1] as const;
export const stripes: CSSProperties = { backgroundImage: "repeating-linear-gradient(-45deg, var(--border) 0 2px, transparent 2px 5px)" };
export const percent = (i18n: I18n, part: number, total: number, digits?: number) =>
  total > 0 ? i18n.formatNumber(part / total, { style: "percent", maximumFractionDigits: digits ?? (part / total < 0.01 && part > 0 ? 1 : 0) }) : "—";

export function PanelBody({ children }: { children: ReactNode }) {
  return <ScrollArea className={styles.panelScroll} contentClassName={styles.panelContent}>{children}</ScrollArea>;
}
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className={styles.panelSection}>
    <div className={shared.between}><h4 className="type-label">{title}</h4>
      {aside && <div className={cn("type-caption", shared.tabular)}>{aside}</div>}</div>
    {children}
  </section>;
}
export function Swatch({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden="true" className={cn(styles.swatch, className)} style={style} />;
}
/** Numeric item: label, tabular value, and optional explanation; multiple items form a grid. */
export function Stat({ label, value, caption }: { label: ReactNode; value: ReactNode; caption?: ReactNode }) {
  return <div className={styles.stat}>
    <dt className="type-caption">{label}</dt>
    <dd className={cn("type-section", shared.truncate, shared.tabular)}>{value}</dd>
    {caption && <dd className={cn("type-caption", shared.truncate, shared.tabular)}>{caption}</dd>}
  </div>;
}
export function Stats({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 }) {
  return <dl className={cn(styles.stats, columns === 3 ? styles.statsThree : styles.statsTwo)}>{children}</dl>;
}

function SystemRow({ label, detail, value, total, color, nested = false }: { label: string; detail?: string; value: number; total: number; color: string; nested?: boolean }) {
  const i18n = useI18n();
  return <li className={cn(styles.systemRow, nested && styles.systemRowNested)}>
    <div className={styles.systemRowLine}>
      <TooltipHint content={detail ?? label}><span className={cn(shared.truncateGrow, nested ? ["type-caption", shared.foreground] : "type-body")}>{label}</span></TooltipHint>
      <span className={cn("type-caption", shared.tabular)}>{i18n.formatMessage(messages.characters, { count: formatCount(value) })}</span>
      <span className={cn("type-label", styles.percentColumn, shared.tabular)}>{percent(i18n, value, total)}</span>
    </div>
    {!nested && <div className={styles.systemBarTrack}>
      <motion.div className={cn(styles.systemBarFill, color)} initial={{ width: 0 }} animate={{ width: total ? `${value / total * 100}%` : 0 }}
        transition={{ duration: 0.5, ease }} />
    </div>}
  </li>;
}
/** System prompt blocks and tool names actually sent in one request; shows only character counts and proportions, without converting to tokens. */
export function SystemComposition({ diagnostics }: { diagnostics: AgentRequestContextData }) {
  const i18n = useI18n();
  const blocks = diagnostics.system ?? [];
  const total = blocks.reduce((sum, block) => sum + block.characters, 0);
  const sum = (kind: string) => blocks.filter(block => block.kind === kind).reduce((value, block) => value + block.characters, 0);
  const files = blocks.flatMap(block => block.kind === "context" ? [block] : []);
  const roles = blocks.flatMap(block => block.kind === "agent" ? [block.role] : []);
  const tools = diagnostics.tools;
  return <div className={styles.systemComposition}>
    {diagnostics.system && <ul className={styles.systemList}>
      <SystemRow total={total} label={i18n.text(messages.environment)} value={sum("system")} color={styles.systemBarEnvironment} />
      <SystemRow total={total} label={roles.length ? `${i18n.text(messages.agent)} · ${roles.join(", ")}` : i18n.text(messages.agent)} value={sum("agent")} color={styles.systemBarAgent} />
      <li><ul className={styles.systemNestedList}>
        <SystemRow total={total} label={`${i18n.text(messages.injected)} · ${i18n.formatMessage(messages.injectedCount, { count: files.length })}`} value={sum("context")} color={styles.systemBarInjected} />
        {files.map((file, index) => <SystemRow total={total} key={`${file.file}:${index}`} nested label={file.file.split(/[\\/]/).at(-1) ?? file.file}
          detail={file.file} value={file.characters} color={styles.systemBarInjected} />)}
      </ul></li>
    </ul>}
    {tools && <div className={styles.systemTools}>
      <div className={styles.systemToolsHeader}><span className="type-body">{i18n.text(messages.tools)}</span>
        <span className="type-caption">{i18n.formatMessage(messages.toolCount, { count: tools.length })}</span></div>
      {tools.length > 0 && <div className={styles.systemToolBadges}>{tools.map(name => <Badge key={name} variant="secondary" className="type-code">{name}</Badge>)}</div>}
    </div>}
  </div>;
}
