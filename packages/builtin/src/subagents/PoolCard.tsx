import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence } from "motion/react";
import { VirtualList } from "@asterism-app/ui/ui/virtual-list";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { CircleSlash, Send, Square } from "lucide-react";
import { CardHeader, IslandPanel, useI18n, useRendererCalls, useRendererObject, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { referenceMarkdown, resourceUrl, type ResourceRef } from "@asterism-app/sdk/contracts";
import { cn } from "@asterism-app/ui/utils";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Alert, AlertDescription, AlertTitle } from "@asterism-app/ui/ui/alert";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@asterism-app/ui/ui/input-group";
import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { ItemGroup } from "@asterism-app/ui/ui/item";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { StatusIcon } from "@asterism-app/ui/ui/status";
import { Markdown } from "@asterism-app/ui/markdown";
import { ResourceSource } from "@asterism-app/ui/reference-chip";
import { Disclosure } from "../agent/conversation/Disclosure";
import { SlidePage } from "../shared/slide-page";
import { SkillReferences } from "../skills/references";
import { subagentMessages as messages } from "../messages/subagents";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import { PoolChannel, CancelSubagent, SteerSubagent, subagentTaskLocation, type FinishedStatus, type TaskSnapshot, type TaskSummary, type ProcessFrame } from "./contract";
import { formatSubagentTaskMarkdown } from "./format";
import { ActivityList, InstructionList } from "./ActivityTail";
import { TaskStatus, Usage, stateOf, stateTones } from "./task-parts";

const shortcut = "⌘ / Ctrl + Enter";

/** Model, usage, and submitter; elapsed time counts while the task is executing. */
function TaskMeta({ task }: { task: TaskSnapshot }) {
  const i18n = useI18n();
  const from = i18n.formatMessage(messages.submittedBy, { title: task.input.submittedBy.title });
  if (task.status.phase === "queued") return <p className="type-caption">{from}</p>;
  const live = task.status.phase === "running" && task.status.activity !== "finalizing";
  return <Usage usage={task.output.usage} live={live} extra={[from]} />;
}

/** Why a task did not succeed, shown before its report. */
function Outcome({ status }: { status: FinishedStatus }) {
  const i18n = useI18n();
  if (status.outcome === "succeeded") return null;
  const tone = stateTones[status.outcome];
  return <Alert role="status" variant={status.outcome === "failed" ? "destructive" : "default"}
    className={cn("px-3 py-2", status.outcome === "partial" && "[&>svg]:text-warning")}>
    <StatusIcon tone={tone} icon={status.outcome === "cancelled" ? CircleSlash : undefined} />
    <AlertTitle>{i18n.formatMessage(messages.state, { state: status.outcome })}</AlertTitle>
    {status.message && <AlertDescription className="break-words">{status.message}</AlertDescription>}
  </Alert>;
}

function Section({ title, children, ref }: { title: string; children: ReactNode; ref?: Ref<HTMLElement> }) {
  return <section ref={ref} className="flex min-w-0 flex-col gap-2"><h3 className="type-label">{title}</h3>{children}</section>;
}

function TaskDetailView({ id, resource, frame, disconnected, onReconnect, ready = true, allowOpenInIsland = false, container }: {
  id: string;
  resource: ResourceRef;
  frame: ProcessFrame | null;
  disconnected: boolean;
  onReconnect?: () => void;
  ready?: boolean;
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
    <PopoverContent align="end" className="flex w-64 flex-col gap-3 p-3 text-sm">
      <PopoverDescription>{i18n.text(messages.cancelConfirm)}</PopoverDescription>
      <div className="flex justify-end gap-2">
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
    ? <div className="flex items-center gap-0.5">{headerMenu}{cancelButton}</div>
    : null;

  const body = <>
    <ScrollArea viewportRef={scroll} className="relative min-h-0 min-w-0 flex-1"
      viewportProps={{ onScroll: event => {
        const element = event.currentTarget;
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      } }}>
      <div className="flex min-w-0 flex-col gap-4 p-3">
        {disconnected && onReconnect && <Alert variant="destructive" className="px-3 py-2">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            {i18n.text(messages.disconnected)}
            <Button size="xs" variant="outline" onClick={onReconnect}>{i18n.text(messages.reconnect)}</Button>
          </AlertDescription>
        </Alert>}
        {frame?.error && <Alert className="px-3 py-2"><AlertDescription>{i18n.text(messages.unavailable)}</AlertDescription></Alert>}
        {!frame && !disconnected && <div className="flex justify-center py-6"><Spinner className="text-muted-foreground" /></div>}
        {task && <>
          <Section title={i18n.text(messages.task)}>
            <Markdown>{task.input.task}</Markdown>
            <TaskMeta task={task} />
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
        {error && <p role="alert" className="type-caption text-destructive break-words">{error}</p>}
      </div>
    </ScrollArea>

    {working && <form className="border-t p-2" onSubmit={event => { event.preventDefault(); steer(); }}>
      <InputGroup data-disabled={blocked ? "true" : undefined}>
        <InputGroupTextarea value={text} rows={1} aria-label={i18n.text(messages.steer)}
          placeholder={i18n.text(messages.instructions)} disabled={disconnected}
          className="max-h-32 min-h-0 py-2 text-xs md:text-xs"
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); steer(); }
          }} />
        <InputGroupAddon align="inline-end" className="self-end">
          <TooltipHint content={i18n.formatMessage(messages.send, { shortcut })}><InputGroupButton type="submit" size="icon-xs" disabled={blocked || !text.trim()}
            aria-label={i18n.text(messages.steer)}>
            {pending === "steer" ? <Spinner className="size-3.5" /> : <Send />}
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
) {
  const openChannelRef = useRef(openChannel);
  openChannelRef.current = openChannel;
  const [frame, setFrame] = useState<ProcessFrame | null>(null);
  const [connection, setConnection] = useState(0);
  const [disconnected, setDisconnected] = useState(false);

  useEffect(() => {
    setFrame(null);
    setDisconnected(false);
    const channel = openChannelRef.current(PoolChannel);
    let active = true;
    const unsubscribe = channel.onMessage(value => { if (active) setFrame(value); });
    channel.send({ id });
    void channel.closed.then(() => { if (active) setDisconnected(true); });
    return () => { active = false; unsubscribe(); channel.close(); };
  }, [id, resource.id, resource.sessionId, connection]);

  const reconnect = () => { setDisconnected(false); setConnection(value => value + 1); };
  return { frame, disconnected, reconnect };
}

