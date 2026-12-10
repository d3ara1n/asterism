import { StatusIcon } from "@asterism-app/ui/ui/status";
import { ArrowDown, MessageSquare, RotateCw } from "lucide-react";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { Button } from "@asterism-app/ui/ui/button";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { VirtualConversationTimeline } from "./ConversationTimeline";
import { ConversationSharing } from "./share/ConversationSharing";
import { ConversationNavigation, type ConversationNavigationHandle } from "./ConversationNavigation";
import { ConversationSeam } from "./ConversationSeam";

import { ComposerTray, MessageComposer } from "./Composer";
import type { ComposerEditorHandle } from "./composer-editor";
import { conversationMessages } from "../../messages/conversation";
import { CardHeader, useI18n, useRendererCalls, useRendererObject, useRendererModels } from "@asterism-app/sdk/renderer";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { toast } from "sonner";
import { AttachAgentDirectories } from "../data";
import { usePendingResourceJump } from "../../shared/resource-jump";
import { windowEvictionMarginPx, windowPrefetchMarginPx } from "../../shared/record-window";

import { followThreshold, useOutputFollow } from "./output-follow";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useConversationHistory } from "./use-conversation-history";
import { ConversationHistoryWindow } from "./history-window";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { TimelineViewState } from "./view-state";
import type { TimelineItem } from "./timeline";

import { useConversationInteraction } from "./interaction";
import { AgentComposerPanels, AgentToolbar, AgentUIRegion, useComposerHidden } from "../ui/AgentUI";
import { AgentDraftsPanel } from "./drafts/Drafts";
import { AgentStepsHud } from "../steps/StepsHud";
import type { AgentExecutionState } from "../state";
import type { AgentActivity, CompressionActivity, InlineFeedback } from "../feedback";
import { useConversationProcesses } from "./use-conversation-processes";
import { useTimelinePresence } from "./timeline-presence";
import { conversationTransition, immediateTransition } from "./motion";
import { ExecutionEdge, ExecutionStatus } from "./ExecutionStatus";

/** Live execution status in the Agent card title bar. */
/** Only active work is announced; an idle conversation is the ordinary state. */
export function ConversationHeader({ data }: { data: { executionState: AgentExecutionState } }) {
  const i18n = useI18n();
  return <CardHeader status={data.executionState === "running" ? { tone: "progress", label: i18n.formatMessage(conversationMessages.working) } : undefined} />;
}

/** Item view state is retained with the agent object: virtualized item recycling, card remounts, and focus switches preserve expansion state. */
const viewStateKey = "asterism.builtin/agent.timeline-view";

function recordIdOf(item: TimelineItem): string | null {
  switch (item.kind) {
    case "message":
    case "text":
    case "thinking":
    case "toolcall":
    case "compression":
      return "createdAt" in item || item.kind === "compression" ? item.id : null;
    case "turn-metrics":
      return item.inputId;
    default:
      return null;
  }
}

function nearestRecordId(items: readonly TimelineItem[], startIndex: number, prefer: "backward" | "forward"): string | null {
  if (!items.length) return null;
  const clamped = Math.max(0, Math.min(items.length - 1, startIndex));
  const direct = recordIdOf(items[clamped]!);
  if (direct) return direct;
  if (prefer === "backward") {
    for (let i = clamped - 1; i >= 0; i--) {
      const id = recordIdOf(items[i]!);
      if (id) return id;
    }
    for (let i = clamped + 1; i < items.length; i++) {
      const id = recordIdOf(items[i]!);
      if (id) return id;
    }
    return null;
  }
  for (let i = clamped + 1; i < items.length; i++) {
    const id = recordIdOf(items[i]!);
    if (id) return id;
  }
  for (let i = clamped - 1; i >= 0; i--) {
    const id = recordIdOf(items[i]!);
    if (id) return id;
  }
  return null;
}

