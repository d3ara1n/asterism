import { StatusIcon, EmptyState, ScrollArea, failureDisplay, commonMessages, cn, useDelayedBusy } from "@asterism-app/sdk/ui";
import { MessageSquare, RotateCw } from "lucide-react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { AgentTimeline, StreamingRowsProvider } from "./ConversationTimeline";
import { rowIndexAt } from "./navigation";
import { MessageEditing } from "./MessageEditing";
import { ConversationSharing } from "./share/ConversationSharing";
import { ConversationNavigation, type ConversationNavigationHandle } from "./ConversationNavigation";
import { ConversationSeam } from "./ConversationSeam";

import { ComposerTray, MessageComposer } from "./Composer";
import type { ComposerEditorHandle } from "./composer-editor";
import { conversationMessages } from "../../messages/conversation";
import { CardHeader, useCardPresentationActive, useI18n, useRendererCalls, useRendererConfig, useRendererObject, useRendererResource, useSessionRead } from "@asterism-app/sdk/renderer";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { BuiltinSettings } from "../../settings/contract";
import { toast } from "sonner";
import { AttachAgentDirectories } from "../data";
import { requestResourceJump, usePendingResourceJump } from "../../shared/resource-jump";
import { windowEvictionMarginPx, windowPrefetchMarginPx } from "../../shared/record-window";

import { atBottom, reading, useOutputFollow, type Reading } from "./output-follow";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useConversationHistory } from "./use-conversation-history";
import { useHistoryObservation } from "./history-observation";
import { readAgentSteps } from "./read-history";
import { ConversationHistoryWindow } from "./history-window";
import { TimelineViewState } from "./view-state";
import type { TimelineItem } from "./timeline";

import { useConversationInteraction } from "./interaction";
import { AgentComposerPanels, AgentToolbar, AgentUIRegion, useComposerHidden } from "../ui/AgentUI";
import { AgentDraftsPanel } from "./drafts/Drafts";
import { AgentStepsHud } from "../steps/StepsHud";
import type { AgentExecutionState } from "../state";
import { runningMaintenance, type AgentActivity, type ConversationFeedback } from "../feedback";
import { useConversationProcesses } from "./use-conversation-processes";
import { useTimelineEntrances } from "./timeline-presence";
import { conversationTransition, immediateTransition } from "./motion";
import { ExecutionStatus } from "./ExecutionStatus";
import { LatestOutput, LiveExecutionLight } from "./ExecutionLight";
import { executionRow } from "./execution-phase";
import blocks from "./blocks.module.css";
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

/** Only the Markdown Suspense fallback replaces an entire message body.
 * Embedded previews and images can finish independently of the first layout. */
function whenMarkdownReady(rows: HTMLElement, layout: () => void) {
  const pending = () => rows.querySelector('[data-render-pending="markdown"]');
  if (!pending()) return layout();
  const observer = new MutationObserver(() => {
    if (pending()) return;
    observer.disconnect();
    layout();
  });
  observer.observe(rows, { childList: true, subtree: true });
  return () => observer.disconnect();
}

function ConversationBody({ preparing, reducedMotion, children }: {
  preparing: boolean; reducedMotion: boolean; children: ReactNode;
}) {
  const i18n = useI18n();
  const presenting = useCardPresentationActive();
  const showLoading = useDelayedBusy(presenting && preparing, { busyDelay: 500, busyMinDuration: 0 });
  return <div className={styles.body}>
    {preparing && showLoading && <EmptyState className={styles.emptyState}
      icon={<StatusIcon tone="progress" />} label={i18n.text(commonMessages.loading)} />}
    <motion.div className={styles.body} inert={preparing} aria-busy={preparing} initial={false}
      animate={{ opacity: preparing ? 0 : 1 }} transition={preparing || reducedMotion ? immediateTransition : conversationTransition}>
      {children}
    </motion.div>
  </div>;
}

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

interface TimelineExecution {
  running: boolean;
  feedback: readonly ConversationFeedback[];
  activity: AgentActivity | null;
  executionStartedAt: number | null;
}

function timelineState(source: string, group: string | null) {
  return { viewState: new TimelineViewState(), historyWindow: new ConversationHistoryWindow(source, group) };
}

/** Agent card content on the active session path. */
export function Conversation({ activity = null, ...props }: Omit<TimelineExecution, "running" | "activity"> & {
  manualThrough: string | null; activity?: AgentActivity | null;
}) {
  const object = useRendererResource();
  const { executionState } = useConversationInteraction();
  const state = object.retained.get(viewStateKey, () => timelineState(object.ref.id, null));
  return <Timeline {...state} {...props} activity={activity} running={executionState === "running"} />;
}

