import { TooltipHint, VirtualList, ScrollArea, cn, Button, IconButton, Alert, AlertDescription, AlertTitle, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, Popover, PopoverContent, PopoverDescription, PopoverTrigger, Spinner, ItemGroup, ListRow, StatusIcon, Markdown, ResourceSource } from "@asterism-app/sdk/ui";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence, useIsPresent } from "motion/react";
import { CircleSlash, Send, Square } from "lucide-react";
import { CardHeader, IslandPanel, useCardPresentationActive, useI18n, useRendererCalls, useRendererResource, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { referenceMarkdown, resourceUrl, type ResourceRef } from "@asterism-app/sdk/contracts";
import { Disclosure } from "../agent/conversation/Disclosure";
import { SlidePage } from "../shared/slide-page";
import { SkillReferences } from "../skills/references";
import { subagentMessages as messages } from "../messages/subagents";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import { PoolChannel, CancelSubagent, SteerSubagent, subagentTaskLocation, type FinishedStatus, type TaskSnapshot, type TaskRow, type ProcessFrame } from "./contract";
import { formatSubagentTaskMarkdown } from "./format";
import { ActivityList, InstructionList } from "./ActivityTail";
import { TaskStatus, Usage, stateOf, stateTones } from "./task-parts";
import shared from "../shared/shared.module.css";
import styles from "./subagents.module.css";

const shortcut = "⌘ / Ctrl + Enter";

/** Model, usage, and submitter; elapsed time counts while the task is executing. */
function TaskMeta({ task, connected }: { task: TaskSnapshot; connected: boolean }) {
  const i18n = useI18n();
  const from = i18n.formatMessage(messages.submittedBy, { title: task.input.submittedBy.title });
  if (task.status.phase === "queued") return <p className="type-caption">{from}</p>;
  const live = connected && task.status.phase === "running" && task.status.activity !== "finalizing";
  return <Usage usage={task.output.usage} live={live} extra={[from]} />;
}

/** Why a task did not succeed, shown before its report. */
function Outcome({ status }: { status: FinishedStatus }) {
  const i18n = useI18n();
  if (status.outcome === "succeeded") return null;
  const tone = stateTones[status.outcome];
  return <Alert role="status" variant={status.outcome === "failed" ? "destructive" : "default"}
    className={cn(styles.compactAlert, status.outcome === "partial" && styles.partialAlert)}>
    <StatusIcon tone={tone} icon={status.outcome === "cancelled" ? CircleSlash : undefined} />
    <AlertTitle>{i18n.formatMessage(messages.state, { state: status.outcome })}</AlertTitle>
    {status.message && <AlertDescription className={styles.wrapWords}>{status.message}</AlertDescription>}
  </Alert>;
}

function Section({ title, children, ref }: { title: string; children: ReactNode; ref?: Ref<HTMLElement> }) {
  return <section ref={ref} className={shared.toolStack}><h3 className="type-label">{title}</h3>{children}</section>;
}

function TaskDetailView({ id, resource, frame, disconnected, onReconnect, ready, allowOpenInIsland = false, container }: {
  id: string;
  resource: ResourceRef;
  frame: ProcessFrame | null;
  disconnected: boolean;
  onReconnect(): void;
  ready: boolean;
  allowOpenInIsland?: boolean;
  container(props: { task: TaskSnapshot | undefined; cancelAction: ReactNode; body: ReactNode }): ReactNode;
}) {
  const calls = useRendererCalls(), i18n = useI18n(), navigation = useRendererResourceNavigation();
  const [text, setText] = useState(""), [pending, setPending] = useState<"cancel" | "steer" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false), [backgroundOpen, setBackgroundOpen] = useState(false);
  const scroll = useRef<HTMLDivElement>(null), report = useRef<HTMLElement>(null);
  /** Whether the reader stays at the end of the page, so new steps and the final report follow into view. */
  const pinned = useRef(false);
  const phase = useRef<string | null>(null);

  const task = frame?.task ?? undefined;
  useEffect(() => {
    const element = scroll.current, previous = phase.current;
    phase.current = task?.status.phase ?? null;
    if (!element || !pinned.current) return;
    if (previous === "running" && task?.status.phase === "finished" && report.current) element.scrollTop = report.current.offsetTop - element.offsetTop;
    else element.scrollTop = element.scrollHeight;
  }, [frame, task]);

  const working = task && (task.status.phase === "queued" || (task.status.phase === "running" && task.status.activity !== "finalizing"));
  const blocked = !!pending || disconnected || !ready;
  const act = async (action: "cancel" | "steer") => {
    if (pending) return;
    setPending(action); setError(null);
    try {
      if (action === "cancel") await calls.invoke(CancelSubagent, { id }, { object: resource });
      else {
        const message = text;
        await calls.invoke(SteerSubagent, { id, message }, { object: resource });
        setText(current => current === message ? "" : current); pinned.current = true;
      }
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setPending(null); }
  };
  const steer = () => { if (text.trim() && !blocked) void act("steer"); };
  const instructions = task?.status.phase === "finished"
    && (task.output.activity.some(entry => entry.kind === "steer") || task.output.undelivered.length > 0);

  const cancelButton = working ? <Popover open={confirming} onOpenChange={setConfirming}>
    <IconButton label={i18n.text(messages.cancel)} disabled={blocked} asChild>
      <PopoverTrigger><Square /></PopoverTrigger>
    </IconButton>
    <PopoverContent align="end" className={styles.cancelPopover}>
      <PopoverDescription>{i18n.text(messages.cancelConfirm)}</PopoverDescription>
      <div className={styles.cancelPopoverActions}>
        <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>{i18n.text(messages.keepRunning)}</Button>
        <Button size="sm" variant="destructive" disabled={blocked}
          onClick={() => { setConfirming(false); void act("cancel"); }}>{i18n.text(messages.cancel)}</Button>
      </div>
    </PopoverContent>
  </Popover> : null;
  const headerMenu = task ? <DetailActionsMenu
    onCopyReference={() => referenceMarkdown(
      task.input.name ? `${id} · ${task.input.name}` : id,
      resourceUrl(resource.id, subagentTaskLocation(id)),
    )}
    onCopyAll={() => formatSubagentTaskMarkdown(task)}
    copyId={id}
    onOpenInIsland={allowOpenInIsland ? () => { void navigation.open(resource, subagentTaskLocation(id)); } : undefined}
  /> : null;
  const cancelAction = (headerMenu || cancelButton)
    ? <div className={styles.headerActions}>{headerMenu}{cancelButton}</div>
    : null;

  const body = <>
    <ScrollArea viewportRef={scroll} className={styles.detailScroll}
      viewportProps={{ onScroll: event => {
        const element = event.currentTarget;
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      } }}>
      <div className={styles.detailBody}>
        {disconnected && <Alert variant="destructive" className={styles.compactAlert}>
          <AlertDescription className={styles.disconnectedDescription}>
            {i18n.text(messages.disconnected)}
            <Button size="xs" variant="outline" onClick={onReconnect}>{i18n.text(messages.reconnect)}</Button>
          </AlertDescription>
        </Alert>}
        {frame?.error && <Alert className={styles.compactAlert}><AlertDescription>{i18n.text(messages.unavailable)}</AlertDescription></Alert>}
        {!frame && !disconnected && <div className={styles.loadingState}><Spinner className={shared.muted} /></div>}
        {task && <>
          <Section title={i18n.text(messages.task)}>
            <Markdown>{task.input.task}</Markdown>
            <TaskMeta task={task} connected={ready} />
          </Section>
          {task.input.context && <Disclosure open={backgroundOpen} onOpenChange={setBackgroundOpen}
            header={<span className="type-label">{i18n.text(messages.background)}</span>}>
            <Markdown>{task.input.context}</Markdown>
          </Disclosure>}
          {task.status.phase !== "finished" && (task.output.activity.length > 0 || (frame?.queued.length ?? 0) > 0)
            && <Section title={i18n.text(messages.process)}>
              <ActivityList entries={task.output.activity} queued={frame?.queued} />
            </Section>}
          {task.status.phase === "finished" && <Section ref={report} title={i18n.text(messages.report)}>
            <Outcome status={task.status} />
            {task.output.result ? <Markdown>{task.output.result}</Markdown> : <p className="type-caption">{i18n.text(messages.noReport)}</p>}
          </Section>}
          {instructions && <Section title={i18n.text(messages.steering)}>
            <InstructionList activity={task.output.activity} undelivered={task.output.undelivered} />
          </Section>}
        </>}
        {error && <p role="alert" className={cn("type-caption", styles.errorText)}>{error}</p>}
      </div>
    </ScrollArea>

    {working && <form className={styles.steerForm} onSubmit={event => { event.preventDefault(); steer(); }}>
      <InputGroup data-disabled={blocked ? "true" : undefined}>
        <InputGroupTextarea value={text} rows={1} aria-label={i18n.text(messages.steer)}
          placeholder={i18n.text(messages.instructions)} disabled={disconnected}
          className={styles.steerTextarea}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); steer(); }
          }} />
        <InputGroupAddon align="inline-end" className={styles.steerAddon}>
          <TooltipHint content={i18n.formatMessage(messages.send, { shortcut })}><InputGroupButton type="submit" size="icon-xs" disabled={blocked || !text.trim()}
            aria-label={i18n.text(messages.steer)}>
            {pending === "steer" ? <Spinner className={styles.spinnerSm} /> : <Send />}
          </InputGroupButton></TooltipHint>
        </InputGroupAddon>
      </InputGroup>
    </form>}
  </>;

  return container({ task, cancelAction, body });
}

