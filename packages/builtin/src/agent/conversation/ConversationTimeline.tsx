import { RendererViewStateProvider, useI18n, useRendererObject, useRendererViewState, type RendererViewStateEntry, type RendererObjectContext } from "@asterism-app/sdk/renderer";
import { Info } from "lucide-react";
import { createContext, memo, PureComponent, use, useMemo, useState, type ReactNode, type RefObject } from "react";
import { motion } from "motion/react";

import { Notice } from "./Notice";
import { cn, Markdown } from "@asterism-app/sdk/ui";
import { conversationMessages } from "../../messages/conversation";
import { displayInputParts } from "@asterism-app/builtin-api/contracts";
import { ThinkingBlock } from "./ThinkingBlock";
import { generating, streamingRow, timelineKey, type ConversationOutput, type TimelineItem } from "./timeline";
import { ToolCall } from "./ToolCall";
import { MessageAttachments, type InputFile } from "../../shared/attachments";
import { BlockStateLine, Disclosure } from "./Disclosure";
import { TurnFooter } from "./TurnFooter";
import { MessageSender } from "./MessageSender";
import { MessageFooter } from "./MessageFooter";
import { TimelineViewState, viewStateKeys } from "./view-state";
import { ConversationProcess } from "./ConversationProcess";
import { settlingReplyIndex } from "./conversation-process";
import { CheckpointBody, CheckpointBoundary } from "./CheckpointBoundary";
import type { CheckpointDisplay } from "../checkpoint-display";
import { rowIndexAt, timelineRow } from "./navigation";
import { conversationTransition, timelinePresenceMotion, type TimelinePresenceVariant } from "./motion";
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
  return <MessageSourceProvider>{items.map(node => {
    const key = timelineKey(node);
    return <NodeView key={key} node={node} entry={store.entry(key)} />;
  })}</MessageSourceProvider>;
}

const MessageSource = createContext<Pick<RendererObjectContext, "ref" | "content"> | null>(null);

/** Attachment reads and copy-reference actions depend on object identity, not the session cursor. */
export function MessageSourceProvider({ children }: { children: ReactNode }) {
  const { ref, content } = useRendererObject();
  const value = useMemo(() => ({ ref, content }), [ref, content]);
  return <MessageSource value={value}>{children}</MessageSource>;
}

const StreamingRows = createContext<ConversationOutput["updates"]>(new Map());
export const StreamingRowsProvider = StreamingRows.Provider;

interface AgentTimelineProps {
  rows: RefObject<HTMLDivElement | null>;
  scroll: RefObject<HTMLDivElement | null>;
  items: readonly TimelineItem[];
  entering: ReadonlySet<string>;
  owners: ReadonlyMap<string, string>;
  reducedMotion: boolean;
  viewState: TimelineViewState;
  isFollowing(): boolean;
  onLayout(anchor?: number): void;
  onToggleProcess(id: string): void;
}

type ReadingSnapshot = "bottom" | {
  row: HTMLElement;
  offset: number;
  owner?: string;
};

/** Capture the old document immediately before React mutates it, not on every
 * scroll or when an asynchronous history request starts. Ordinary reflow is native. */
export class AgentTimeline extends PureComponent<AgentTimelineProps, {}, ReadingSnapshot> {
  override getSnapshotBeforeUpdate(previous: AgentTimelineProps): ReadingSnapshot | null {
    const { rows, scroll, items, owners, isFollowing } = this.props;
    const viewport = scroll.current;
    const list = rows.current;
    const before = previous.items;
    if (!viewport || !list || !before.length || before === items) return null;
    if (before.length === items.length && before.every((item, index) =>
      item === items[index] || timelineKey(item) === timelineKey(items[index]!))) return null;
    if (isFollowing()) return "bottom";

    // Only a disclosure change anchors its own button. Lingering keyboard focus
    // must not override the reader's position during unrelated structural edits.
    const top = viewport.scrollTop;
    const focused = list.querySelector<HTMLElement>(":scope > [data-process]:focus-within");
    if (focused && focused.offsetTop >= top && focused.offsetTop < top + viewport.clientHeight) {
      const id = focused.dataset.process;
      const prior = before.find(item => item.kind === "conversation-process" && item.id === id);
      if (prior?.kind === "conversation-process" && items.some(item =>
        item.kind === "conversation-process" && item.id === id && item.open !== prior.open)) {
        return { row: focused, offset: focused.offsetTop - top };
      }
    }
    // The reply starts at the lower edge of the process. Anchor that edge
    // independently of new text or a wrapping measurements row below it.
    const first = rowIndexAt(list, top);
    const last = rowIndexAt(list, Math.ceil(top + viewport.clientHeight) - 1);
    const index = settlingReplyIndex(before, items, first, last) ?? first;
    const row = timelineRow(list, index)!;
    return { row, offset: row.offsetTop - top, owner: owners.get(timelineKey(before[index]!)) };
  }