/** Agent card content: the final view of the current path and the input area; branches are not exposed here, and rewinding takes place in session history. */
export function Conversation({ feedback, compressions, activity = null, executionStartedAt }: {
  feedback: readonly InlineFeedback[]; compressions: readonly CompressionActivity[];
  activity?: AgentActivity | null; executionStartedAt: number | null;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const object = useRendererObject();
  const { view: state, session } = object;
  const interaction = useConversationInteraction();
  const { executionState } = interaction;
  const models = useRendererModels();
  const { ready } = state;
  const agentId = object.ref.id;
  const snapshot = session.snapshot();
  const { viewState, historyWindow } = object.retained.get(viewStateKey, () => ({
    viewState: new TimelineViewState(), historyWindow: new ConversationHistoryWindow(agentId),
  }));
  const running = executionState === "running";
  const { read, items, steps, loadEarlier, loadLater, locate, jumpToLatest, evict } = useConversationHistory(
    snapshot, historyWindow, models.blocks, running, feedback, compressions,
  );
  const later = read.data?.later ?? false;
  const tipRunning = running && !later;
  const { timeline: target, processOwners, toggle } = useConversationProcesses(items, viewState, tipRunning);
  const reducedMotion = useReducedMotion() === true;
  const presence = useTimelinePresence(target, processOwners, reducedMotion, read.data !== null, read.data);
  const { skipEntrances, suppressNext } = presence;
  const timeline = presence.items;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const header = useRef<HTMLDivElement>(null);
  const [startMargin, setStartMargin] = useState(0);
  const hasSnapshot = snapshot !== null;
  useLayoutEffect(() => {
    const element = header.current;
    if (!element) return;
    const measure = () => setStartMargin(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasSnapshot]);
  const {
    area, scroll, list, awayFromBottom, isFollowing, isGesturing, latest, jumpTo, prepareTeleport,
    preserveItem, onProcessMount, onScroll, onResize, onScrollEnd,
  } = useOutputFollow(timeline, processOwners, skipEntrances, startMargin, later);
  const navigation = useRef<ConversationNavigationHandle>(null);
  const composer = useRef<ComposerEditorHandle>(null);
  const composerHidden = useComposerHidden();
  const pendingLocate = useRef<{ id: string; afterData: unknown } | null>(null);
  const pendingLatest = useRef<{ afterData: unknown } | null>(null);
  const [loadingDirection, setLoadingDirection] = useState<"earlier" | "later" | null>(null);
  const activeLoadingDirection = read.status === "loading" ? loadingDirection : null;

  const evictFromViewport = useCallback((atBottom: boolean) => {
    const element = scroll.current;
    const virtualizer = list.current;
    if (!element || !virtualizer) return null;
    const currentTimeline = timelineRef.current;
    const topIndex = virtualizer.findItemIndex(element.scrollTop);
    const bottomIndex = virtualizer.findItemIndex(element.scrollTop + element.clientHeight);
    const anchorId = nearestRecordId(currentTimeline, topIndex, "backward");
    const endAnchorId = nearestRecordId(currentTimeline, bottomIndex, "forward");
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    return evict({
      anchorId,
      endAnchorId,
      atBottom,
      allowHead: element.scrollTop > windowEvictionMarginPx,
      allowTail: distanceBottom > windowEvictionMarginPx,
    });
  }, [scroll, list, evict]);

  const checkEdgePrefetch = useCallback(() => {
    if (read.status !== "ready" || !read.data) return;
    if (pendingLocate.current || pendingLatest.current) return;
    const element = scroll.current;
    if (!element) return;
    if (read.data.earlier && element.scrollTop <= windowPrefetchMarginPx) {
      if (loadEarlier()) {
        setLoadingDirection("earlier");
        suppressNext(read.data);
      }
      return;
    }
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (read.data.later && distanceBottom <= windowPrefetchMarginPx) {
      if (loadLater()) {
        setLoadingDirection("later");
        suppressNext(read.data);
      }
    }
  }, [read.status, read.data, scroll, suppressNext, loadEarlier, loadLater]);

  // Clear edge loading indicator once a read settles, fill unscrollable folded viewports, and evict distant chunks.
  useEffect(() => {
    if (read.status !== "loading") setLoadingDirection(null);
    if (read.status !== "ready" || !read.data) return;
    if (pendingLatest.current && read.data !== pendingLatest.current.afterData && !read.data.later) {
      pendingLatest.current = null;
      latest();
      return;
    }
    if (pendingLocate.current && read.data !== pendingLocate.current.afterData) {
      const targetId = pendingLocate.current.id;
      pendingLocate.current = null;
      if (!navigation.current?.jumpToTurn(targetId)) {
        toast.info(i18n.text(conversationMessages.jumpNotFound));
      }
      return;
    }
    if (pendingLatest.current || pendingLocate.current) return;
    const element = scroll.current;
    // When heavily folded turns leave no vertical overflow, expand earlier history up to the high watermark
    // so the user is never locked out of earlier turns with an unscrollable viewport.
    if (element && element.clientHeight > 0 && element.scrollHeight <= element.clientHeight + followThreshold
      && read.data.earlier && read.data.residentCount < historyWindow.highWatermark) {
      if (loadEarlier()) {
        setLoadingDirection("earlier");
        suppressNext(read.data);
      }
      return;
    }
    // When following at the tip, batch-evict distant head chunks once resident count exceeds the high watermark.
    if (isFollowing()) {
      const evicted = evictFromViewport(true);
      if (evicted) {
        suppressNext(read.data);
        return;
      }
    }
    if (!isFollowing() && !isGesturing()) checkEdgePrefetch();
  }, [
    read.status, read.data, historyWindow, latest, isFollowing, isGesturing,
    loadEarlier, evictFromViewport, suppressNext, checkEdgePrefetch, scroll, i18n,
  ]);

  usePendingResourceJump(object.ref, read.status === "ready" && read.data !== null, id => {
    if (navigation.current?.jumpToTurn(id)) return;
    const outcome = locate(id);
    if (outcome === "teleported") {
      prepareTeleport();
      suppressNext(read.data);
      pendingLocate.current = { id, afterData: read.data };
    } else if (outcome === "before-boundary") {
      toast.info(i18n.text(conversationMessages.jumpCompacted));
    } else if (outcome === "inside") {
      if (!navigation.current?.jumpToTurn(id)) toast.info(i18n.text(conversationMessages.jumpNotFound));
    } else {
      toast.info(i18n.text(conversationMessages.jumpNotFound));
    }
  });

  const handleScrollEnd = useCallback(() => {
    onScrollEnd();
    if (read.status !== "ready" || !read.data) return;
    if (pendingLocate.current || pendingLatest.current) return;
    const evicted = evictFromViewport(isFollowing());
    if (evicted) {
      suppressNext(read.data);
      return;
    }
    checkEdgePrefetch();
  }, [onScrollEnd, read.status, read.data, evictFromViewport, isFollowing, suppressNext, checkEdgePrefetch]);

  const returnToLatest = useCallback(() => {
    if (later && jumpToLatest()) {
      suppressNext(read.data);
      pendingLatest.current = { afterData: read.data };
    } else {
      latest();
    }
  }, [suppressNext, later, jumpToLatest, latest, read.data]);

  // The share of the execution status row inside the viewport; the composer edge light takes over as it scrolls out.
  // It starts visible so a run starting at the end shows no edge light before the row is first measured.
  const statusVisible = useMotionValue(1);

  if (!snapshot) return null;
  const send = async () => {
    if (composerHidden) return;
    if (!await interaction.send()) return;
    returnToLatest(); composer.current?.focus();
  };
  const resume = async () => {
    if (composerHidden) return;
    await interaction.resume(); returnToLatest();
  };

  const edge = <ExecutionEdge running={running} visible={statusVisible} />;

  const attachDirectories = async (paths: readonly string[]) => {
    try {
      const result = await calls.invoke(AttachAgentDirectories, { paths: [...paths] }, { object: object.ref });
      if (result.linked > 0) {
        toast.success(i18n.formatMessage(conversationMessages.directoriesLinked, { count: result.linked }));
      } else if (result.alreadyLinked > 0) {
        toast.info(i18n.formatMessage(conversationMessages.directoriesAlreadyLinked, { count: result.alreadyLinked }));
      }
    } catch (failure) {
      toast.error(i18n.text(failureDisplay(failure, conversationMessages.directoriesAttachFailed)));
    }
  };
  return <ConversationSharing items={items} historyWindow={historyWindow} earlier={read.data?.earlier ?? false}>
    <AgentUIRegion position="top" />
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <ConversationNavigation ref={navigation} timeline={timeline} scroll={scroll} list={list} startMargin={startMargin} onSelect={jumpTo} />
      {/* Virtua owns anchoring. Overlay scrollbars keep width stable without a native scrollbar gutter. */}
      <ScrollArea ref={area} viewportRef={scroll} className="min-h-0 min-w-0 flex-1"
        viewportClassName="scroll-pt-4 select-text overscroll-contain [overflow-anchor:none]"
        viewportProps={{ onScroll: event => { onScroll(event); navigation.current?.update(); if (!isFollowing() || isGesturing()) checkEdgePrefetch(); } }}>
        <div ref={header}>
          {read.data?.earlier && activeLoadingDirection === "earlier" && (
            <div className="flex h-8 items-center justify-center gap-1.5 px-4 pt-2 text-xs text-muted-foreground" role="status">
              <StatusIcon tone="progress" className="size-3.5 text-current" />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {read.status === "loading" && !read.data && <p className="type-caption p-4" role="status">{i18n.text(commonMessages.loading)}</p>}
          {read.status === "error" && <div className="px-4 pt-2"><ConversationSeam onClick={read.retry}>
            <StatusIcon tone="warning" className="size-3.5" />
            <span className="truncate">{i18n.text(conversationMessages.historyReadFailed)}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-foreground"><RotateCw aria-hidden="true" className="size-3" />{i18n.text(commonMessages.retry)}</span>
          </ConversationSeam></div>}
        </div>
        <VirtualConversationTimeline ref={list} items={timeline} viewState={viewState} scrollRef={scroll} startMargin={startMargin}
          target={target} presence={presence} reducedMotion={reducedMotion}
          onResize={() => { onResize(); navigation.current?.update(); }} onScrollEnd={handleScrollEnd} onProcessMount={onProcessMount}
          onToggleProcess={id => { preserveItem(id); toggle(id); }} />
        <div className="px-4 pb-4">
          {later && activeLoadingDirection === "later" && (
            <div className="flex h-8 items-center justify-center gap-1.5 text-xs text-muted-foreground" role="status">
              <StatusIcon tone="progress" className="size-3.5 text-current" />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {!later && running && <ExecutionStatus activity={activity} compressing={compressions.some(item => item.status === "running")}
            startedAt={executionStartedAt} viewport={scroll} visible={statusVisible} />}
        </div>
      </ScrollArea>
      {read.status === "ready" && !timeline.length && !running && <EmptyState className="pointer-events-none absolute inset-0 p-6"
        icon={<MessageSquare />} label={i18n.formatMessage(conversationMessages.emptyHint)} />}
      {/* Output fades as it passes under the floating input tray. */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-linear-to-t from-card to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
        <AnimatePresence>
          {awayFromBottom && <motion.div className="surface-floating pointer-events-auto"
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
            transition={reducedMotion ? immediateTransition : conversationTransition}>
            <Button variant="ghost" size="sm" onClick={returnToLatest}><ArrowDown />{i18n.formatMessage(conversationMessages.latestOutput)}</Button>
          </motion.div>}
        </AnimatePresence>
      </div>
    </div>
    <AgentUIRegion position="bottom" />
    {composerHidden
      // An overlay that hides the composer keeps the edge light where the tray would stand.
      ? <div className="relative mx-2 mb-2 h-px shrink-0">{edge}</div>
      : <footer className="shrink-0 px-2 pt-1 pb-2">
        <AgentStepsHud steps={steps?.steps ?? null} running={running} />
        <ComposerTray>
          {edge}
          <AgentComposerPanels />
          <AgentDraftsPanel onTake={() => composer.current?.focus()} />
          <MessageComposer draft={interaction.draft} inputRef={composer}
            ready={ready} executionState={executionState} writable={interaction.writable} onSend={send}
            onSave={() => interaction.save()} onCancel={interaction.cancel} onContinue={resume}
            onAttachDirectories={attachDirectories} />
          <AgentToolbar className="px-0.5 pt-1" />
        </ComposerTray>
      </footer>}
  </ConversationSharing>;
}
