import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Zap, Square, Wrench, Link2, User } from "lucide-react";
import { toast } from "sonner";
import { withValues, type ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { CancelRun, CreateReactor, Reactor, type AgentMessageSender } from "@asterism-app/builtin-api/contracts";
import { CardHeader, cardRenderer, creationEntry, recordRenderer, useI18n, useRendererModels, useRendererObject,
  useRendererResources, useRendererTools, useSessionRead, type RendererModule, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, Button, cn, commonMessages, EmptyState, IconButton, ListRow,
  NumberFlow, PanelList, Popover, PopoverContent, PopoverDescription, PopoverTrigger, Skeleton, StatusBadge,
  type PanelListEntry } from "@asterism-app/sdk/ui";
import { SkillReferences } from "../skills/references";
import { agentCard } from "../shared/card-appearance";
import { SlidePage } from "../shared/slide-page";
import { useVisibleClock } from "../shared/visible-clock";
import { RunTimeline } from "../agent/conversation/Conversation";
import { MessageTimestamp } from "../agent/conversation/MessageTimestamp";
import { conversationTransition } from "../agent/conversation/motion";
import { reactorSendToolRenderer } from "../agent/send/view";
import { TimelineLinks } from "../agent/timeline-links";
import { toolCall } from "../subagents/activity";
import { conversationMessages } from "../messages/conversation";
import { reactorMessages as messages } from "../messages/reactor";
import { subagentMessages } from "../messages/subagents";
import { ReactorInput, SettingsAction } from "./configuration";
import { ReactorView, RunEnded, type ReactorCardData } from "./contract";
import { blockKey, daysBefore, indexRuns, recentTools, runSummary, type RunIndex, type ToolUse } from "./history";
import shared from "../shared/shared.module.css";
import styles from "./reactor.module.css";

type Live = ReactorCardData["live"][number];
type RunState = "queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted";
const tones = { queued: "neutral", running: "progress", completed: "success", failed: "error", cancelled: "neutral", interrupted: "warning" } as const;
const visibleTools = 3;

/**
 * Read preview bodies only for mounted rows. The list itself needs only the session index.
 * The read follows the run's own records, so appends elsewhere in the session do not reread a settled run.
 */
function useSummary(run: RunIndex, live?: Live) {
  const object = useRendererObject();
  const selection = [run.input.id, ...run.tools, ...(run.end ? [run.end, ...(run.lastBlock ? [run.lastBlock] : [])] : [])].join("\n");
  const read = useSessionRead(object.session.snapshot(), useCallback(async (snapshot: RendererSessionSnapshot, signal: AbortSignal) =>
    runSummary(await snapshot.records.all({ scope: "timeline", ids: selection.split("\n") }, { signal })), [selection]),
  { key: run.id, keepPrevious: true });
  const state: RunState = live ? live.startedAt === null ? "queued" : "running" : read.data?.result?.reason ?? "interrupted";
  return { read, state };
}

/** Live blocks of one run; the model service already scopes them to this object. */
function useRunBlocks(id: string, live: boolean): readonly ModelLiveBlock[] {
  const { blocks } = useRendererModels();
  return useMemo(() => live ? blocks.filter(block => block.group === id) : [], [blocks, id, live]);
}

/** Recorded calls followed by calls still forming in the live response, each counted once. */
function runTools(recorded: readonly (ToolUse & { block: string })[], blocks: readonly ModelLiveBlock[]): ToolUse[] {
  const known = new Set(recorded.map(call => call.block));
  const forming = blocks.flatMap(block => block.kind === "toolcall" && !known.has(blockKey(block))
    ? [{ name: block.name, implementation: block.invocation?.implementation?.id ?? null }] : []);
  return [...recorded, ...forming];
}

/** What the run is doing now, as plain text: the latest live block, or maintenance and retry state between requests. */
function useActivityText(live: Live, blocks: readonly ModelLiveBlock[]): string {
  const i18n = useI18n(), tools = useRendererTools();
  const format = (activity: string, tool = "") => i18n.formatMessage(subagentMessages.activity, { activity, tool });
  const maintenance = live.maintenance.findLast(entry => entry.status === "running");
  if (maintenance) return format(maintenance.operation === "pruning" ? "pruning" : "compacting");
  if (live.activity?.resumeAt) return format("retrying");
  const last = blocks.at(-1);
  if (!last) return format("starting");
  if (last.kind !== "toolcall") return format(last.kind);
  const call = toolCall(last.name, last.input, last.draft);
  const label = tools.label(call.name, last.invocation?.implementation?.id ?? null) ?? call.name;
  return call.subject ? `${format("tool", label)} · ${call.subject}` : format("tool", label);
}

/** A changed value replaces the previous one in place; remounts show the current value without replaying. */
function Swap({ value, children }: { value: string; children: ReactNode }) {
  return <span className={styles.swap}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={value} className={styles.swapItem} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }} transition={conversationTransition}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