function usePoolTaskFrame(
  id: string,
  resource: ResourceRef,
  openChannel: RendererResourceOpenContext["openChannel"],
  active = true,
) {
  const openChannelRef = useRef(openChannel);
  openChannelRef.current = openChannel;
  const [frame, setFrame] = useState<ProcessFrame | null>(null);
  const [status, setStatus] = useState<"pending" | "ready" | "disconnected">("pending");
  const disconnected = status === "disconnected";

  // Each task page is keyed by task identity. Retain its last frame, draft and reading
  // position during a presentation pause; a real disconnection still needs a manual retry.
  useEffect(() => {
    if (disconnected) return;
    if (!active) { setStatus("pending"); return; }
    const channel = openChannelRef.current(PoolChannel);
    let closed = false;
    const unsubscribe = channel.onMessage(value => {
      if (closed) return;
      setFrame(value);
      setStatus("ready");
    });
    void channel.closed.then(() => { if (!closed) setStatus("disconnected"); });
    try { channel.send({ id }); }
    catch { channel.close(); } // A failed open can return an already closed channel.
    return () => { closed = true; unsubscribe(); channel.close(); };
  }, [id, resource.id, resource.sessionId, active, disconnected]);

  return { frame, disconnected, reconnect: () => setStatus("pending"), ready: active && status === "ready" };
}