function TaskDetail({ id, back, focus }: { id: string; back(): void; focus: boolean }) {
  const object = useRendererObject(), i18n = useI18n();
  const { frame, disconnected, reconnect } = usePoolTaskFrame(id, object.ref, object.openChannel);

  return <TaskDetailView id={id} resource={object.ref} frame={frame} disconnected={disconnected} onReconnect={reconnect} ready={object.view.ready} allowOpenInIsland
    container={({ task, cancelAction, body }) => {
      const name = task?.input.name;
      return <div className="nodrag nopan flex min-h-0 flex-1 flex-col">
        <CardHeader page={{ title: name ?? id, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
          summary={<>{name !== undefined && <span className="font-mono">{id}</span>}{name !== undefined && task && " · "}{task?.input.role}</>}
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
  const { frame, disconnected, reconnect } = usePoolTaskFrame(id, resource, openChannel);

  return <SkillReferences>
    <TaskDetailView id={id} resource={resource} frame={frame} disconnected={disconnected} onReconnect={reconnect}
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

function activeSummary(i18n: ReturnType<typeof useI18n>, tasks: readonly TaskSummary[]) {
  const running = tasks.filter(task => task.status.phase === "running").length;
  const queued = tasks.filter(task => task.status.phase === "queued").length;
  return running + queued > 0 ? i18n.formatMessage(messages.active, { running, queued }) : undefined;
}

/** Collapsed title bar: active work in the pool. */
export function PoolHeader({ data }: { data: { tasks: TaskSummary[] } }) {
  return <CardHeader summary={activeSummary(useI18n(), data.tasks)} />;
}

export function PoolCard({ data }: { data: { tasks: TaskSummary[] } }) {
  const object = useRendererObject(), i18n = useI18n();
  const retained = object.retained.get("asterism.builtin/subagent-selection", () => ({ id: null as string | null }));
  const [selected, setSelected] = useState(retained.id);
  /** Focus moves into the details only when the user opens them, not when a retained selection is restored. */
  const [opened, setOpened] = useState(false);
  const direction = useRef<1 | -1>(1);
  const select = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    retained.id = id; setSelected(id); setOpened(id !== null);
  };
  return <div className="nodrag nopan relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={selected ? `task:${selected}` : "list"} direction={direction.current}>
        {selected ? <TaskDetail id={selected} back={() => select(null)} focus={opened} /> : <>
          <CardHeader summary={activeSummary(i18n, data.tasks)} />
          {data.tasks.length ? <ItemGroup className="min-h-0 flex-1"><VirtualList data={data.tasks.toReversed()} viewportClassName="p-1">{task =>
              <ListRow key={task.id} title={<>
                {task.name !== undefined && <bdi className="min-w-0 truncate">{task.name}</bdi>}
                <span className={cn("min-w-0 shrink-0", task.name !== undefined && "type-caption")}>{task.id}</span>
                <span className="min-w-0 truncate type-caption">{task.role}</span>
              </>} tooltip={task.name === undefined ? task.task : `${task.name}\n${task.task}`} onOpen={() => select(task.id)}
                className="[--list-row-gap:--spacing(2)] [--list-row-x:--spacing(3)] [--list-row-y:--spacing(1.5)] [&_[data-slot=item-title]]:text-xs [&_[data-slot=item-description]]:text-xs [&_[data-slot=item-description]]:leading-snug"
                contentClassName="gap-0.5"
                description={<span className="block truncate">{task.task}</span>}
                trailing={<TaskStatus status={task.status} />} />}</VirtualList></ItemGroup>
            : <p className="type-caption p-3">{i18n.text(messages.empty)}</p>}
        </>}
      </SlidePage>
    </AnimatePresence>
  </div>;
}