function Activity({ live, blocks }: { live: Live; blocks: readonly ModelLiveBlock[] }) {
  const text = useActivityText(live, blocks);
  return <Swap value={text}><span className={shared.truncate}>{text}</span></Swap>;
}

/**
 * The most recently used tools as a queue: a newly used tool enters at the front and pushes the oldest out,
 * and the count of further distinct tools rolls to its new value. Remounting shows the current queue without replaying.
 */
function ToolQueue({ calls }: { calls: readonly ToolUse[] }) {
  const tools = useRendererTools();
  const { shown, hidden } = recentTools(calls, visibleTools);
  if (!shown.length) return null;
  return <AvatarGroup aria-hidden className={styles.avatars}>
    <AnimatePresence initial={false} mode="popLayout">
      {/* Oldest visible first, so the newest sits beside the count of further tools. */}
      {shown.toReversed().map(({ key, call }) => <Avatar key={key} asChild>
        <motion.span layout="position" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.6 }} transition={conversationTransition}>
          <AvatarFallback className={styles.avatarIcon}>{tools.icon(call.name, call.implementation) ?? <Wrench />}</AvatarFallback>
        </motion.span>
      </Avatar>)}
    </AnimatePresence>
    {hidden > 0 && <AvatarGroupCount className={styles.avatarCount}><NumberFlow value={hidden} prefix="+" /></AvatarGroupCount>}
  </AvatarGroup>;
}

/** Distinct tools, most recent first, for the row's hint and accessible description. */
function useToolList(calls: readonly ToolUse[]): string | null {
  const tools = useRendererTools(), i18n = useI18n();
  const { all } = recentTools(calls, visibleTools);
  return all.length ? i18n.formatMessage(messages.tools, { tools: all.map(({ call }) => tools.label(call.name, call.implementation) ?? call.name).join(", ") }) : null;
}

function SourceIcon({ sender }: { sender: AgentMessageSender | null }) {
  const catalog = useRendererResources();
  if (!sender) return <Skeleton className={styles.sourcePlaceholder} />;
  return sender.kind === "user" ? <User /> : catalog.get(sender.resource.kind).icon;
}

function RunRow({ run, live, select }: { run: RunIndex; live?: Live; select(): void }) {
  const i18n = useI18n();
  const { read, state } = useSummary(run, live);
  const blocks = useRunBlocks(run.id, state === "running");
  const calls = read.data ? runTools(read.data.tools, blocks) : [];
  const toolList = useToolList(calls);
  if (read.status === "error") return <ListRow title={i18n.text(conversationMessages.historyReadFailed)}
    description={i18n.text(commonMessages.retry)} onOpen={read.retry} />;
  const data = read.data;
  const source = data && (data.source ?? i18n.text(conversationMessages.you));
  const unsuccessful = state === "failed" || state === "cancelled" || state === "interrupted";
  // Only a completed run carries no status, so a row without a badge has finished successfully.
  const status = (data || live) && state !== "completed" ? <StatusBadge tone={tones[state]}>{i18n.formatMessage(messages.state, { state })}</StatusBadge> : null;
  return <ListRow size="sm" onOpen={select} contentClassName={styles.rowContent}
    tooltip={data ? [data.text, toolList].filter(Boolean).join("\n\n") : undefined}
    media={<span className={styles.source}><SourceIcon sender={data?.sender ?? null} /></span>}
    title={<>
      {source ? <bdi className={shared.truncate}>{source}</bdi> : <Skeleton className={styles.titlePlaceholder} />}
      <MessageTimestamp createdAt={run.input.createdAt} />
    </>}
    description={<span className={styles.description}>
      {!data ? <Skeleton className={styles.textPlaceholder} />
        : live ? <>
          <span className={styles.primaryLine}>{data.input}</span>
          {state === "running" && <span className={styles.activityLine}><Activity live={live} blocks={blocks} /></span>}
        </>
        : <span className={cn(styles.summary, unsuccessful && data.result?.error && styles.failed)}>{data.text}</span>}
    </span>}
    trailing={<span className={styles.trailing}>
      {status}
      <ToolQueue calls={calls} />
      {toolList && <span className={shared.srOnly}>{toolList}</span>}
    </span>} />;
}

function Cancel({ id }: { id: string }) {
  const object = useRendererObject(), i18n = useI18n();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    try {
      const result = await object.invoke(CancelRun, { runId: id });
      if (!result.ok) toast.error(i18n.text(result.error.display ?? result.error.message));
      else setOpen(false);
    } finally { setBusy(false); }
  };
  return <Popover open={open} onOpenChange={setOpen}>
    <IconButton label={i18n.text(messages.cancel)} disabled={busy || !object.view.ready} asChild>
      <PopoverTrigger><Square /></PopoverTrigger>
    </IconButton>
    <PopoverContent align="end" className={styles.confirm}>
      <PopoverDescription>{i18n.text(messages.cancelConfirm)}</PopoverDescription>
      <div className={styles.confirmActions}>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{i18n.text(subagentMessages.keepRunning)}</Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void cancel()}>{i18n.text(messages.cancel)}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

