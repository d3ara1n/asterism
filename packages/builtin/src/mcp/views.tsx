import { TooltipHint, StatusIcon, ItemGroup, Item, ItemContent, ItemTitle, ItemDescription, ItemMedia, cn, mcpMessages as messages, phaseTone } from "@asterism-app/sdk/ui";
import { useI18n } from "@asterism-app/sdk/renderer";
import type { ConnectionPhase } from "@asterism-app/sdk/contracts";
import shared from "../shared/shared.module.css";
import styles from "./mcp.module.css";

/** Server summary shared by host cards, catalog results, and connection results: status, name, and tool count (unindexed when no catalog has been established). */
export interface ServerSummaryData { name: string; enabled: boolean; connection: ConnectionPhase; indexed: boolean; toolCount: number; error: string | null }

export function ServerSummary({ server }: { server: ServerSummaryData }) {
  const i18n = useI18n();
  return <>
    <StatusIcon tone={server.enabled ? phaseTone[server.connection] : "neutral"} className={shared.iconSm} />
    <span className={shared.srOnly}>{server.enabled ? i18n.formatMessage(messages.state, { state: server.connection }) : i18n.text(messages.disabled)}</span>
    <TooltipHint content={server.name}><span className={cn("type-body", shared.truncate)}>{server.name}</span></TooltipHint>
    <span className={cn("type-caption", styles.serverSummaryCount)}>
      {server.indexed ? i18n.formatMessage(messages.tools, { count: server.toolCount }) : i18n.text(messages.unindexed)}
    </span>
  </>;
}

/** Single-line error when collapsed; read the full error in the expanded card area or result details. */
export function ServerError({ error, className }: { error: string | null; className?: string }) {
  return error ? <TooltipHint content={error}><p className={cn("type-caption", styles.serverError, className)}>{error}</p></TooltipHint> : null;
}

/** Compact outline item for tool results: status, name, and tool count on one row; an error adds one clipped line beneath the name. */
export function ServerItem({ server, listItem = false }: { server: ServerSummaryData; listItem?: boolean }) {
  const i18n = useI18n();
  return <Item role={listItem ? "listitem" : undefined} variant="outline" size="sm"
    className={cn(styles.serverItem, !server.enabled && styles.serverDisabled)}>
    <ItemMedia><StatusIcon tone={server.enabled ? phaseTone[server.connection] : "neutral"} className={shared.iconSm} /></ItemMedia>
    <ItemContent className={styles.serverItemContent}>
      <ItemTitle className={styles.serverItemTitle}>
        <TooltipHint content={server.name}><span className={shared.truncate}>{server.name}</span></TooltipHint>
        <span className={shared.srOnly}>{server.enabled ? i18n.formatMessage(messages.state, { state: server.connection }) : i18n.text(messages.disabled)}</span>
      </ItemTitle>
      {server.error && <TooltipHint content={server.error}><ItemDescription className={cn("type-caption", styles.serverItemError)}>{server.error}</ItemDescription></TooltipHint>}
    </ItemContent>
    <span className={cn("type-caption", styles.serverItemCount)}>
      {server.indexed ? i18n.formatMessage(messages.tools, { count: server.toolCount }) : i18n.text(messages.unindexed)}
    </span>
  </Item>;
}

/** Server collections can be long: items flow into as many columns as the result width allows. */
export function ServerItems({ servers }: { servers: readonly ServerSummaryData[] }) {
  return <div className={styles.serverGridContainer}>
    <ItemGroup className={styles.serverGrid}>
      {servers.map((server, index) => <ServerItem key={index} server={server} listItem />)}
    </ItemGroup>
  </div>;
}

export interface ToolEntryData { name: string; title?: string; description?: string; server?: string }

export function ToolEntry({ name, title, description, server }: ToolEntryData) {
  return <div className={styles.toolEntry}>
    <TooltipHint content={name}><span className={cn("type-code", styles.toolName)} translate="no">{title ? `${title} · ${name}` : name}</span></TooltipHint>
    {server && <span className={cn("type-caption", shared.muted)} translate="no">{server}</span>}
    {description && <TooltipHint content={description}><span className={cn("type-caption", styles.toolDescription)}>{description}</span></TooltipHint>}
  </div>;
}
const toolKey = (tool: ToolEntryData, index: number) => `${tool.server ?? ""}/${tool.name}/${index}`;

/** Tool entries flow with their containing card or paginated result, without a nested scroll area. */
export function ToolList({ tools }: { tools: readonly ToolEntryData[] }) {
  return <ul className={shared.toolStack}>{tools.map((tool, index) => <li key={toolKey(tool, index)}><ToolEntry {...tool} /></li>)}</ul>;
}

export function Instructions({ text }: { text: string }) {
  const i18n = useI18n();
  return <div className={styles.instructions}>
    <p className="type-label">{i18n.text(messages.instructions)}</p>
    <TooltipHint content={text}><p className={cn("type-caption", styles.instructionsText)}>{text}</p></TooltipHint>
  </div>;
}

/** Paginated results deliver only one page; indicate remaining entries when the total exceeds this page. */
export function PageNote({ shown, total }: { shown: number; total: number }) {
  const i18n = useI18n();
  return total > shown ? <p className={cn("type-caption", styles.pageNote)}>{i18n.formatMessage(messages.page, { shown, total })}</p> : null;
}
