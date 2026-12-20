import { RendererViewStateProvider, useI18n, useRendererObject, useRendererViewState, type RendererViewStateEntry, type ContentReader } from "@asterism-app/sdk/renderer";
import { Info } from "lucide-react";
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Virtualizer, type VirtualizerHandle } from "virtua";

import { FeedbackNotice } from "./Notice";
import { cn, Markdown } from "@asterism-app/sdk/ui";
import { conversationMessages } from "../../messages/conversation";
import { displayInputParts } from "@asterism-app/builtin-api/contracts";
import { ThinkingBlock } from "./ThinkingBlock";
import { generating, mountedTimelineIndexes, timelineKey, type TimelineItem } from "./timeline";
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
import { conversationTransition, immediateTransition, timelinePresenceMotion, type TimelinePresenceVariant } from "./motion";
import { blockLine } from "./block-shell";
import { isStartShifted } from "../../shared/record-window";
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

/**
 * Virtualized timeline: mounts only items near the viewport, so DOM size does not grow with conversation length.
 * Items restore per-item view state through viewState. Only live blocks and pending exits stay mounted offscreen.
 * Item spacing comes from each item's own top padding; absolutely positioned items cannot rely on sibling selectors.
 */
export function VirtualConversationTimeline({ items, target, presence, reducedMotion, viewState, scrollRef, startMargin, ref, onResize, onScrollEnd, onToggleProcess, onProcessMount }: {
  items: readonly TimelineItem[]; viewState: TimelineViewState; scrollRef: RefObject<HTMLElement | null>; startMargin: number;
  target: readonly TimelineItem[]; presence: ReturnType<typeof useTimelinePresence>; reducedMotion: boolean;
  ref: RefObject<VirtualizerHandle | null>; onResize?: () => void; onScrollEnd?: () => void;
  onToggleProcess(id: string): void;
  onProcessMount(id: string, button: HTMLButtonElement): void;
}) {
  const [previous, setPrevious] = useState(() => ({ items, shift: false }));
  let current = previous;
  if (previous.items !== items) {
    // Only a pure start prepend or pure head trim shifts virtua's measurements; folding and live output can also change item count.
    current = { items, shift: isStartShifted(previous.items, items, timelineKey) };
    setPrevious(current);
  }
  const present = useMemo(() => new Set(target.map(timelineKey)), [target]);
  const keepMounted = useMemo(() => [...new Set([...mountedTimelineIndexes(items),
    ...items.flatMap((item, index) => present.has(timelineKey(item)) ? [] : [index])])].sort((a, b) => a - b), [items, present]);
  return <Virtualizer ref={ref} data={items} scrollRef={scrollRef} startMargin={startMargin} shift={current.shift} keepMounted={keepMounted} onResize={onResize} onScrollEnd={onScrollEnd}>
    {(node, index) => {
      const key = timelineKey(node);
      return <TimelinePresenceItem key={key} itemKey={key} list={ref} index={index} variant={presenceVariant(node)} present={present.has(key)} enter={presence.entering.has(key)}
        reducedMotion={reducedMotion} onMount={presence.onMount} onExitComplete={presence.onExitComplete}>{node.kind === "conversation-process"
        ? <ConversationProcess node={node} onToggle={() => onToggleProcess(node.id)} onMount={onProcessMount} />
        : <NodeView node={node} entry={viewState.entry(key)} />}</TimelinePresenceItem>;
    }}
  </Virtualizer>;
}

function presenceVariant(node: TimelineItem): TimelinePresenceVariant {
  if (node.kind !== "message") return "default";
  return node.sender.kind === "user" ? "userMessage" : "incomingMessage";
}

function TimelinePresenceItem({ itemKey, list, index, variant, present, enter, reducedMotion, onMount, onExitComplete, children }: {
  list: RefObject<VirtualizerHandle | null>; index: number;
  itemKey: string; variant: TimelinePresenceVariant; present: boolean; enter: boolean; reducedMotion: boolean; children: ReactNode;
  onMount(key: string): () => void; onExitComplete(key: string): void;
}) {
  const [animateEntrance] = useState(enter);
  const slot = useRef<HTMLDivElement>(null);
  const preset = timelinePresenceMotion[variant];
  useLayoutEffect(() => onMount(itemKey), [itemKey, onMount]);
  // A cache miss must not replace Virtua's previous measurement with an empty Suspense fallback.
  useLayoutEffect(() => {
    if (list.current && slot.current?.querySelector("[data-markdown-pending]")) {
      slot.current.style.setProperty("--timeline-row-size", `${list.current.getItemSize(index)}px`);
    }
  }, [list, index]);
  return <div ref={slot} className={styles.timelineSlot} inert={!present} aria-hidden={!present || undefined}>
    <AnimatePresence initial={animateEntrance} mode="sync" onExitComplete={() => onExitComplete(itemKey)}>
      {present && <motion.div key={itemKey} className={styles.timelineItem}
        style={!reducedMotion && "origin" in preset ? { transformOrigin: preset.origin } : undefined}
        initial={reducedMotion ? false : preset.initial}
        animate={preset.animate}
        exit={reducedMotion ? preset.animate : preset.exit}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        {children}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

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
  return <MessageFooter node={node} text={texts.join("\n")}>{footer => <article data-conversation-message={node.id}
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
