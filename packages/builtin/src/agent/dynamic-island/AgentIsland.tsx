import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { dynamicIslandEntry, useI18n, useRendererModels, useRendererObject, useRendererTools, useSessionRead,
  type DynamicIslandProps, type RendererSessionSnapshot, type RendererTools } from "@asterism-app/sdk/renderer";
import { Button, IconButton, IslandLine, IslandMessage, IslandOrbit, Markdown, MarkdownCodeBlocksProvider,
  MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "@asterism-app/sdk/ui";
import { ArrowUpRight, ChevronDown, ChevronUp, Layers, Wrench } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { createContext, useContext, useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { z } from "zod";
import { conversationMessages } from "../../messages/conversation";
import { readRecordsAsync } from "../../shared/record-reading";
import { liveTimeline } from "../conversation/timeline";
import { interactions, type Interaction } from "./interactions";
import { runningMaintenance } from "../feedback";
import { AgentView } from "../data";
import { messageSenderLabel } from "../message-presentation";
import { islandLine, originalInput } from "./message";
import { islandMessages as messages } from "./messages";
import { toolCue, toolDisplay, type ToolCue, type ToolDisplay } from "./tool-cue";
import { QuickReply } from "./QuickReply";
import { islandPosition, islandReply, islandTurnRead, type IslandInput, type TurnCache } from "./turn";
import styles from "./island.module.css";

type Props = DynamicIslandProps<z.infer<typeof AgentView.schema>>;
type Activity = { state: ComponentProps<typeof IslandOrbit>["state"]; label: string; identity?: string; tool?: ToolCue };

function activity({ data, notice }: Props, blocks: readonly ModelLiveBlock[], tools: RendererTools, i18n: ReturnType<typeof useI18n>, front?: Interaction): Activity {
  if (data.executionState !== "running") {
    const task = data.lastTask;
    if (task?.operation === "compaction") {
      if (task.reason === "failed") return { state: "error", label: i18n.text(conversationMessages.compactionFailed) };
      if (task.reason === "cancelled") return { state: "idle", label: i18n.text(conversationMessages.compactionCancelled) };
      return { state: "success", label: i18n.text(conversationMessages.compactionCompleted) };
    }
    if (task?.reason === "failed" || (!task && notice === "error")) return { state: "error", label: i18n.text(messages.failed) };
    if (task?.reason === "limited") return { state: "error", label: i18n.text(messages.limited) };
    if (task?.reason === "cancelled") return { state: "idle", label: i18n.text(messages.stopped) };
    if (data.executionState === "completed") return { state: "success", label: i18n.text(messages.completed) };
    if (data.executionState === "incomplete") return { state: "error", label: i18n.text(conversationMessages.incomplete) };
    return { state: "idle", label: i18n.text(messages.ready) };
  }
  if (front) return { state: "waiting", identity: front.id, label: i18n.text(messages.attention) };
  // An unresolved draft is not a change of activity. Look back within the
  // response before falling back to the latest committed operation.
  const fallback = i18n.text(conversationMessages.recordToolCall);
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index]!;
    if (block.kind === "thinking") return { state: "thinking", label: i18n.text(conversationMessages.recordThinking) };
    if (block.kind === "text" && block.text.trim()) return { state: "writing", label: i18n.text(messages.writing) };
    if (block.kind !== "toolcall") continue;
    const tool = toolCue(block, tools, fallback);
    if (tool) return { state: "working", label: tool.label, tool };
  }
  const operation = runningMaintenance(data.feedback);
  if (operation) return { state: "working", identity: operation,
    label: i18n.text(operation === "compaction" ? conversationMessages.compacting : conversationMessages.pruning) };

  const tool = data.recentTool && toolCue(data.recentTool, tools, fallback);
  if (tool) return { state: "working", label: tool.label, tool };
  const draft = blocks.at(-1);
  return { state: "working", label: draft?.kind === "toolcall" ? tools.preparation(draft.name) : i18n.text(conversationMessages.working) };
}

const toolBeatMs = 500;

function useDisplayedActivity(current: Activity, run: number | null): Activity {
  const [shown, setShown] = useState<ToolDisplay | null>(null);
  const next = toolDisplay(shown, current.state === "waiting" ? null : run, current.tool ?? null);
  if (next !== shown) setShown(next);
  useLayoutEffect(() => {
    if (!next?.holding) return;
    const timer = setTimeout(() => setShown({ ...next, holding: false }), toolBeatMs);
    return () => clearTimeout(timer);
  }, [next]);
  if (!next) return current;
  const tool = current.tool?.call === next.cue.call ? current.tool : next.cue;
  return { state: "working", tool, identity: tool.call, label: tool.label };
}

