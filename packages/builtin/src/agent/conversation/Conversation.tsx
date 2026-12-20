import { StatusIcon, EmptyState, Button, ScrollArea, failureDisplay, commonMessages, cn } from "@asterism-app/sdk/ui";
import { ArrowDown, MessageSquare, RotateCw } from "lucide-react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { AgentTimeline } from "./ConversationTimeline";
import { rowIndexAt } from "./navigation";
import { MessageEditing } from "./MessageEditing";
import { ConversationSharing } from "./share/ConversationSharing";
import { ConversationNavigation, type ConversationNavigationHandle } from "./ConversationNavigation";
import { ConversationSeam } from "./ConversationSeam";

import { ComposerTray, MessageComposer } from "./Composer";
import type { ComposerEditorHandle } from "./composer-editor";
import { conversationMessages } from "../../messages/conversation";
import { CardHeader, useI18n, useRendererCalls, useRendererObject, useRendererModels } from "@asterism-app/sdk/renderer";
import { toast } from "sonner";
import { AttachAgentDirectories } from "../data";
import { usePendingResourceJump } from "../../shared/resource-jump";
import { windowEvictionMarginPx, windowPrefetchMarginPx } from "../../shared/record-window";

import { atBottom, useOutputFollow } from "./output-follow";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useConversationHistory } from "./use-conversation-history";
import { ConversationHistoryWindow } from "./history-window";
import { TimelineViewState } from "./view-state";
import type { TimelineItem } from "./timeline";

import { useConversationInteraction } from "./interaction";
import { AgentComposerPanels, AgentToolbar, AgentUIRegion, useComposerHidden } from "../ui/AgentUI";
import { AgentDraftsPanel } from "./drafts/Drafts";
import { AgentStepsHud } from "../steps/StepsHud";
import type { AgentExecutionState } from "../state";
import type { AgentActivity, MaintenanceActivity, InlineFeedback } from "../feedback";
import { useConversationProcesses } from "./use-conversation-processes";
import { useTimelinePresence } from "./timeline-presence";
import { conversationTransition, immediateTransition } from "./motion";
import { ExecutionEdge, ExecutionStatus } from "./ExecutionStatus";
import styles from "./timeline.module.css";

import sharedStyles from "../../shared/shared.module.css";
/** Live execution status in the Agent card title bar. */
/** Only active work is announced; an idle conversation is the ordinary state. */
export function ConversationHeader({ data }: { data: { executionState: AgentExecutionState } }) {
  const i18n = useI18n();
  return <CardHeader status={data.executionState === "running" ? { tone: "progress", label: i18n.formatMessage(conversationMessages.working) } : undefined} />;
}

/** Expansion choices survive history eviction, card remounts, and focus switches. */
const viewStateKey = "asterism.builtin/agent.timeline-view";
const historyFillMarginPx = 80;

