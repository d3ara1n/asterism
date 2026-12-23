import { TooltipHint, StatusLabel, cn } from "@asterism-app/sdk/ui";
import { useI18n, useRendererTools } from "@asterism-app/sdk/renderer";
import { AlignLeft, Brain, ChevronsDownUp, ChevronsUpDown, Wrench } from "lucide-react";
import { conversationMessages } from "../../messages/conversation";
import { thinkingMessages } from "../../messages/thinking";
import type { TimelineItem } from "./timeline";
import { ConversationSeam } from "./ConversationSeam";
import { IconSwap } from "./IconSwap";
import type { ToolCallNode } from "./tool-state";
import shared from "../../shared/shared.module.css";
import styles from "./timeline.module.css";

/** Distinct tools shown before the remainder collapses into a count. */
const visibleTools = 5;

function implementation(node: ToolCallNode): string | null {
  return ("outcome" in node ? node.outcome?.implementation?.id : undefined) ?? node.invocation?.implementation?.id ?? null;
}

/** Calls grouped by tool identity in first-use order. */
function toolGroups(tools: readonly ToolCallNode[]) {
  const groups = new Map<string, { key: string; node: ToolCallNode; count: number }>();
  for (const node of tools) {
    const key = JSON.stringify([node.name, implementation(node)]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { key, node, count: 1 });
  }
  return [...groups.values()];
}

export function ConversationProcess({ node, onToggle }: {
  node: Extract<TimelineItem, { kind: "conversation-process" }>;
  onToggle(): void;
}) {
  const i18n = useI18n();
  const tools = useRendererTools();
  const groups = toolGroups(node.tools);
  const { errors, warnings, partial, notices, compactions } = node.summary;
  return <ConversationSeam open={node.open} aria-expanded={node.open} onClick={onToggle} className={styles.processSeam}>
    <IconSwap swapKey={node.open ? "open" : "folded"}>{node.open ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}</IconSwap>
    <span className={shared.shrink}>{i18n.formatMessage(conversationMessages.executionProcess)}</span>
    {node.content.map(kind => <span key={kind} className={styles.processKind}>
      {kind === "thinking" ? <Brain aria-hidden="true" size={14} /> : <AlignLeft aria-hidden="true" size={14} />}
      <span className={shared.srOnly}>{i18n.text(kind === "thinking" ? thinkingMessages.thinkingTitle : conversationMessages.processText)}</span>
    </span>)}
    {node.tools.length > 0 && <>
      <span className={shared.srOnly}>{i18n.formatMessage(conversationMessages.processToolCount, { count: node.tools.length })}</span>
      <span aria-hidden="true" className={styles.processTools}>
        {groups.slice(0, visibleTools).map(group => {
          const icon = tools.icon(group.node.name, implementation(group.node));
          const label = tools.label(group.node.name, implementation(group.node)) ?? group.node.name;
          return <TooltipHint key={group.key} content={label}><span className={styles.processToolGroup}>
            {icon ?? <Wrench />}{group.count > 1 && group.count}
          </span></TooltipHint>;
        })}
        {groups.length > visibleTools && <span className={cn(shared.shrink, shared.tabular)}>+{groups.length - visibleTools}</span>}
      </span>
    </>}
    {errors > 0 && <span className={shared.shrink}>· <StatusLabel tone="error">{i18n.formatMessage(conversationMessages.processErrorCount, { count: errors })}</StatusLabel></span>}
    {warnings > 0 && <span className={shared.shrink}>· <StatusLabel tone="warning">{i18n.formatMessage(conversationMessages.processWarningCount, { count: warnings })}</StatusLabel></span>}
    {partial > 0 && <span className={shared.shrink}>· <StatusLabel tone="warning">{i18n.formatMessage(conversationMessages.processPartialCount, { count: partial })}</StatusLabel></span>}
    {notices > 0 && <span className={shared.shrink}>· {i18n.formatMessage(conversationMessages.processNoticeCount, { count: notices })}</span>}
    {compactions > 0 && <span className={shared.shrink}>· {i18n.formatMessage(conversationMessages.processCompactionCount, { count: compactions })}</span>}
  </ConversationSeam>;
}