// The icon marks each invocation; only a change of caption flips the text.
function activityLine(status: Activity) {
  return `${status.state}:${status.tool?.label ?? status.identity ?? status.label}`;
}

function Signal({ status }: { status: Activity }) {
  return <IslandOrbit state={status.state} identity={status.identity} icon={status.tool && (status.tool.icon ?? <Wrench />)} />;
}

function useActivity(props: Props) {
  const i18n = useI18n();
  const models = useRendererModels();
  const blocks = useMemo(() => models.blocks.filter(block => block.group === undefined), [models.blocks]);
  const tools = useRendererTools();
  const waiting = useRendererObject().retained.get("asterism.builtin/agent.island-order", () => ({ order: [] as string[] }));
  const queue = props.data.executionState === "running" ? interactions(blocks, tools, waiting.order) : [];
  useLayoutEffect(() => { waiting.order = queue.map(entry => entry.id); }, [waiting, queue]);
  const current = activity(props, blocks, tools, i18n, queue[0]);
  const status = useDisplayedActivity(current, props.data.executionStartedAt);
  return { status, blocks, queue };
}

function useTurn(blocks: readonly ModelLiveBlock[], running: boolean) {
  const object = useRendererObject();
  const source = object.ref.id;
  const snapshot = object.session.snapshot();
  const position = useMemo(() => snapshot && islandPosition(snapshot.records, source), [source, snapshot]);
  const cache = useMemo<TurnCache>(() => ({ current: null }), [source]);
  // Keep the visible pair on the same path until the read identifies the actual turn opener, not just a new steer.
  const read = useSessionRead(snapshot, useCallback(async (snapshot: RendererSessionSnapshot, signal: AbortSignal) =>
    position && readRecordsAsync(islandTurnRead(source, position, cache), query => snapshot.records.all(query, { signal }), signal),
  [source, position, cache]), { key: source, keepPrevious: true });
  const inputId = read.data?.input.id;
  const text = useMemo(() => blocks.filter(block => block.kind === "text"), [blocks]);
  const [observed, setObserved] = useState(() => ({ inputId, output: liveTimeline(null, text, false, running) }));
  const output = liveTimeline(observed.inputId === inputId ? observed.output : null, text, read.status === "loading", running);
  if (output !== observed.output) setObserved({ inputId, output });
  const reply = islandReply(read.data?.reply ?? null, output.visible);
  return { input: read.data?.input, reply, failed: read.status === "error" };
}

function Compact(props: Props) {
  const { status, blocks, queue } = useActivity(props);
  const { reply } = useTurn(blocks, props.data.executionState === "running");
  // Completion changes the signal, not the text. Use the same live-to-saved
  // identity as Expanded View, including when selecting an already finished turn.
  const completed = status.state === "success" && props.data.lastTask?.operation !== "compaction";
  const front = queue[0];
  const summaries = props.data.islandSummaries;
  const summary = front ? summaries.tools[front.id] : props.data.lastTask ? summaries.result : null;
  const showReply = completed || status.state === "writing"
    || (status.state === "working" && !status.tool && !status.identity && !blocks.length);
  const body = showReply ? reply?.text : undefined;
  const tail = useMemo(() => body && islandLine(body), [body]);
  const identity = summary ? `summary:${front?.id ?? status.state}` : tail && reply ? reply.identity : activityLine(status);
  const text = summary || front?.question?.replace(/\s+/gu, " ").trim() || tail || (completed ? "" : status.label);
  return <div className={styles.compact} role="status" aria-label={status.label}>
    <Signal status={status} />
    {text && <IslandLine identity={identity} text={text} mode={summary ? "reveal" : tail ? "stream" : "flip"} />}
  </div>;
}

function Input({ input, openMain }: { input: IslandInput; openMain(): void }) {
  const i18n = useI18n();
  const body = useRef<HTMLDivElement>(null);
  const [foldable, setFoldable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const element = body.current!;
    if (expanded) return;
    const measure = () => setFoldable(element.scrollHeight > element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded, input]);
  const preview = useMemo(() => originalInput(input.text), [input.text]);
  return <div className={styles.input}>
    <div ref={body} className={styles.inputBody} data-expanded={expanded}>
      <span className={styles.sender}>{i18n.text(messageSenderLabel(input.sender))}</span>
      {preview.text}
      {input.files.length > 0 && <div>{input.files.join(", ")}</div>}
    </div>
    {(preview.rich || input.files.length > 0) && <IconButton type="button" variant="ghost" size="icon-xs" label={i18n.text(messages.open)} onClick={openMain}>
      <ArrowUpRight />
    </IconButton>}
    {foldable && <IconButton type="button" size="icon-xs" variant="ghost" aria-expanded={expanded}
      label={i18n.text(expanded ? messages.foldInput : messages.showInput)} onClick={() => setExpanded(!expanded)}>
      {expanded ? <ChevronUp /> : <ChevronDown />}
    </IconButton>}
  </div>;
}

