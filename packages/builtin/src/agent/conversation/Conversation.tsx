import { StatusIcon } from "@asterism-app/ui/ui/status";
import { ArrowDown, ChevronsUp, MessageSquare, RotateCw } from "lucide-react";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { Button } from "@asterism-app/ui/ui/button";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { VirtualConversationTimeline } from "./ConversationTimeline";
import { ConversationSharing } from "./share/ConversationSharing";
import { ConversationNavigation, type ConversationNavigationHandle } from "./ConversationNavigation";
import { ConversationSeam } from "./ConversationSeam";
import { IconSwap } from "./IconSwap";

import { ComposerTray, MessageComposer } from "./Composer";
import type { ComposerEditorHandle } from "./composer-editor";
import { conversationMessages } from "../../messages/conversation";
import { CardHeader, useI18n, useRendererCalls, useRendererObject, useRendererModels } from "@asterism-app/sdk/renderer";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { toast } from "sonner";
import { AttachAgentDirectories } from "../data";
import { usePendingResourceJump } from "../../shared/resource-jump";

import { useOutputFollow } from "./output-follow";
import { useLayoutEffect, useRef, useState } from "react";

import { useConversationHistory } from "./use-conversation-history";
import { ConversationHistoryWindow } from "./history-window";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { TimelineViewState } from "./view-state";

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
  const { read, items, steps, loadEarlier } = useConversationHistory(snapshot, historyWindow, models.blocks, running, feedback,
    compressions);
  const { timeline: target, processOwners, toggle } = useConversationProcesses(items, viewState, running);
  const reducedMotion = useReducedMotion() === true;
  const presence = useTimelinePresence(target, processOwners, reducedMotion, read.data !== null);
  const timeline = presence.items;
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
  const { area, scroll, list, awayFromBottom, latest, jumpTo, preserveItem, preserveReadingPosition, onProcessMount, onScroll, onResize, onScrollEnd } =
    useOutputFollow(timeline, processOwners, presence.skipEntrances, startMargin);
  const navigation = useRef<ConversationNavigationHandle>(null);
  const composer = useRef<ComposerEditorHandle>(null);
  const composerHidden = useComposerHidden();

  usePendingResourceJump(object.ref, read.status === "ready", id => {
    if (navigation.current?.jumpToTurn(id)) return;
    if (read.data?.earlier) {
      scroll.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      toast.info(i18n.text(conversationMessages.jumpEarlier));
    } else {
      toast.info(i18n.text(conversationMessages.jumpNotFound));
    }
  });
  // The share of the execution status row inside the viewport; the composer edge light takes over as it scrolls out.
  // It starts visible so a run starting at the end shows no edge light before the row is first measured.
  const statusVisible = useMotionValue(1);

  if (!snapshot) return null;
  const send = async () => {
    if (composerHidden) return;
    if (!await interaction.send()) return;
    latest(); composer.current?.focus();
  };
  const resume = async () => {
    if (composerHidden) return;
    await interaction.resume(); latest();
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
        viewportProps={{ onScroll: event => { onScroll(event); navigation.current?.update(); } }}>
        <div ref={header}>
          {read.data?.earlier && <div className="px-4 pt-2"><ConversationSeam disabled={read.status === "loading"}
            onClick={() => { preserveReadingPosition(); loadEarlier(); }}>
            <IconSwap swapKey={read.status}>{read.status === "loading"
              ? <StatusIcon tone="progress" className="size-3.5 text-current" /> : <ChevronsUp className="size-3.5" />}</IconSwap>
            <span className="truncate">{i18n.text(read.status === "loading" ? commonMessages.loading : conversationMessages.earlierMessages)}</span>
          </ConversationSeam></div>}
          {read.status === "loading" && !read.data && <p className="type-caption p-4" role="status">{i18n.text(commonMessages.loading)}</p>}
          {read.status === "error" && <div className="px-4 pt-2"><ConversationSeam onClick={read.retry}>
            <StatusIcon tone="warning" className="size-3.5" />
            <span className="truncate">{i18n.text(conversationMessages.historyReadFailed)}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-foreground"><RotateCw aria-hidden="true" className="size-3" />{i18n.text(commonMessages.retry)}</span>
          </ConversationSeam></div>}
        </div>
        <VirtualConversationTimeline ref={list} items={timeline} viewState={viewState} scrollRef={scroll} startMargin={startMargin}
          target={target} presence={presence} reducedMotion={reducedMotion}
          onResize={() => { onResize(); navigation.current?.update(); }} onScrollEnd={onScrollEnd} onProcessMount={onProcessMount}
          onToggleProcess={id => { preserveItem(id); toggle(id); }} />
        <div className="px-4 pb-4">
          {running && <ExecutionStatus activity={activity} compressing={compressions.some(item => item.status === "running")}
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
            <Button variant="ghost" size="sm" onClick={() => { presence.skipEntrances(); latest(); }}><ArrowDown />{i18n.formatMessage(conversationMessages.latestOutput)}</Button>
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
