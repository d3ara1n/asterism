import { RendererViewStateProvider, useI18n, useRendererObject, useRendererViewState, type RendererViewStateEntry, type ContentReader } from "@asterism-app/sdk/renderer";
import { Info } from "lucide-react";
import { Component, memo, useState, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";

import { FeedbackNotice } from "./Notice";
import { cn, Markdown } from "@asterism-app/sdk/ui";
import { conversationMessages } from "../../messages/conversation";
import { displayInputParts } from "@asterism-app/builtin-api/contracts";
import { ThinkingBlock } from "./ThinkingBlock";
import { generating, timelineKey, type TimelineItem } from "./timeline";
import { ToolCall } from "./ToolCall";
import { MessageAttachments, type InputFile } from "../../shared/attachments";
import { BlockStateLine, Disclosure } from "./Disclosure";
import { TurnFooter } from "./TurnFooter";
import { MessageSender } from "./MessageSender";
import { MessageFooter } from "./MessageFooter";
import { TimelineViewState, viewStateKeys } from "./view-state";
import { ConversationProcess } from "./ConversationProcess";
import { MaintenanceMarker } from "./MaintenanceMarker";
import { CheckpointBody, CompressionSummary } from "./CompressionSummary";
import type { CheckpointDisplay } from "../checkpoint-display";
import type { useTimelinePresence } from "./timeline-presence";
import { rowIndexAt, timelineRow } from "./navigation";
import { conversationTransition, immediateTransition, timelinePresenceMotion, type TimelinePresenceVariant } from "./motion";
import { blockLine } from "./block-shell";
import { WidgetMarkdownProvider } from "../../widget/provider";
import styles from "./timeline.module.css";

import sharedStyles from "../../shared/shared.module.css";
const messageSurface: Record<Extract<TimelineItem, { kind: "message" }>["sender"]["kind"], string> = {
  user: styles.messageSurfaceUser,
  agent: styles.messageSurfaceAgent,
  event: styles.messageSurfaceEvent,
};

/** Item view state survives remounts when supplied by the caller; otherwise it lives with this component. */
export function ConversationTimeline({ items, viewState }: { items: readonly TimelineItem[]; viewState?: TimelineViewState }) {
  const [local] = useState(() => new TimelineViewState());
  const store = viewState ?? local;
  return <>{items.map(node => {
    const key = timelineKey(node);
    return <NodeView key={key} node={node} entry={store.entry(key)} />;
  })}</>;
}

interface AgentTimelineProps {
  rows: RefObject<HTMLDivElement | null>;
  scroll: RefObject<HTMLDivElement | null>;
  presence: ReturnType<typeof useTimelinePresence>;
  owners: ReadonlyMap<string, string>;
  reducedMotion: boolean;
  viewState: TimelineViewState;
  isFollowing(): boolean;
  restore(top: number): void;
  onToggleProcess(id: string): void;
}

interface ReadingSnapshot {
  row: HTMLElement;
  offset: number;
  owner?: string;
}

/** Capture the old document immediately before React mutates it, not on every
 * scroll or when an asynchronous history request starts. Ordinary reflow is native. */
export class AgentTimeline extends Component<AgentTimelineProps, {}, ReadingSnapshot> {
  override getSnapshotBeforeUpdate(previous: AgentTimelineProps): ReadingSnapshot | null {
    const { rows, scroll, presence, owners, isFollowing } = this.props;
    const viewport = scroll.current;
    const list = rows.current;
    const before = previous.presence.items;
    if (!viewport || !list || !before.length || isFollowing() || before === presence.items) return null;
    if (before.length === presence.items.length && before.every((item, index) =>
      item === presence.items[index] || timelineKey(item) === timelineKey(presence.items[index]!))) return null;

    // Disclosure inserts its body above the focused summary. Keep the control
    // under the reader's hand, including when Motion finishes removing the body.
    const focused = list.querySelector<HTMLElement>(":scope > [data-process]:focus-within");
    const top = viewport.scrollTop;
    if (focused && focused.offsetTop >= top && focused.offsetTop < top + viewport.clientHeight) {
      return { row: focused, offset: focused.offsetTop - top };
    }
    const index = rowIndexAt(list, top);
    const row = timelineRow(list, index)!;
    return { row, offset: row.offsetTop - top, owner: owners.get(timelineKey(before[index]!)) };
  }

  override componentDidUpdate(_previous: AgentTimelineProps, _state: {}, saved?: ReadingSnapshot) {
    const { rows, scroll, presence, restore } = this.props;
    if (!saved || !rows.current || !scroll.current) return;
    let top: number;
    if (rows.current.contains(saved.row)) top = saved.row.offsetTop - saved.offset;
    else {
      if (!saved.owner) return;
      const index = presence.items.findIndex(item => item.kind === "conversation-process" && item.id === saved.owner);
      if (index < 0) return;
      top = timelineRow(rows.current, index)!.offsetTop;
    }
    if (Math.abs(scroll.current.scrollTop - top) > 1) restore(top);
  }

  override render() {
    const { rows, presence, reducedMotion, viewState, onToggleProcess } = this.props;
    return <div ref={rows}>{presence.items.map(node => {
      const key = timelineKey(node);
      return <TimelinePresenceItem key={key} itemKey={key} node={node} viewState={viewState} present={presence.present.has(key)}
        enter={presence.entering.has(key)} reducedMotion={reducedMotion} onExitComplete={presence.onExitComplete}
        onToggleProcess={onToggleProcess} />;
    })}</div>;
  }
}

function presenceVariant(node: TimelineItem): TimelinePresenceVariant {
  if (node.kind !== "message") return "default";
  return node.sender.kind === "user" ? "userMessage" : "incomingMessage";
}

const TimelinePresenceItem = memo(function TimelinePresenceItem({ itemKey, node, viewState, present, enter, reducedMotion, onExitComplete, onToggleProcess }: {
  itemKey: string; node: TimelineItem; viewState: TimelineViewState; present: boolean; enter: boolean; reducedMotion: boolean;
  onExitComplete(key: string): void;
  onToggleProcess(id: string): void;
}) {
  const preset = timelinePresenceMotion[presenceVariant(node)];
  return <div className={styles.timelineSlot} data-process={node.kind === "conversation-process" ? "" : undefined}
    inert={!present} aria-hidden={!present || undefined}>
    <AnimatePresence initial={enter} mode="sync" onExitComplete={() => onExitComplete(itemKey)}>
      {present && <motion.div key={itemKey} className={styles.timelineItem}
        style={!reducedMotion && "origin" in preset ? { transformOrigin: preset.origin } : undefined}
        initial={reducedMotion ? false : preset.initial}
        animate={preset.animate}
        exit={reducedMotion ? preset.animate : preset.exit}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        {node.kind === "conversation-process"
          ? <ConversationProcess node={node} onToggle={() => onToggleProcess(node.id)} />
          : <NodeView node={node} entry={viewState.entry(itemKey)} />}
      </motion.div>}
    </AnimatePresence>
  </div>;
});

/** Timeline items are projected from snapshots with stable identities; outer rerenders such as canvas dragging do not recompute existing items. */
const NodeView = memo(function NodeView({ node, entry }: { node: TimelineItem; entry: RendererViewStateEntry }) {
  return <RendererViewStateProvider value={entry}><NodeContent node={node} /></RendererViewStateProvider>;
});

function NodeContent({ node }: { node: TimelineItem }) {
  const i18n = useI18n();
  const object = useRendererObject();
  const streaming = generating(node);
  switch (node.kind) {
    case "message": return <MessageNode node={node} content={object.content} />;
    case "text": {
      const line = blockLine(node);
      return <article className={styles.textBlock}>
        {line && <BlockStateLine state={line} outset />}
        <WidgetMarkdownProvider><Markdown streaming={streaming}>{node.text}</Markdown></WidgetMarkdownProvider>
      </article>;
    }
    case "thinking": return node.text.trim() ? <ThinkingBlock node={node} /> : null;
    case "toolcall": return <ToolCall node={node} />;
    case "checkpoint": return <Summary checkpoint={node.checkpoint} />;
    case "compression-boundary": return <CompressionSummary checkpoint={node.checkpoint} />;
    case "maintenance": return <MaintenanceMarker node={node} />;
    case "turn-metrics": return <TurnFooter {...node} />;
    case "notice": return <FeedbackNotice node={node} />;
    default: return null;
  }
}
/** Attachments sit beside the text surface on the sender's side; a files-only message carries the landing highlight on its attachments. */
function MessageNode({ node, content }: { node: Extract<TimelineItem, { kind: "message" }>; content: ContentReader }) {
  const user = node.sender.kind === "user";
  const parts = displayInputParts(node);
  const files = parts.filter((part): part is InputFile => part.kind !== "text");
  const texts = parts.flatMap(part => part.kind === "text" && part.text ? [part.text] : []);
  return <MessageFooter node={node} text={texts.join("\n")}>{footer => <article
    className={cn(styles.message, user ? styles.messageUser : styles.messageIncoming)}>
    <MessageSender sender={node.sender} />
    <MessageAttachments parts={files} content={content} align={user ? "end" : "start"} {...(texts.length ? {} : { "data-message-surface": "" })} />
    {texts.length > 0 && <div data-message-surface="" className={cn(styles.messageSurface, messageSurface[node.sender.kind])}>
      {texts.map((text, index) => <Markdown key={index}>{text}</Markdown>)}
    </div>}
    {footer}
  </article>}</MessageFooter>;
}
function Summary({ checkpoint }: { checkpoint: CheckpointDisplay }) {
  const [open, setOpen] = useRendererViewState(viewStateKeys.disclosure, false);
  const i18n = useI18n();
  return <Disclosure open={open} onOpenChange={setOpen} header={<><Info size={14} className={sharedStyles.iconSm} />
    <span className={styles.summaryTitle}>{i18n.formatMessage(conversationMessages.contextSummary)}</span></>}>
    <CheckpointBody checkpoint={checkpoint} />
  </Disclosure>;
}
