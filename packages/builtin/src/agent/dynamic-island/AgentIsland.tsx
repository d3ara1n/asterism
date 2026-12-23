import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { dynamicIslandEntry, useI18n, useRendererModels, useRendererObject, useRendererTools, useSessionRead,
  type DynamicIslandProps, type RendererSessionSnapshot, type RendererTools } from "@asterism-app/sdk/renderer";
import { Button, IconButton, IslandLine, IslandMessage, IslandOrbit } from "@asterism-app/sdk/ui";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { z } from "zod";
import { conversationMessages } from "../../messages/conversation";
import { readRecordsAsync } from "../../shared/record-reading";
import { liveTimeline, timelineKey } from "../conversation/timeline";
import { toolCallState } from "../conversation/tool-state";
import { AgentView } from "../data";
import { messageSenderLabel } from "../message-presentation";
import { islandMessage, originalInput } from "./message";
import { islandMessages as messages } from "./messages";
import { QuickReply } from "./QuickReply";
import { islandPosition, islandReply, islandTurnRead, type IslandInput, type TurnCache } from "./turn";
import styles from "./island.module.css";

type Props = DynamicIslandProps<z.infer<typeof AgentView.schema>>;
type Activity = { state: ComponentProps<typeof IslandOrbit>["state"]; label: string; identity?: string; action?: ReactNode };

function activity({ data, notice }: Props, blocks: readonly ModelLiveBlock[], tools: RendererTools, i18n: ReturnType<typeof useI18n>): Activity {
  if (data.executionState !== "running") {
    if (data.executionState === "completed") return { state: "success", label: i18n.text(messages.completed) };
    if (notice === "error") return { state: "error", label: i18n.text(messages.failed) };
    if (data.executionState === "incomplete") return { state: "error", label: i18n.text(conversationMessages.incomplete) };
    return { state: "idle", label: i18n.text(messages.ready) };
  }
  // The current execution view owns the interaction. A retained block or unread notice cannot keep a question open.
  for (const block of blocks) {
    if (block.kind !== "toolcall" || block.state !== "executing") continue;
    const view = tools.resolve(toolCallState(block).props);
    if (view.attention || (view.attention === undefined && block.noticeAt !== undefined)) {
      return { state: "waiting", identity: timelineKey(block), label: i18n.text(messages.attention), action: view.island };
    }
  }
  const block = blocks.at(-1);
  if (block?.kind === "toolcall") {
    const label = tools.label(block.name, block.invocation?.implementation?.id ?? null) ?? block.name;
    return { state: "working", label, identity: timelineKey(block) };
  }
  if (block?.kind === "thinking") return { state: "thinking", label: i18n.text(conversationMessages.recordThinking) };
  if (block?.kind === "text") return { state: "writing", label: i18n.text(messages.writing) };
  const operation = data.maintenance.find(item => item.status === "running")?.operation;
  const label = operation === "compaction" ? conversationMessages.compacting
    : operation === "pruning" ? conversationMessages.pruning : conversationMessages.working;
  return { state: "working", label: i18n.text(label), identity: operation };
}

function useActivity(props: Props) {
  const i18n = useI18n();
  const models = useRendererModels();
  const blocks = useMemo(() => models.blocks.filter(block => block.group === undefined), [models.blocks]);
  const status = activity(props, blocks, useRendererTools(), i18n);
  return { status, blocks };
}

function useTurn(blocks: readonly ModelLiveBlock[], running: boolean) {
  const object = useRendererObject();
  const source = object.ref.id;
  const snapshot = object.session.snapshot();
  const position = useMemo(() => snapshot && islandPosition(snapshot.records, source), [source, snapshot]);
  const cache = useMemo<TurnCache>(() => ({ current: null }), [source]);
  const inputId = position?.input;
  const read = useSessionRead(snapshot, useCallback(async (snapshot: RendererSessionSnapshot, signal: AbortSignal) =>
    position && readRecordsAsync(islandTurnRead(source, position, cache), query => snapshot.records.all(query, { signal }), signal),
  [source, position, cache]), { key: inputId, keepPrevious: true });
  const text = useMemo(() => blocks.filter(block => block.kind === "text"), [blocks]);
  const [observed, setObserved] = useState(() => ({ inputId, output: liveTimeline(null, text, false, running) }));
  const output = liveTimeline(observed.inputId === inputId ? observed.output : null, text, read.status === "loading", running);
  if (output !== observed.output) setObserved({ inputId, output });
  const reply = islandReply(read.data?.reply ?? null, output.visible);
  return { input: read.data?.input, reply, failed: read.status === "error" };
}