/** The selected run owns its reading position and disclosure state for the lifetime of its keyed view. */
export function RunTimeline({ runId, ...props }: TimelineExecution & { runId: string }) {
  const object = useRendererResource();
  const [state] = useState(() => timelineState(object.ref.id, runId));
  return <Timeline {...state} {...props} manualThrough={null} />;
}

type TimelineProps = TimelineExecution & ReturnType<typeof timelineState>;

/** Streaming content reaches subscribed rows without rebuilding the scroll surface or input tray. */
function Timeline({ manualThrough, ...props }: TimelineProps & { manualThrough: string | null }) {
  const object = useRendererObject();
  const snapshot = object.session.snapshot();
  const { history, updates } = useConversationHistory(snapshot, props.historyWindow, props.running, props.feedback, manualThrough);
  return <StreamingRowsProvider value={updates}>
    <TimelineSurface {...props} history={history} resource={object.ref} hasSnapshot={snapshot !== null} />
  </StreamingRowsProvider>;
}

const TimelineSurface = memo(function TimelineSurface({ viewState, historyWindow, running, feedback, activity, executionStartedAt, history, resource, hasSnapshot }:
  TimelineProps & { history: ReturnType<typeof useConversationHistory>["history"]; resource: ResourceRef; hasSnapshot: boolean }) {
  const i18n = useI18n();
  const presenting = useCardPresentationActive();
  const agent = historyWindow.group === null;
  const { read, items, activeTail, hasFooter, loadEarlier, loadLater, locate, jumpToLatest, evict } = history;
  const later = read.data?.later ?? false;
  const { timeline, processOwners, toggle } = useConversationProcesses(items, viewState, activeTail);
  const reducedMotion = useReducedMotion() === true;
  const entering = useTimelineEntrances(timeline, processOwners, read.data);
  const [presented, setPresented] = useState(false);
  const rows = useRef<HTMLDivElement>(null);
  const {
    scroll, showLatest, isFollowing, latest, pause, jumpTo, onScroll, onLayout, isJumping,
  } = useOutputFollow(later);
  const toggleProcess = useCallback((id: string) => {
    pause();
    toggle(id);
  }, [pause, toggle]);
  const navigation = useRef<ConversationNavigationHandle>(null);
  const pendingJump = useRef<{ after: typeof read.data; input: string | null } | null>(null);
  // Measure in the parent, after AgentTimeline restores the reader's anchor for the new rows.
  useLayoutEffect(() => {
    if (presenting && presented && !pendingJump.current) navigation.current?.update();
  }, [presenting, presented, timeline, read.data]);
  useLayoutEffect(() => {
    if (!presenting || !presented) return;
    const viewport = scroll.current;
    const content = rows.current?.parentElement;
    if (!viewport || !content) return;
    const observer = new ResizeObserver(() => {
      const measured = onLayout();
      navigation.current?.update(measured);
    });
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, [presenting, hasSnapshot, presented, scroll, rows, onLayout]);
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

  const checkEdgePrefetch = useCallback((measured?: Reading) => {
    if (read.status !== "ready" || !read.data || pendingJump.current) return;
    const element = scroll.current;
    if (!element) return;
    const { top, end } = measured ?? reading(element);
    if (read.data.earlier && top <= windowPrefetchMarginPx) {
      if (loadEarlier()) setLoadingDirection("earlier");
      return;
    }
    if (read.data.later && end - top <= windowPrefetchMarginPx) {
      if (loadLater()) setLoadingDirection("later");
    }
  }, [read.status, read.data, scroll, loadEarlier, loadLater]);

  // References can arrive before the first layout; an outline jump can target a page
  // already requested but not yet rendered. In either case wait for its rows.
  const jumpToInput = (id: string) => {
    if (presented && navigation.current?.jumpToInput(id)) return;
    const outcome = locate(id);
    if (outcome === "teleported" || (outcome === "inside" && (!presented || read.status === "loading"))) {
      pause();
      pendingJump.current = { input: id, after: outcome === "teleported" ? read.data : null };
    } else if (outcome === "before-boundary") {
      toast.info(i18n.text(conversationMessages.jumpCompacted));
    } else {
      toast.info(i18n.text(conversationMessages.jumpNotFound));
    }
  };
  usePendingResourceJump(resource, presenting && agent && read.status === "ready", jumpToInput);

  useEffect(() => {
    if (read.status !== "loading") setLoadingDirection(null);
    if (!presenting || read.status !== "ready" || !rows.current) return;
    const { data } = read;
    const layout = () => {
      const jump = pendingJump.current;
      const element = scroll.current;
      if (jump) {
        if (data === jump.after) return;
        pendingJump.current = null;
        if (jump.input === null) latest();
        else if (!navigation.current?.jumpToInput(jump.input, false)) toast.info(i18n.text(conversationMessages.jumpNotFound));
        if (presented) navigation.current?.update();
      } else if (element && element.clientHeight > 0 && element.scrollHeight <= element.clientHeight + historyFillMarginPx
        && data.earlier && data.residentCount < historyWindow.highWatermark && loadEarlier()) {
        // Folded turns may leave the viewport too short to scroll to earlier history.
        if (presented) setLoadingDirection("earlier");
        return;
      } else if (presented) {
        if (!isFollowing()) checkEdgePrefetch();
        else if (element && atBottom(element)) evictFromViewport();
      }
      if (!presented) {
        onLayout();
        setPresented(true);
      }
    };
    if (!presented) return whenMarkdownReady(rows.current, layout);
    layout();
  }, [presenting, read.status, read.data, presented, historyWindow, latest, isFollowing, loadEarlier, evictFromViewport, checkEdgePrefetch, scroll, onLayout, i18n]);

  const handleScrollEnd = useCallback(() => {
    if (isJumping() || read.status !== "ready" || pendingJump.current) return;
    if (!evictFromViewport()) checkEdgePrefetch();
  }, [isJumping, read.status, evictFromViewport, checkEdgePrefetch]);

  const returnToLatest = useCallback((animate = false) => {
    // A chapter jump moves the window before its read replaces the displayed rows.
    const pending = pendingJump.current;
    if ((later || pending) && jumpToLatest()) {
      pendingJump.current = { input: null, after: read.data };
    } else if (pending) {
      pending.input = null;
    } else {
      latest(animate && !reducedMotion);
    }
  }, [later, jumpToLatest, latest, read.data, reducedMotion]);

  const { executionIndicator } = useRendererConfig(BuiltinSettings);
  // Start visible so a run at the end shows no light before the row is first measured.
  const statusVisible = useMotionValue(1);
  // Historical windows have no status row to measure.
  const statusAbsent = useMotionValue(0);

  if (!hasSnapshot) return null;
  const operation = runningMaintenance(feedback);
  const execution = executionRow({ running, activeTail, hasFooter, activity, operation });
  const light = agent && <LiveExecutionLight kind={executionIndicator} running={execution === "status" || (running && later)}
    visible={later ? statusAbsent : statusVisible} />;
  const body = (
    <ConversationBody preparing={!presented && read.status !== "error"} reducedMotion={reducedMotion}>
      <ConversationNavigation ref={navigation} timeline={timeline} outline={read.data?.outline} scroll={scroll} rows={rows}
        onSelect={agent ? id => requestResourceJump(resource, id) : jumpToInput} onScrollTo={jumpTo} />
      <ScrollArea viewportRef={scroll} className={styles.scrollArea}
        viewportClassName={styles.scrollViewport} contentClassName={styles.scrollContent}
        viewportProps={{ onScrollEnd: presenting && presented ? handleScrollEnd : undefined, onScroll: () => {
          if (!presenting || !presented) return;
          const measured = onScroll();
          navigation.current?.update(measured);
          if (!isFollowing()) checkEdgePrefetch(measured);
        } }}>
        <div>
          {read.data?.earlier && activeLoadingDirection === "earlier" && (
            <div className={cn(styles.edgeLoading, styles.edgeLoadingTop)} role="status">
              <StatusIcon tone="progress" className={styles.loadingIcon} />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {presented && read.status === "loading" && !read.data && <p className={cn("type-caption", styles.initialLoading)} role="status">{i18n.text(commonMessages.loading)}</p>}
          {read.status === "error" && <div className={styles.errorSeamRow}><ConversationSeam onClick={read.retry}>
            <StatusIcon tone="warning" className={sharedStyles.iconSm} />
            <span className={sharedStyles.truncate}>{i18n.text(conversationMessages.historyReadFailed)}</span>
            <span className={styles.retryAction}><RotateCw aria-hidden="true" size={12} />{i18n.text(commonMessages.retry)}</span>
          </ConversationSeam></div>}
        </div>
        <AgentTimeline rows={rows} scroll={scroll} viewState={viewState} items={timeline} entering={entering} owners={processOwners}
          reducedMotion={reducedMotion} isFollowing={isFollowing} onLayout={onLayout} onToggleProcess={toggleProcess} />
        <div className={styles.timelineTail}>
          {later && activeLoadingDirection === "later" && (
            <div className={styles.edgeLoading} role="status">
              <StatusIcon tone="progress" className={styles.loadingIcon} />
              <span>{i18n.text(commonMessages.loading)}</span>
            </div>
          )}
          {execution && <div className={styles.timelineItem}>
            {execution === "status" ? <ExecutionStatus activity={activity} maintenance={operation}
              workingLabel={i18n.formatMessage(agent ? conversationMessages.workingHint : conversationMessages.working)}
              startedAt={executionStartedAt} viewport={scroll} visible={statusVisible} />
              : <div aria-hidden className={blocks.executionStatus} />}
          </div>}
        </div>
      </ScrollArea>
      {agent && read.status === "ready" && !timeline.length && !running && <EmptyState className={styles.emptyState}
        icon={<MessageSquare />} label={i18n.formatMessage(conversationMessages.emptyHint)} />}
      {/* Output fades as it passes under the floating input tray. */}
      {agent && <div aria-hidden className={styles.bottomFade} />}
      <div className={styles.jumpToLatestAnchor}>
        <AnimatePresence>
          {showLatest && <motion.div className={styles.jumpToLatestPill}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
            transition={reducedMotion ? immediateTransition : conversationTransition}>
            <LatestOutput onClick={() => returnToLatest(true)}>{executionIndicator !== "composer" && light}</LatestOutput>
          </motion.div>}
        </AnimatePresence>
      </div>
    </ConversationBody>
  );
  if (!agent) return body;
  return <AgentConversationFrame historyWindow={historyWindow} items={items} earlier={read.data?.earlier ?? false}
    edge={executionIndicator === "composer" ? light : null} returnToLatest={returnToLatest}>{body}</AgentConversationFrame>;
});

function AgentConversationFrame({ children, historyWindow, items, earlier, edge, returnToLatest }: {
  children: ReactNode; historyWindow: ConversationHistoryWindow; items: readonly TimelineItem[];
  earlier: boolean; edge: ReactNode; returnToLatest(): void;
}) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const object = useRendererResource();
  const { ready } = object.view;
  const interaction = useConversationInteraction();
  const { executionState } = interaction;
  const composer = useRef<ComposerEditorHandle>(null);
  const composerHidden = useComposerHidden();
  const send = async () => {
    if (composerHidden) return;
    if (!await interaction.send()) return;
    returnToLatest(); composer.current?.focus();
  };
  const resume = async () => {
    if (composerHidden) return;
    await interaction.resume(); returnToLatest();
  };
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
  return <ConversationSharing items={items} historyWindow={historyWindow} earlier={earlier}>
    <AgentUIRegion position="top" />
    <MessageEditing composerHidden={composerHidden} onEdited={() => { returnToLatest(); composer.current?.focus(); }}>
      {children}
    </MessageEditing>
    <AgentUIRegion position="bottom" />
    <AgentComposerFooter historyWindow={historyWindow} running={executionState === "running"} hidden={composerHidden} edge={edge}>
      <ComposerTray>
        {edge}
        <AgentComposerPanels />
        <AgentDraftsPanel onTake={() => composer.current?.focus()} />
        <MessageComposer draft={interaction.draft} prediction={interaction.prediction} inputRef={composer}
          ready={ready} executionState={executionState} writable={interaction.writable} onSend={send}
          onSave={async () => { if (await interaction.save()) composer.current?.focus(); }} onCancel={interaction.cancel} onContinue={resume}
          onAttachDirectories={attachDirectories} />
        <AgentToolbar className={styles.toolbar} />
      </ComposerTray>
    </AgentComposerFooter>
  </ConversationSharing>;
}

/** Keep observing steps behind overlays without subscribing the input tray to session history. */
function AgentComposerFooter({ historyWindow, running, hidden, edge, children }: {
  historyWindow: ConversationHistoryWindow; running: boolean; hidden: boolean; edge: ReactNode; children: ReactNode;
}) {
  const snapshot = useHistoryObservation(useRendererObject().session.snapshot(), historyWindow.source, "steps");
  const steps = useSessionRead(snapshot,
    useCallback((snapshot, signal) => readAgentSteps(snapshot, historyWindow.source, historyWindow.stepsPrefix, signal), [historyWindow]),
    { keepPrevious: true });
  if (hidden) return edge && <div className={styles.hiddenComposerEdge}>{edge}</div>;
  return <footer className={styles.composerFooter}>
    <AgentStepsHud steps={steps.data?.steps ?? null} running={running} />
    {children}
  </footer>;
}
