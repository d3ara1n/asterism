import { useCallback, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Zap, Square, Wrench, Link2 } from "lucide-react";
import { toast } from "sonner";
import { withValues } from "@asterism-app/sdk/contracts";
import { CancelRun, CreateReactor, Reactor } from "@asterism-app/builtin-api/contracts";
import { CardHeader, cardRenderer, creationEntry, recordRenderer, useI18n, useRendererObject, useRendererTools,
  useSessionRead, type RendererModule, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { Button, cn, commonMessages, EmptyState, IconButton, ItemGroup, ListRow, Popover, PopoverContent,
  PopoverDescription, PopoverTrigger, StatusBadge, VirtualList } from "@asterism-app/sdk/ui";
import { SkillReferences } from "../skills/references";
import { agentCard } from "../shared/card-appearance";
import { SlidePage } from "../shared/slide-page";
import { RunTimeline } from "../agent/conversation/Conversation";
import { MessageTimestamp } from "../agent/conversation/MessageTimestamp";
import { reactorSendToolRenderer } from "../agent/send/view";
import { TimelineLinks } from "../agent/timeline-links";
import { conversationMessages } from "../messages/conversation";
import { reactorMessages as messages } from "../messages/reactor";
import { subagentMessages } from "../messages/subagents";
import { ReactorInput, SettingsAction } from "./configuration";
import { ReactorView, RunEnded, type ReactorCardData } from "./contract";
import { indexRuns, runSummary, type RunIndex } from "./history";
import shared from "../shared/shared.module.css";
import styles from "./reactor.module.css";

type Live = ReactorCardData["live"][number];
const tones = { queued: "neutral", running: "progress", completed: "success", failed: "error", cancelled: "neutral", interrupted: "warning" } as const;

/** Read preview bodies only for mounted rows. The list itself needs only the session index. */
function useSummary(run: RunIndex, live?: Live) {
  const object = useRendererObject();
  const read = useSessionRead(object.session.snapshot(), useCallback(async (snapshot: RendererSessionSnapshot, signal: AbortSignal) => {
    const ids = [run.input.id, ...run.icons];
    if (run.end) {
      ids.push(run.end);
      if (run.lastBlock) ids.push(run.lastBlock);
    }
    return runSummary(await snapshot.records.all({ scope: "timeline", ids }, { signal }));
  }, [run]), { key: run.id, keepPrevious: true });
  const state: keyof typeof tones = live ? live.startedAt === null ? "queued" : "running" : read.data?.result?.reason ?? "interrupted";
  return { read, state };
}

function RunRow({ run, live, select }: { run: RunIndex; live?: Live; select(): void }) {
  const i18n = useI18n(), tools = useRendererTools();
  const { read, state } = useSummary(run, live);
  if (read.status === "error") return <ListRow title={i18n.text(conversationMessages.historyReadFailed)}
    description={i18n.text(commonMessages.retry)} onOpen={read.retry} />;
  return <ListRow size="sm" onOpen={select} tooltip={read.data?.text}
    title={<>
      <bdi className={cn(styles.source, shared.truncate)}>{read.data?.source ?? i18n.text(commonMessages.loading)}</bdi>
      <span className={shared.truncate}>{read.data?.text}</span>
    </>}
    description={<span className={shared.row}>
      {(read.data || live) && <StatusBadge tone={tones[state]}>{i18n.formatMessage(messages.state, { state })}</StatusBadge>}
      <MessageTimestamp createdAt={run.input.createdAt} />
    </span>}
    trailing={<span className={cn(styles.tools, shared.tabular)} aria-label={i18n.formatMessage(conversationMessages.processToolCount, { count: run.calls })}>
      <span className={styles.icons} aria-hidden>{read.data?.tools.map(({ name, implementation }, i) =>
        <span key={i}>{tools.icon(name, implementation) ?? <Wrench />}</span>)}</span>
      {run.calls}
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
          </> : runs.size ? <ItemGroup className={shared.fillY}>
            <VirtualList data={[...runs.values()].reverse()} viewportClassName={styles.list}>{item =>
              <RunRow key={item.id} run={item} live={live.get(item.id)} select={() => select(item.id)} />}</VirtualList>
          </ItemGroup> : <EmptyState icon={<Zap />} label={i18n.text(messages.empty)} />}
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