function RunPage({ run, live, back, focus }: { run: RunIndex; live?: Live; back(): void; focus: boolean }) {
  const i18n = useI18n();
  const { read, state } = useSummary(run, live);
  return <>
    <CardHeader page={{ title: read.data?.source ?? run.id, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
      status={read.data || live ? { tone: tones[state], label: i18n.formatMessage(messages.state, { state }) } : undefined}
      actions={live && <Cancel id={run.id} />} />
    <SkillReferences>
      <RunTimeline runId={run.id} running={state === "running"} feedback={live?.feedback ?? []}
        maintenance={live?.maintenance ?? []} activity={live?.activity ?? null} executionStartedAt={live?.startedAt ?? null} />
    </SkillReferences>
  </>;
}

/** Runs keep arrival order, newest first, under a heading for each local calendar day of arrival. */
function useRunEntries(runs: ReadonlyMap<string, RunIndex>): PanelListEntry<RunIndex>[] {
  const i18n = useI18n(), now = useVisibleClock(60_000);
  return useMemo(() => {
    const entries: PanelListEntry<RunIndex>[] = [];
    let day: number | null = null;
    for (const run of [...runs.values()].reverse()) {
      const at = Date.parse(run.input.createdAt), days = daysBefore(at, now);
      if (days !== day) {
        day = days;
        const date = new Date(at), sameYear = date.getFullYear() === new Date(now).getFullYear();
        const key = `day:${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
        entries.push({ kind: "heading", key, title: days === 0 ? i18n.text(messages.today) : days === 1 ? i18n.text(messages.yesterday)
          : i18n.formatDate(at, { month: "short", day: "numeric", weekday: "short", ...(sameYear ? {} : { year: "numeric" }) }) });
      }
      entries.push({ kind: "item", key: run.id, item: run });
    }
    return entries;
  }, [runs, now, i18n]);
}

function Header({ data }: { data: ReactorCardData }) {
  const i18n = useI18n();
  const running = data.live.filter(run => run.startedAt !== null).length;
  const summary = data.live.length ? i18n.formatMessage(subagentMessages.active, { running, queued: data.live.length - running }) : data.settings.selection.agent;
  return <CardHeader summary={summary} actions={<SettingsAction settings={data.settings} />} />;
}

function Body({ data }: { data: ReactorCardData }) {
  const object = useRendererObject(), i18n = useI18n(), snapshot = object.session.snapshot();
  const retained = object.retained.get("asterism.builtin/reactor.selection", () => ({ id: null as string | null }));
  const [selected, setSelected] = useState(retained.id);
  const direction = useRef<1 | -1>(1), focus = useRef(false);
  const runs = useMemo(() => indexRuns(snapshot?.records.index({ scope: "timeline", source: object.ref.id }) ?? []), [snapshot, object.ref.id]);
  const entries = useRunEntries(runs);
  const live = new Map(data.live.map(run => [run.id, run]));
  const select = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    focus.current = id !== null;
    retained.id = id;
    setSelected(id);
  };
  const run = selected ? runs.get(selected) : null;
  return <div className={cn("nodrag nopan", styles.card)}>
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={selected ?? "list"} direction={direction.current}>
        {run ? <RunPage run={run} live={live.get(run.id)} back={() => select(null)} focus={focus.current} />
          : selected ? <>
            <CardHeader page={{ title: selected, backLabel: i18n.text(messages.back), onBack: () => select(null) }} />
            <EmptyState icon={<Zap />} label={i18n.text(messages.unavailable)} />
          </> : <PanelList entries={entries} state={runs.size ? undefined : <EmptyState icon={<Zap />} label={i18n.text(messages.empty)} />}
            renderItem={item => <RunRow run={item} live={live.get(item.id)} select={() => select(item.id)} />} />}
      </SlidePage>
    </AnimatePresence>
  </div>;
}

export default {
  resources: [{ kind: Reactor.kind, label: messages.title, icon: <Zap size={16} />, card: agentCard }],
  cards: [cardRenderer(ReactorView, { ...agentCard, Body, Header })],
  creations: [creationEntry(CreateReactor, { id: CreateReactor.id, label: messages.title, icon: <Zap size={16} />,
    group: "agents", InputView: ReactorInput, triggers: { menu: {} } })],
  tools: [reactorSendToolRenderer],
  records: [
    recordRenderer(RunEnded, { icon: <Zap />, title: () => messages.ended, detail: data => data.error ?? withValues(messages.state, { state: data.reason }) }),
    recordRenderer(TimelineLinks, { icon: <Link2 />, title: () => messages.links, detail: data => data.text }),
  ],
} satisfies RendererModule;