  override componentDidUpdate(_previous: AgentTimelineProps, _state: {}, saved?: ReadingSnapshot) {
    const { rows, items, onLayout } = this.props;
    if (!saved || !rows.current) return;
    if (saved === "bottom") return onLayout();
    if (rows.current.contains(saved.row)) return onLayout(saved.row.offsetTop - saved.offset);
    const index = items.findIndex(item => item.kind === "conversation-process" && item.id === saved.owner);
    onLayout(index < 0 ? undefined : timelineRow(rows.current, index)!.offsetTop);
  }

  override render() {
    const { rows, items, entering, reducedMotion, viewState, onToggleProcess } = this.props;
    return <div ref={rows}>{items.map(node => {
      const key = timelineKey(node);
      return <TimelineRow key={key} node={node} viewState={viewState}
        enter={!reducedMotion && entering.has(key)} onToggleProcess={onToggleProcess} />;
    })}</div>;
  }
}

function presenceVariant(node: TimelineItem): TimelinePresenceVariant {
  if (node.kind !== "message") return "default";
  return node.sender.kind === "user" ? "userMessage" : "incomingMessage";
}

const TimelineRow = memo(function TimelineRow({ node: slot, viewState, enter, onToggleProcess }: {
  node: TimelineItem; viewState: TimelineViewState; enter: boolean;
  onToggleProcess(id: string): void;
}) {
  // Only streaming rows subscribe. Keep the same NodeView mounted through the handoff to history.
  const node = streamingRow(slot) ? use(StreamingRows).get(slot) ?? slot : slot;
  const content = node.kind === "conversation-process"
    ? <ConversationProcess node={node} onToggle={() => onToggleProcess(node.id)} />
    : <NodeView node={node} entry={viewState.entry(timelineKey(node))} />;
  const className = cn(styles.timelineItem, (node.kind === "notice" || node.kind === "maintenance") && styles.noticeItem);
  if (node.kind !== "message" && node.kind !== "conversation-process" && node.kind !== "maintenance") {
    return <div className={className}>{content}</div>;
  }
  const preset = timelinePresenceMotion[presenceVariant(node)];
  return <motion.div className={className} data-process={node.kind === "conversation-process" ? node.id : undefined}
    style={"origin" in preset ? { transformOrigin: preset.origin } : undefined}
    initial={enter ? preset.initial : false} animate={preset.animate} transition={conversationTransition}>
    {content}
  </motion.div>;
});

/** Timeline items are projected from snapshots with stable identities; outer rerenders such as canvas dragging do not recompute existing items. */
const NodeView = memo(function NodeView({ node, entry }: { node: TimelineItem; entry: RendererViewStateEntry }) {
  return <RendererViewStateProvider value={entry}><NodeContent node={node} /></RendererViewStateProvider>;
});

function NodeContent({ node }: { node: TimelineItem }) {
  const i18n = useI18n();
  const streaming = generating(node);
  switch (node.kind) {
    case "message": return <MessageNode node={node} />;
    case "text": {
      const line = blockLine(node);
      return <article className={styles.textBlock}>
        {line && <BlockStateLine state={line} outset />}
        <WidgetMarkdownProvider><Markdown streaming={streaming}>{node.text}</Markdown></WidgetMarkdownProvider>
      </article>;
    }
    case "thinking": return <ThinkingBlock node={node} />;
    case "toolcall": return <ToolCall node={node} />;
    case "checkpoint": return <Summary checkpoint={node.checkpoint} />;
    case "checkpoint-boundary": return <CheckpointBoundary checkpoint={node.checkpoint} />;
    case "maintenance":
    case "notice": return <Notice node={node} />;
    case "turn-metrics": return <TurnFooter {...node} />;
    default: return null;
  }
}
/** Attachments sit beside the text surface on the sender's side; a files-only message carries the landing highlight on its attachments. */
function MessageNode({ node }: { node: Extract<TimelineItem, { kind: "message" }> }) {
  const source = use(MessageSource);
  if (!source) throw new Error("Conversation messages require a message source.");
  const user = node.sender.kind === "user";
  const parts = displayInputParts(node);
  const files = parts.filter((part): part is InputFile => part.kind !== "text");
  const texts = parts.flatMap(part => part.kind === "text" && part.text ? [part.text] : []);
  return <MessageFooter resource={source.ref} node={node} text={texts.join("\n")}>{footer => <article
    className={cn(styles.message, user ? styles.messageUser : styles.messageIncoming)}>
    <MessageSender sender={node.sender} />
    <MessageAttachments parts={files} content={source.content} align={user ? "end" : "start"} {...(texts.length ? {} : { "data-message-surface": "" })} />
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
    <span className={styles.summaryTitle}>{i18n.formatMessage(conversationMessages.compactionCompleted)}</span></>}>
    <CheckpointBody checkpoint={checkpoint} />
  </Disclosure>;
}