function Compact(props: Props) {
  const { status, blocks } = useActivity(props);
  const reply = status.state === "writing" ? islandReply(null, blocks) : null;
  const summary = status.state === "success" && props.data.islandSummary ? islandMessage(props.data.islandSummary).line : "";
  const tail = reply ? islandMessage(reply.text).line : "";
  const identity = summary ? "summary" : tail && reply ? reply.identity : `${status.state}:${status.identity ?? ""}`;
  return <div className={styles.compact} aria-label={status.label}>
    <IslandOrbit state={status.state} />
    <IslandLine identity={identity} text={summary || tail || status.label} mode={summary ? "reveal" : tail ? "stream" : "flip"} />
  </div>;
}

function Input({ input, openMain }: { input: IslandInput; openMain(): void }) {
  const i18n = useI18n();
  const body = useRef<HTMLDivElement>(null);
  const [foldable, setFoldable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const element = body.current!;
    if (!expanded) setFoldable(element.scrollHeight > element.clientHeight);
  }, [expanded, input]);
  const preview = useMemo(() => originalInput(input.text), [input.text]);
  return <div className={styles.input}>
    <div ref={body} className={styles.inputBody} data-expanded={expanded}>
      <span className={styles.sender}>{i18n.text(messageSenderLabel(input.sender))}</span>
      {preview.text}
      {input.files.length > 0 && <div>{input.files.join(", ")}</div>}
    </div>
    {(preview.rich || input.files.length > 0) && <Button type="button" variant="link" size="inline" onClick={openMain}>
      {i18n.text(messages.open)}
    </Button>}
    {foldable && <IconButton type="button" size="icon-xs" variant="ghost" aria-expanded={expanded}
      label={i18n.text(expanded ? messages.foldInput : messages.showInput)} onClick={() => setExpanded(!expanded)}>
      {expanded ? <ChevronUp /> : <ChevronDown />}
    </IconButton>}
  </div>;
}

function Reply({ text, openMain }: { text: string; openMain(): void }) {
  const i18n = useI18n();
  const preview = useMemo(() => islandMessage(text), [text]);
  return <div className={styles.reply}>
    {preview.spans.map(({ style: Tag, text }, index) => Tag ? <Tag key={index}>{text}</Tag> : text)}
    {preview.rich && <Button type="button" variant="link" size="inline" onClick={openMain}>
      {i18n.text(messages.rich)}
    </Button>}
  </div>;
}

function Expanded(props: Props) {
  const i18n = useI18n();
  const { status, blocks } = useActivity(props);
  const { input, reply, failed } = useTurn(blocks, props.data.executionState === "running");
  const open = <Button type="button" variant="secondary" size="sm" onClick={props.openMain}>{i18n.text(messages.open)}</Button>;
  return <div className={styles.expanded}>
    {input && <Input key={input.id} input={input} openMain={props.openMain} />}
    {failed && <div className={styles.error}>{i18n.text(conversationMessages.historyReadFailed)}</div>}
    {reply && <IslandMessage identity={reply.identity}>
      <Reply text={reply.text} openMain={props.openMain} />
    </IslandMessage>}
    <div className={styles.status}>
      <IslandOrbit state={status.state} />
      <IslandLine identity={`${status.state}:${status.identity ?? ""}`} text={status.label} />
    </div>
    {status.state === "waiting" ? <div key={status.identity}>{status.action ?? open}</div>
      : props.data.selection ? <QuickReply /> : open}
  </div>;
}

export const agentIsland = dynamicIslandEntry(AgentView, { Compact, Expanded });