function TaskDetail({ id, back, focus }: { id: string; back(): void; focus: boolean }) {
  const object = useRendererResource(), i18n = useI18n();
  const presenting = useCardPresentationActive(), present = useIsPresent();
  const { frame, disconnected, reconnect, ready } = usePoolTaskFrame(id, object.ref, object.openChannel, presenting && present);

  return <TaskDetailView id={id} resource={object.ref} frame={frame} disconnected={disconnected} onReconnect={reconnect} ready={object.view.ready && ready} allowOpenInIsland
    container={({ task, cancelAction, body }) => {
      const name = task?.input.name;
      return <div className={cn("nodrag nopan", shared.fillColumn)}>
        <CardHeader page={{ title: name ?? id, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
          summary={<>{name !== undefined && <span className={shared.mono}>{id}</span>}{name !== undefined && task && " · "}{task?.input.role}</>}
          status={task ? { tone: stateTones[stateOf(task.status)], label: i18n.formatMessage(messages.state, { state: stateOf(task.status) }) } : undefined}
          actions={cancelAction} />
        {body}
      </div>;
    }} />;
}

export function SubagentTaskIsland({
  resource,
  id,
  openChannel,
}: {
  resource: ResourceRef;
  id: string;
  openChannel: RendererResourceOpenContext["openChannel"];
}) {
  const i18n = useI18n();
  const { frame, disconnected, reconnect, ready } = usePoolTaskFrame(id, resource, openChannel);

  return <SkillReferences>
    <TaskDetailView id={id} resource={resource} frame={frame} disconnected={disconnected} onReconnect={reconnect} ready={ready}
      container={({ task, cancelAction, body }) => {
        const title = task?.input.name ? `${id} · ${task.input.name}` : id;
        const description = task
          ? `${i18n.formatMessage(messages.state, { state: stateOf(task.status) })} · ${task.input.role}`
          : undefined;
        return <IslandPanel title={title} description={description} source={<ResourceSource resource={resource} />} action={cancelAction} layout="fill">
          {body}
        </IslandPanel>;
      }} />
  </SkillReferences>;
}

function activeSummary(i18n: ReturnType<typeof useI18n>, tasks: readonly TaskRow[]) {
  const running = tasks.filter(task => task.state === "running").length;
  const queued = tasks.filter(task => task.state === "queued").length;
  return running + queued > 0 ? i18n.formatMessage(messages.active, { running, queued }) : undefined;
}

/** Collapsed title bar: active work in the pool. */
export function PoolHeader({ data }: { data: { tasks: TaskRow[] } }) {
  return <CardHeader summary={activeSummary(useI18n(), data.tasks)} />;
}

export function PoolCard({ data }: { data: { tasks: TaskRow[] } }) {
  const object = useRendererResource(), i18n = useI18n();
  const retained = object.retained.get("asterism.builtin/subagent-selection", () => ({ id: null as string | null }));
  const [selected, setSelected] = useState(retained.id);
  /** Focus moves into the details only when the user opens them, not when a retained selection is restored. */
  const [opened, setOpened] = useState(false);
  const direction = useRef<1 | -1>(1);
  const select = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    retained.id = id; setSelected(id); setOpened(id !== null);
  };
  return <div className={cn("nodrag nopan", styles.poolCard)}>
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={selected ? `task:${selected}` : "list"} direction={direction.current}>
        {selected ? <TaskDetail id={selected} back={() => select(null)} focus={opened} /> : <>
          <CardHeader summary={activeSummary(i18n, data.tasks)} />
          {data.tasks.length ? <ItemGroup className={shared.fillY}><VirtualList data={data.tasks.toReversed()} viewportClassName={styles.taskListViewport}>{task =>
              <ListRow key={task.id} size="sm" title={<>
                {task.name !== undefined && <bdi className={shared.truncate}>{task.name}</bdi>}
                <span className={cn(styles.taskRowId, task.name !== undefined && "type-caption")}>{task.id}</span>
                <span className={cn("type-caption", shared.truncate)}>{task.role}</span>
              </>} tooltip={task.name === undefined ? task.task : `${task.name}\n${task.task}`} onOpen={() => select(task.id)}
                contentClassName={styles.taskRowContent}
                description={<span className={styles.taskRowDescription}>{task.task}</span>}
                trailing={<TaskStatus state={task.state} />} />}</VirtualList></ItemGroup>
            : <p className={cn("type-caption", styles.emptyPool)}>{i18n.text(messages.empty)}</p>}
        </>}
      </SlidePage>
    </AnimatePresence>
  </div>;
}