function recordIdOf(item: TimelineItem): string | null {
  switch (item.kind) {
    case "message":
    case "text":
    case "thinking":
    case "toolcall":
      return "createdAt" in item ? item.id : null;
    case "maintenance":
      return item.status === "completed" ? item.id : null;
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

/** Agent card content on the active session path. */
export function Conversation({ feedback, maintenance, activity = null, executionStartedAt }: {
  feedback: readonly InlineFeedback[]; maintenance: readonly MaintenanceActivity[];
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
    snapshot, historyWindow, models.blocks, running, feedback, maintenance,
  );
  const later = read.data?.later ?? false;
  const tipRunning = running && !later;
  const { timeline: target, processOwners, toggle } = useConversationProcesses(items, viewState, tipRunning);
  const reducedMotion = useReducedMotion() === true;
  const presence = useTimelinePresence(target, processOwners, reducedMotion, read.data);
  const timeline = presence.items;
  const hasSnapshot = snapshot !== null;
  const rows = useRef<HTMLDivElement>(null);
  const {
    scroll, showLatest, isFollowing, latest, pause, jumpTo, position, onScroll, onResize, onScrollEnd,
  } = useOutputFollow(later);
  const toggleProcess = useCallback((id: string) => {
    pause();
    toggle(id);
  }, [pause, toggle]);
  const navigation = useRef<ConversationNavigationHandle>(null);
  useLayoutEffect(() => {
    const viewport = scroll.current;
    const content = rows.current?.parentElement;
    if (!viewport || !content) return;
    const observer = new ResizeObserver(() => {
      onResize();
      navigation.current?.update();
    });
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, [hasSnapshot, scroll, rows, onResize]);
  const composer = useRef<ComposerEditorHandle>(null);
  const composerHidden = useComposerHidden();
  const pendingJump = useRef<{ after: typeof read.data; turn: string | null } | null>(null);
  const [loadingDirection, setLoadingDirection] = useState<"earlier" | "later" | null>(null);
  const activeLoadingDirection = read.status === "loading" ? loadingDirection : null;

  const evictFromViewport = useCallback(() => {
    const element = scroll.current;
    const slots = rows.current;
    if (!element || !slots || !read.data || read.data.residentCount <= historyWindow.highWatermark) return null;
    const topIndex = rowIndexAt(slots, element.scrollTop);
    const bottomIndex = rowIndexAt(slots, element.scrollTop + element.clientHeight);
    const anchorId = nearestRecordId(timeline, topIndex, "backward");
    const endAnchorId = nearestRecordId(timeline, bottomIndex, "forward");
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    return evict({
      anchorId,
      endAnchorId,
      atBottom: !read.data.later && atBottom(element),
      allowHead: element.scrollTop > windowEvictionMarginPx,
      allowTail: distanceBottom > windowEvictionMarginPx,
    });
  }, [scroll, rows, read.data, historyWindow, timeline, evict]);

  const checkEdgePrefetch = useCallback(() => {
    if (read.status !== "ready" || !read.data || pendingJump.current) return;
    const element = scroll.current;
    if (!element) return;
    if (read.data.earlier && element.scrollTop <= windowPrefetchMarginPx) {
      if (loadEarlier()) setLoadingDirection("earlier");
      return;
    }
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (read.data.later && distanceBottom <= windowPrefetchMarginPx) {
      if (loadLater()) setLoadingDirection("later");
    }
  }, [read.status, read.data, scroll, loadEarlier, loadLater]);

  // Clear edge loading indicator once a read settles, fill unscrollable folded viewports, and evict distant chunks.
  useEffect(() => {
    if (read.status !== "loading") setLoadingDirection(null);
    if (read.status !== "ready" || !read.data) return;
    const jump = pendingJump.current;
    if (jump) {
      if (read.data === jump.after) return;
      pendingJump.current = null;
      if (jump.turn === null) latest();
      else if (!navigation.current?.jumpToTurn(jump.turn, false)) toast.info(i18n.text(conversationMessages.jumpNotFound));
      return;
    }
    const element = scroll.current;
    // When heavily folded turns leave no vertical overflow, expand earlier history up to the high watermark
    // so the user is never locked out of earlier turns with an unscrollable viewport.
    if (element && element.clientHeight > 0 && element.scrollHeight <= element.clientHeight + historyFillMarginPx
      && read.data.earlier && read.data.residentCount < historyWindow.highWatermark) {
      if (loadEarlier()) setLoadingDirection("earlier");
      return;
    }
    if (!isFollowing()) checkEdgePrefetch();
    else if (element && atBottom(element)) evictFromViewport();
  }, [read.status, read.data, historyWindow, latest, isFollowing, loadEarlier, evictFromViewport, checkEdgePrefetch, scroll, i18n]);

  usePendingResourceJump(object.ref, read.status === "ready" && read.data !== null, id => {
    if (navigation.current?.jumpToTurn(id)) return;
    const outcome = locate(id);
    if (outcome === "teleported") {
      pause();
      pendingJump.current = { turn: id, after: read.data };
    } else if (outcome === "before-boundary") {
      toast.info(i18n.text(conversationMessages.jumpCompacted));
    } else {
      toast.info(i18n.text(conversationMessages.jumpNotFound));
    }
  });

  const handleScrollEnd = useCallback(() => {
    onScrollEnd();
    if (read.status !== "ready" || pendingJump.current) return;
    if (!evictFromViewport()) checkEdgePrefetch();
  }, [onScrollEnd, read.status, evictFromViewport, checkEdgePrefetch]);

  const returnToLatest = useCallback((animate = false) => {
    if (later && jumpToLatest()) {
      pendingJump.current = { turn: null, after: read.data };
    } else {
      latest(animate && !reducedMotion);
    }
  }, [later, jumpToLatest, latest, read.data, reducedMotion]);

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
    <div className={styles.body}>
      <ConversationNavigation ref={navigation} timeline={timeline} scroll={scroll} rows={rows} onSelect={jumpTo} />
      <ScrollArea viewportRef={scroll} className={styles.scrollArea}
        viewportClassName={styles.scrollViewport} contentClassName={styles.scrollContent}
        viewportProps={{ onScrollEnd: handleScrollEnd, onScroll: () => {
          onScroll();
          navigation.current?.update();
          if (!isFollowing()) checkEdgePrefetch();
        } }}>
        <div>
          {read.data?.earlier && activeLoadingDirection === "earlier" && (
            <div className={cn(styles.edgeLoading, styles.edgeLoadingTop)} role="status">
              <StatusIcon tone="progress" className={styles.loadingIcon} />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {read.status === "loading" && !read.data && <p className={cn("type-caption", styles.initialLoading)} role="status">{i18n.text(commonMessages.loading)}</p>}
          {read.status === "error" && <div className={styles.errorSeamRow}><ConversationSeam onClick={read.retry}>
            <StatusIcon tone="warning" className={sharedStyles.iconSm} />
            <span className={sharedStyles.truncate}>{i18n.text(conversationMessages.historyReadFailed)}</span>
            <span className={styles.retryAction}><RotateCw aria-hidden="true" size={12} />{i18n.text(commonMessages.retry)}</span>
          </ConversationSeam></div>}
        </div>
        <MessageEditing composerHidden={composerHidden} onEdited={() => { returnToLatest(); composer.current?.focus(); }}>
          <AgentTimeline rows={rows} scroll={scroll} viewState={viewState} presence={presence} owners={processOwners}
            reducedMotion={reducedMotion} isFollowing={isFollowing} restore={position} onToggleProcess={toggleProcess} />
        </MessageEditing>
        <div className={styles.timelineTail}>
          {later && activeLoadingDirection === "later" && (
            <div className={styles.edgeLoading} role="status">
              <StatusIcon tone="progress" className={styles.loadingIcon} />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {!later && running && <ExecutionStatus activity={activity} maintenance={maintenance.find(item => item.status === "running")?.operation}
            startedAt={executionStartedAt} viewport={scroll} visible={statusVisible} />}
        </div>
      </ScrollArea>
      {read.status === "ready" && !timeline.length && !running && <EmptyState className={styles.emptyState}
        icon={<MessageSquare />} label={i18n.formatMessage(conversationMessages.emptyHint)} />}
      {/* Output fades as it passes under the floating input tray. */}
      <div aria-hidden className={styles.bottomFade} />
      <div className={styles.jumpToLatestAnchor}>
        <AnimatePresence>
          {showLatest && <motion.div className={cn("surface-floating", styles.jumpToLatestPill)}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
            transition={reducedMotion ? immediateTransition : conversationTransition}>
            <Button variant="ghost" size="sm" onClick={() => returnToLatest(true)}><ArrowDown />{i18n.formatMessage(conversationMessages.latestOutput)}</Button>
          </motion.div>}
        </AnimatePresence>
      </div>
    </div>
    <AgentUIRegion position="bottom" />
    {composerHidden
      // An overlay that hides the composer keeps the edge light where the tray would stand.
      ? <div className={styles.hiddenComposerEdge}>{edge}</div>
      : <footer className={styles.composerFooter}>
        <AgentStepsHud steps={steps?.steps ?? null} running={running} />
        <ComposerTray>
          {edge}
          <AgentComposerPanels />
          <AgentDraftsPanel onTake={() => composer.current?.focus()} />
          <MessageComposer draft={interaction.draft} inputRef={composer}
            ready={ready} executionState={executionState} writable={interaction.writable} onSend={send}
            onSave={async () => { if (await interaction.save()) composer.current?.focus(); }} onCancel={interaction.cancel} onContinue={resume}
            onAttachDirectories={attachDirectories} />
          <AgentToolbar className={styles.toolbar} />
        </ComposerTray>
      </footer>}
  </ConversationSharing>;
}