const OpenWorkbench = createContext<(() => void) | null>(null);
const islandFences = {
  widget: function WidgetLink() {
    const i18n = useI18n();
    const open = useContext(OpenWorkbench)!;
    return <Button type="button" variant="secondary" size="sm" onClick={open}>
      <ArrowUpRight />{i18n.text(messages.rich)}
    </Button>;
  },
};

const stackStep = 7;
const visibleSheets = 3;

/** Rear sheets carry depth, not live controls. A settled front stays in the grid
 * during its fall so the window does not shrink around a shorter successor. */
function Sheet({ depth, children }: { depth: number; children?: ReactNode }) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const front = depth === 0;
  return <motion.div className={styles.sheet} inert={!present || !front}
    style={{ zIndex: present ? visibleSheets - depth : visibleSheets + 1 }}
    initial={reduced ? false : { opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: depth * stackStep, scaleX: 1 - depth * 0.047, filter: `brightness(${1 - depth * 0.21})` }}
    transition={reduced ? { duration: 0 } : { duration: 0.38, ease: [0.18, 0.8, 0.25, 1] }}
    exit={front && !reduced ? { y: "110%", transition: { duration: 0.36, ease: [0.42, 0, 0.86, 0.48] } }
      : { opacity: 0, transition: { duration: 0 } }}>
    {children}
  </motion.div>;
}

function Expanded(props: Props) {
  const i18n = useI18n();
  const { status, blocks, queue } = useActivity(props);
  const sheets = queue.slice(0, visibleSheets);
  const { input, reply, failed } = useTurn(blocks, props.data.executionState === "running");
  const open = <Button type="button" variant="secondary" size="sm" onClick={props.openMain}>{i18n.text(messages.open)}</Button>;
  const detail = status.state === "working" || status.state === "error" || props.data.lastTask?.operation === "compaction"
    || props.data.lastTask?.reason === "cancelled";
  const compose = !!props.data.selection;
  return <OpenWorkbench value={props.openMain}>
    <MarkdownCodeBlocksProvider value={islandFences}>
      <div className={styles.expanded}>
        {(input || reply || failed) && <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <MessageScroller className={styles.reading}>
            <MessageScrollerViewport preserveScrollOnPrepend={false} className={styles.viewport}>
              <MessageScrollerContent className={styles.turn}>
                {input && <Input key={input.id} input={input} openMain={props.openMain} />}
                {failed && <div className={styles.error}>{i18n.text(conversationMessages.historyReadFailed)}</div>}
                {reply && <IslandMessage identity={reply.identity}>
                  <Markdown streaming={reply.streaming}>{reply.text}</Markdown>
                </IslandMessage>}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton className={styles.latest} />
          </MessageScroller>
        </MessageScrollerProvider>}
        <div className={styles.deck} style={{ paddingBottom: Math.max(0, sheets.length - 1) * stackStep }}>
          <AnimatePresence initial={false}>
            {sheets.map(({ id, view }, depth) => <Sheet key={id} depth={depth}>
              {depth === 0 && <>
                <div className={styles.status} role="status">
                  <Signal status={status} />
                  {view.label ? i18n.text(view.label) : status.label}
                  {queue.length > 1 && <span className={styles.remaining}>
                    <Layers size={13} />{i18n.formatMessage(messages.remaining, { count: queue.length - 1 })}
                  </span>}
                </div>
                {view.island ?? open}
              </>}
            </Sheet>)}
          </AnimatePresence>
          {!queue.length && <div className={styles.dock} data-inline={compose && !detail}>
            <div className={styles.status} role="status" aria-label={status.label} title={status.label}>
              <Signal status={status} />
              {detail && <IslandLine identity={activityLine(status)} text={status.label} />}
            </div>
            <div className={styles.action}>
              {compose ? <QuickReply running={props.data.executionState === "running"} drafts={props.data.drafts} /> : open}
            </div>
          </div>}
        </div>
      </div>
    </MarkdownCodeBlocksProvider>
  </OpenWorkbench>;
}

export const agentIsland = dynamicIslandEntry(AgentView, { Compact, Expanded });
