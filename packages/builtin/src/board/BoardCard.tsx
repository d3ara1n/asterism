import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle, ArrowRight, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Columns3, Eye, FolderKanban, Layers, ListFilter, Paperclip, PenLine, Play, Plus, RotateCcw, Rows3, X,
} from "lucide-react";
import { CardHeader, useI18n, useRendererCalls, useRendererObject } from "@asterism-app/sdk/renderer";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Badge } from "@asterism-app/ui/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import { toast } from "sonner";
import { boardMessages as messages } from "../messages/board";
import { SlidePage } from "../shared/slide-page";
import { notifyResourceChange } from "../shared/resource-sync";
import { ReadBoardState, type BoardCardData, type BoardFullView } from "./contract";
import {
  buildBlocksMap, buildTaskMap, deriveTaskState,
  type BoardGroup, type BoardState, type BoardStatus, type BoardTask, type BoardTaskDerived,
} from "./model";
import { GroupsDialog, NewTaskDialog } from "./BoardDialogs";
import { TaskDetail } from "./TaskDetail";
import { actorDisplayName, BoardStatusIcon, SegmentedPipelineBar, statusLabels, useBoardMutation } from "./ui";

type QuickFilter = "all" | "ready" | "blocked" | "review";
type PipelineStage = "todo" | "in_progress" | "review" | "done";
const WIDE_BREAKPOINT = 720;

interface RetainedBoardView {
  selectedTaskId: string | null;
  quickFilter: QuickFilter;
  groupFilter: string; // "__all__" | "__ungrouped__" | groupId
  swimlanes: boolean;
  todoCollapsed: boolean;
  doneCollapsed: boolean;
  showCancelled: boolean;
  narrowTodoOpen: boolean;
  narrowDoneOpen: boolean;
}

function defaultRetained(): RetainedBoardView {
  return {
    selectedTaskId: null,
    quickFilter: "all",
    groupFilter: "__all__",
    swimlanes: false,
    todoCollapsed: false,
    doneCollapsed: false,
    showCancelled: false,
    narrowTodoOpen: false,
    narrowDoneOpen: false,
  };
}

function boardSummaryText(i18n: ReturnType<typeof useI18n>, counts: BoardCardData["counts"]): string {
  const parts: string[] = [];
  if (counts.total > 0) {
    parts.push(i18n.formatMessage(messages.doneRatio, { done: counts.done, total: counts.total - counts.cancelled }));
  }
  if (counts.in_progress > 0) parts.push(i18n.formatMessage(messages.activeCount, { count: counts.in_progress }));
  if (counts.review > 0) parts.push(i18n.formatMessage(messages.reviewCount, { count: counts.review }));
  if (counts.blocked > 0) parts.push(i18n.formatMessage(messages.blockedCount, { count: counts.blocked }));
  return parts.join(" · ") || i18n.formatMessage(messages.taskCount, { count: 0 });
}

export function BoardHeader({ data }: { data: BoardCardData }) {
  const i18n = useI18n();
  const status = data.counts.review > 0
    ? { tone: "warning" as const, label: i18n.formatMessage(messages.reviewCount, { count: data.counts.review }), still: true }
    : data.counts.in_progress > 0
      ? { tone: "progress" as const, label: i18n.formatMessage(messages.activeCount, { count: data.counts.in_progress }), still: true }
      : undefined;
  return <CardHeader status={status} summary={boardSummaryText(i18n, data.counts)} />;
}

interface TopologyHighlight {
  hoveredId: string | null;
  upstreamIds: ReadonlySet<string>;
  downstreamIds: ReadonlySet<string>;
}

function PipelineTaskCard({
  task,
  derived,
  groupTitle,
  topology,
  compact,
  onHover,
  onOpen,
  onTransition,
}: {
  task: BoardTask;
  derived: BoardTaskDerived;
  groupTitle: string | null;
  topology: TopologyHighlight;
  compact?: boolean;
  onHover(id: string | null): void;
  onOpen(id: string): void;
  onTransition(id: string, status: BoardStatus): void;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion();

  const isHovered = topology.hoveredId === task.id;
  const isUpstream = topology.upstreamIds.has(task.id);
  const isDownstream = topology.downstreamIds.has(task.id);
  const dimmed = topology.hoveredId !== null && !isHovered && !isUpstream && !isDownstream;

  const nextAction: { label: string; icon: React.ReactNode; status: BoardStatus } | null =
    task.status === "todo" && derived.isReady
      ? { label: i18n.text(messages.startTask), icon: <Play className="size-3" />, status: "in_progress" }
      : task.status === "in_progress"
        ? { label: i18n.text(messages.submitReview), icon: <Eye className="size-3" />, status: "review" }
        : task.status === "review"
          ? { label: i18n.text(messages.approveDone), icon: <CheckCircle2 className="size-3" />, status: "done" }
          : null;

  const ownerLabel = task.owner ? actorDisplayName(i18n, task.owner) : null;
  const reviewerLabel = task.reviewer ? actorDisplayName(i18n, task.reviewer) : null;

  return <motion.div
    layout={reducedMotion ? false : "position"}
    transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
    draggable
    onDragStart={event => {
      const dragEvent = event as unknown as React.DragEvent<HTMLDivElement>;
      dragEvent.dataTransfer?.setData("text/x-asterism-board-task", task.id);
      if (dragEvent.dataTransfer) dragEvent.dataTransfer.effectAllowed = "move";
    }}
    onMouseEnter={() => onHover(task.id)}
    onMouseLeave={() => onHover(null)}
    className={cn(
      "group/task relative rounded-lg border bg-card transition-all duration-150",
      compact ? "p-2" : "p-2.5",
      task.status === "review" && "border-warning/40 bg-warning/[0.03]",
      task.status === "in_progress" && "border-primary/35 shadow-[0_1px_2px_rgba(0,0,0,0.04)]",
      task.status === "done" && "opacity-80 hover:opacity-100",
      task.status === "cancelled" && "opacity-60",
      isUpstream && "ring-2 ring-warning/70",
      isDownstream && "ring-2 ring-primary/70",
      dimmed && "opacity-40",
    )}
  >
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className="flex w-full min-w-0 flex-col gap-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* Top line: ID + topology pill + refine round + group */}
      <div className="flex items-center gap-1.5">
        <BoardStatusIcon status={task.status} blocked={derived.isBlocked} className="size-3.5" />
        <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
        {task.revision > 0 && task.status !== "done" && (
          <Badge variant="outline" className="h-4 gap-0.5 border-warning/45 bg-warning/10 px-1 font-mono text-[10px] text-warning">
            <RotateCcw className="size-2.5" aria-hidden />
            {i18n.formatMessage(messages.refineBadge, { revision: task.revision })}
          </Badge>
        )}
        {isUpstream && (
          <Badge variant="outline" className="h-4 border-warning/50 bg-warning/10 px-1 text-[10px] text-warning">
            ← {i18n.text(messages.prerequisiteTag)}
          </Badge>
        )}
        {isDownstream && (
          <Badge variant="outline" className="h-4 border-primary/50 bg-primary/10 px-1 text-[10px] text-primary-text">
            → {i18n.text(messages.unblocksTag)}
          </Badge>
        )}
        {groupTitle && (
          <span className="ms-auto max-w-24 truncate rounded bg-secondary px-1.5 py-0.5 text-[10px] text-secondary-foreground">
            {groupTitle}
          </span>
        )}
      </div>

      {/* Title */}
      <p className={cn(
        "line-clamp-2 text-xs font-medium leading-snug break-words",
        (task.status === "done" || task.status === "cancelled") && "text-muted-foreground line-through",
      )}>
        {task.title}
      </p>

      {/* Refine feedback preview on active cards */}
      {task.status === "in_progress" && task.reviewNote && (
        <p className="line-clamp-1 rounded bg-warning/10 px-1.5 py-0.5 text-[11px] text-warning">
          ↳ {task.reviewNote}
        </p>
      )}

      {/* External blocker preview */}
      {task.blocker && task.status !== "done" && task.status !== "cancelled" && (
        <p className="flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive">
          <AlertTriangle className="size-3 shrink-0" aria-hidden />
          <span className="line-clamp-1">{task.blocker}</span>
        </p>
      )}

      {/* Waiting dependency chip */}
      {derived.isDependencyBlocked && task.status === "todo" && (
        <p className="type-caption line-clamp-1 font-mono text-[10px] text-muted-foreground">
          {i18n.formatMessage(messages.blockedByLabel, { ids: task.blockedBy.join(", ") })}
        </p>
      )}

      {/* Footer: owner / reviewer / deliverable indicator */}
      {(ownerLabel || reviewerLabel || task.outcome) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5 text-[11px] text-muted-foreground">
          {ownerLabel && (
            <span className="inline-flex max-w-28 items-center gap-1 truncate">
              <span className="size-1.5 shrink-0 rounded-full bg-primary/70" aria-hidden />
              <span className="truncate">{ownerLabel}</span>
            </span>
          )}
          {reviewerLabel && (
            <span className="inline-flex max-w-28 items-center gap-0.5 truncate">
              <ArrowRight className="size-2.5 shrink-0 opacity-60" aria-hidden />
              <span className="truncate">{reviewerLabel}</span>
            </span>
          )}
          {task.outcome && (
            <span className="ms-auto inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
              <Paperclip className="size-2.5" aria-hidden />
            </span>
          )}
        </div>
      )}
    </button>

    {/* Hover quick-advance action */}
    {nextAction && (
      <div className="absolute top-1.5 right-1.5 opacity-0 transition-opacity duration-150 group-hover/task:opacity-100 group-has-[:focus-visible]/task:opacity-100">
        <TooltipHint content={nextAction.label}>
          <button
            type="button"
            aria-label={nextAction.label}
            onClick={event => {
              event.stopPropagation();
              onTransition(task.id, nextAction.status);
            }}
            className="inline-flex size-6 items-center justify-center rounded-md border bg-background/95 text-foreground shadow-xs transition-colors hover:bg-accent"
          >
            {nextAction.icon}
          </button>
        </TooltipHint>
      </div>
    )}
  </motion.div>;
}

function CollapsedRail({
  side,
  title,
  count,
  badgeText,
  onExpand,
  onDropTask,
}: {
  side: "left" | "right";
  title: string;
  count: number;
  badgeText?: string;
  onExpand(): void;
  onDropTask(taskId: string): void;
}) {
  const i18n = useI18n();
  const [dragOver, setDragOver] = useState(false);

  return <TooltipHint content={i18n.text(messages.expandColumn)}>
    <button
      type="button"
      onClick={onExpand}
      onDragOver={event => { event.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={event => {
        event.preventDefault();
        setDragOver(false);
        const taskId = event.dataTransfer.getData("text/x-asterism-board-task");
        if (taskId) onDropTask(taskId);
      }}
      className={cn(
        "flex w-9 shrink-0 flex-col items-center gap-2 rounded-lg border bg-muted/35 py-2.5 text-muted-foreground transition-colors hover:bg-muted/65 hover:text-foreground",
        dragOver && "border-dashed border-primary bg-primary/10 text-primary-text",
      )}
    >
      {side === "left" ? <ChevronRight className="size-3.5 shrink-0" /> : <ChevronLeft className="size-3.5 shrink-0" />}
      <span className="rounded-full bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-foreground">
        {count}
      </span>
      <span className="text-[11px] font-medium tracking-wide [writing-mode:vertical-rl]">
        {title}
      </span>
      {badgeText && (
        <span className="mt-auto rounded bg-primary/15 px-1 py-1 text-[9px] font-medium text-primary-text [writing-mode:vertical-rl]">
          {badgeText}
        </span>
      )}
    </button>
  </TooltipHint>;
}

function StageColumn({
  stage,
  title,
  count,
  subtitle,
  emphasis,
  collapsible,
  onCollapse,
  onDropTask,
  onAddTask,
  children,
}: {
  stage: PipelineStage;
  title: string;
  count: number;
  subtitle?: string;
  emphasis: "cold" | "active" | "review";
  collapsible?: "left" | "right";
  onCollapse?(): void;
  onDropTask(taskId: string, status: PipelineStage): void;
  onAddTask?(): void;
  children: React.ReactNode;
}) {
  const i18n = useI18n();
  const [dragOver, setDragOver] = useState(false);

  return <div
    onDragOver={event => { event.preventDefault(); setDragOver(true); }}
    onDragLeave={() => setDragOver(false)}
    onDrop={event => {
      event.preventDefault();
      setDragOver(false);
      const taskId = event.dataTransfer.getData("text/x-asterism-board-task");
      if (taskId) onDropTask(taskId, stage);
    }}
    className={cn(
      "flex min-h-0 flex-col rounded-lg border transition-colors",
      emphasis === "cold" && "w-[216px] shrink-0 bg-muted/25 xl:w-[238px]",
      emphasis === "active" && "min-w-[200px] flex-1 border-primary/25 bg-muted/35",
      emphasis === "review" && "min-w-[200px] flex-1 border-warning/30 bg-warning/[0.025]",
      dragOver && "border-dashed border-primary bg-primary/5",
    )}
  >
    <div className="flex items-center gap-1.5 border-b px-2.5 py-2">
      <BoardStatusIcon status={stage} />
      <span className="type-label truncate">{title}</span>
      <span className="rounded-full bg-background/80 px-1.5 py-0.25 font-mono text-[10px] tabular-nums text-muted-foreground">
        {count}
      </span>
      {subtitle && <span className="type-caption truncate text-primary-text">{subtitle}</span>}
      <div className="ms-auto flex items-center gap-0.5">
        {onAddTask && (
          <IconButton size="icon-xs" label={i18n.text(messages.newTask)} onClick={onAddTask}>
            <Plus />
          </IconButton>
        )}
        {collapsible && onCollapse && (
          <IconButton size="icon-xs" label={i18n.text(messages.collapseColumn)} onClick={onCollapse}>
            {collapsible === "left" ? <ChevronLeft /> : <ChevronRight />}
          </IconButton>
        )}
      </div>
    </div>
    <ScrollArea className="min-h-0 flex-1">
      <div className="space-y-2 p-2">{children}</div>
    </ScrollArea>
  </div>;
}

function NarrowDrawer({
  title,
  count,
  meta,
  open,
  onToggle,
  children,
}: {
  title: string;
  count: number;
  meta?: string;
  open: boolean;
  onToggle(): void;
  children: React.ReactNode;
}) {
  return <div className="rounded-lg border bg-muted/25">
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50"
    >
      {open ? <ChevronDown className="size-3.5 text-muted-foreground" /> : <ChevronRight className="size-3.5 text-muted-foreground" />}
      <span className="type-label">{title}</span>
      <span className="rounded-full bg-background/80 px-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">{count}</span>
      {meta && <span className="type-caption ms-auto truncate text-muted-foreground">{meta}</span>}
    </button>
    {open && <div className="space-y-1.5 border-t p-2">{children}</div>}
  </div>;
}

function BoardMainPage({
  full,
  retained,
  onChangeRetained,
  onOpenTask,
}: {
  full: BoardFullView;
  retained: RetainedBoardView;
  onChangeRetained(patch: Partial<RetainedBoardView>): void;
  onOpenTask(id: string): void;
}) {
  const i18n = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(full.state.goal ?? "");
  const [newTaskStatus, setNewTaskStatus] = useState<BoardStatus | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  const { run, pending } = useBoardMutation(message => { toast.error(message); });

  useEffect(() => {
    if (!editingGoal) setGoalDraft(full.state.goal ?? "");
  }, [full.state.goal, editingGoal]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const state: BoardState = full.state;
  const taskMap = useMemo(() => buildTaskMap(state.tasks), [state.tasks]);
  const blocksMap = useMemo(() => buildBlocksMap(state.tasks), [state.tasks]);
  const groupById = useMemo(() => new Map<string, BoardGroup>(state.groups.map(g => [g.id, g])), [state.groups]);

  const derivedById = useMemo(() => {
    const map = new Map<string, BoardTaskDerived>();
    for (const task of state.tasks) map.set(task.id, deriveTaskState(task, taskMap, blocksMap));
    return map;
  }, [state.tasks, taskMap, blocksMap]);

  const topology = useMemo<TopologyHighlight>(() => {
    if (!hoveredTaskId) return { hoveredId: null, upstreamIds: new Set(), downstreamIds: new Set() };
    const hovered = taskMap.get(hoveredTaskId);
    return {
      hoveredId: hoveredTaskId,
      upstreamIds: new Set(hovered?.blockedBy ?? []),
      downstreamIds: new Set(blocksMap.get(hoveredTaskId) ?? []),
    };
  }, [hoveredTaskId, taskMap, blocksMap]);

  const filteredTasks = useMemo(() => {
    return state.tasks.filter(task => {
      if (retained.groupFilter === "__ungrouped__" && task.groupId !== null) return false;
      if (retained.groupFilter !== "__all__" && retained.groupFilter !== "__ungrouped__" && task.groupId !== retained.groupFilter) {
        return false;
      }
      const derived = derivedById.get(task.id)!;
      if (retained.quickFilter === "ready" && !derived.isReady) return false;
      if (retained.quickFilter === "blocked" && (!derived.isBlocked || task.status === "done" || task.status === "cancelled")) return false;
      if (retained.quickFilter === "review" && task.status !== "review") return false;
      return true;
    });
  }, [state.tasks, retained.groupFilter, retained.quickFilter, derivedById]);

  const todoTasks = useMemo(() => filteredTasks.filter(t => t.status === "todo"), [filteredTasks]);
  const readyTodos = useMemo(() => todoTasks.filter(t => derivedById.get(t.id)!.isReady), [todoTasks, derivedById]);
  const waitingTodos = useMemo(() => todoTasks.filter(t => !derivedById.get(t.id)!.isReady), [todoTasks, derivedById]);
  const inProgressTasks = useMemo(() => filteredTasks.filter(t => t.status === "in_progress"), [filteredTasks]);
  const reviewTasks = useMemo(() => filteredTasks.filter(t => t.status === "review"), [filteredTasks]);
  const doneTasks = useMemo(() => filteredTasks.filter(t => t.status === "done"), [filteredTasks]);
  const cancelledTasks = useMemo(() => filteredTasks.filter(t => t.status === "cancelled"), [filteredTasks]);

  const isWide = width >= WIDE_BREAKPOINT;

  const transitionTask = (id: string, status: BoardStatus) => {
    const existing = taskMap.get(id);
    if (!existing || existing.status === status) return;
    void run({ action: "update_task", id, patch: { status } });
  };

  const saveGoal = async () => {
    const ok = await run({ action: "set_goal", goal: goalDraft.trim() || null });
    if (ok) setEditingGoal(false);
  };

  const renderCard = (task: BoardTask, compact = false, showGroup = true) => (
    <PipelineTaskCard
      key={task.id}
      task={task}
      derived={derivedById.get(task.id)!}
      groupTitle={showGroup && task.groupId ? (groupById.get(task.groupId)?.title ?? task.groupId) : null}
      topology={topology}
      compact={compact}
      onHover={setHoveredTaskId}
      onOpen={onOpenTask}
      onTransition={transitionTask}
    />
  );

  const swimlaneRows = useMemo(() => {
    if (!retained.swimlanes || state.groups.length === 0) return [];
    const lanes: { id: string; title: string; tasks: BoardTask[] }[] = state.groups.map(group => ({
      id: group.id,
      title: `${group.id} · ${group.title}`,
      tasks: filteredTasks.filter(task => task.groupId === group.id),
    }));
    const ungrouped = filteredTasks.filter(task => task.groupId === null);
    if (ungrouped.length) {
      lanes.push({ id: "__ungrouped__", title: i18n.text(messages.ungrouped), tasks: ungrouped });
    }
    return lanes;
  }, [retained.swimlanes, state.groups, filteredTasks, i18n]);

  const activeFilterCount = (retained.quickFilter !== "all" ? 1 : 0) + (retained.groupFilter !== "__all__" ? 1 : 0);

  const headerStatus = full.counts.review > 0
    ? { tone: "warning" as const, label: i18n.formatMessage(messages.reviewCount, { count: full.counts.review }), still: true }
    : full.counts.in_progress > 0
      ? { tone: "progress" as const, label: i18n.formatMessage(messages.activeCount, { count: full.counts.in_progress }), still: true }
      : undefined;

  return <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
    <CardHeader
      status={headerStatus}
      summary={boardSummaryText(i18n, full.counts)}
      actions={<>
        <DropdownMenu>
          <IconButton label={i18n.text(messages.filter)} asChild>
            <DropdownMenuTrigger className={cn(activeFilterCount > 0 && "text-primary-text")}>
              <ListFilter />
            </DropdownMenuTrigger>
          </IconButton>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{i18n.text(messages.filter)}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={retained.quickFilter}
              onValueChange={val => onChangeRetained({ quickFilter: val as QuickFilter })}>
              <DropdownMenuRadioItem value="all">{i18n.text(messages.filterAll)}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="ready">
                {i18n.text(messages.filterReady)}
                <span className="ms-auto tabular-nums text-muted-foreground">{full.counts.ready}</span>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="review">
                {i18n.text(messages.filterReview)}
                <span className="ms-auto tabular-nums text-muted-foreground">{full.counts.review}</span>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="blocked">
                {i18n.text(messages.filterBlocked)}
                <span className="ms-auto tabular-nums text-muted-foreground">{full.counts.blocked}</span>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            {state.groups.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{i18n.text(messages.fieldGroup)}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={retained.groupFilter}
                  onValueChange={val => onChangeRetained({ groupFilter: val })}>
                  <DropdownMenuRadioItem value="__all__">{i18n.text(messages.allGroups)}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="__ungrouped__">{i18n.text(messages.ungrouped)}</DropdownMenuRadioItem>
                  {state.groups.map(group => (
                    <DropdownMenuRadioItem key={group.id} value={group.id}>
                      <span className="truncate">{group.id} · {group.title}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {isWide && state.groups.length > 0 && (
          <IconButton
            label={i18n.text(messages.swimlanes)}
            onClick={() => onChangeRetained({ swimlanes: !retained.swimlanes })}
            className={cn(retained.swimlanes && "bg-selected text-foreground")}
          >
            {retained.swimlanes ? <Columns3 /> : <Rows3 />}
          </IconButton>
        )}

        <IconButton label={i18n.text(messages.manageGroups)} onClick={() => setGroupsOpen(true)}>
          <Layers />
        </IconButton>

        <IconButton label={i18n.text(messages.newTask)} onClick={() => setNewTaskStatus("todo")}>
          <Plus />
        </IconButton>
      </>}
    />

    {/* Goal banner + pipeline progress bar */}
    <div className="space-y-1.5 border-b px-3 py-2">
      {editingGoal ? (
        <form className="flex items-center gap-1" onSubmit={event => { event.preventDefault(); void saveGoal(); }}>
          <Input autoFocus value={goalDraft} onChange={event => setGoalDraft(event.target.value)}
            placeholder={i18n.text(messages.goalPlaceholder)} disabled={pending} className="h-7 flex-1 text-xs"
            onKeyDown={event => { if (event.key === "Escape") { setEditingGoal(false); setGoalDraft(state.goal ?? ""); } }} />
          <IconButton type="submit" size="icon-xs" label={i18n.text(messages.save)} disabled={pending}>
            {pending ? <Spinner className="size-3" /> : <Check />}
          </IconButton>
          <IconButton type="button" size="icon-xs" label={i18n.text(messages.back)} disabled={pending}
            onClick={() => { setEditingGoal(false); setGoalDraft(state.goal ?? ""); }}>
            <X />
          </IconButton>
        </form>
      ) : (
        <div className="flex items-center gap-1.5">
          <p className={cn("type-caption min-w-0 flex-1 truncate", state.goal ? "text-foreground" : "text-muted-foreground")}>
            {state.goal ?? i18n.text(messages.goalEmpty)}
          </p>
          <IconButton size="icon-xs" label={i18n.text(messages.editGoal)} onClick={() => setEditingGoal(true)}>
            <PenLine />
          </IconButton>
        </div>
      )}
      <SegmentedPipelineBar counts={full.counts} />
    </div>

    {/* Main body */}
    {state.tasks.length === 0 ? (
      <EmptyState className="flex-1 p-6" icon={<FolderKanban />} label={i18n.text(messages.emptyBoard)} />
    ) : isWide ? (
      retained.swimlanes && swimlaneRows.length > 0 ? (
        /* Swimlane mode: Space topology (Group rows) x Pipeline stages (Columns) */
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-3 p-2.5">
            {swimlaneRows.map(lane => {
              const byStage = (stage: PipelineStage) => lane.tasks.filter(task => task.status === stage);
              const doneInLane = lane.tasks.filter(t => t.status === "done").length;
              return (
                <div key={lane.id} className="overflow-hidden rounded-lg border bg-muted/20">
                  <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5">
                    <span className="type-label">{lane.title}</span>
                    <span className="type-caption tabular-nums text-muted-foreground">
                      {doneInLane}/{lane.tasks.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 p-2">
                    {(["todo", "in_progress", "review", "done"] as const).map(stage => {
                      const items = byStage(stage);
                      return (
                        <div key={stage}
                          onDragOver={event => event.preventDefault()}
                          onDrop={event => {
                            event.preventDefault();
                            const taskId = event.dataTransfer.getData("text/x-asterism-board-task");
                            if (taskId) transitionTask(taskId, stage);
                          }}
                          className={cn(
                            "min-h-16 space-y-1.5 rounded-md border p-1.5",
                            stage === "in_progress" ? "border-primary/25 bg-card/60"
                              : stage === "review" ? "border-warning/30 bg-warning/[0.02]"
                                : "border-border/60 bg-background/40",
                          )}>
                          <div className="flex items-center gap-1 px-0.5 text-[10px] text-muted-foreground">
                            <BoardStatusIcon status={stage} className="size-3" />
                            <span>{i18n.text(statusLabels[stage])}</span>
                            <span className="ms-auto font-mono tabular-nums">{items.length}</span>
                          </div>
                          {items.map(task => renderCard(task, true, false))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      ) : (
        /* Weighted 4-column Pipeline Kanban with collapsible cold rails */
        <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
          {/* Entry Rail: Todo */}
          {retained.todoCollapsed ? (
            <CollapsedRail
              side="left"
              title={i18n.text(messages.statusTodo)}
              count={todoTasks.length}
              badgeText={readyTodos.length > 0 ? i18n.formatMessage(messages.readyCount, { count: readyTodos.length }) : undefined}
              onExpand={() => onChangeRetained({ todoCollapsed: false })}
              onDropTask={taskId => transitionTask(taskId, "todo")}
            />
          ) : (
            <StageColumn
              stage="todo"
              title={i18n.text(messages.statusTodo)}
              count={todoTasks.length}
              subtitle={readyTodos.length > 0 ? i18n.formatMessage(messages.readyCount, { count: readyTodos.length }) : undefined}
              emphasis="cold"
              collapsible="left"
              onCollapse={() => onChangeRetained({ todoCollapsed: true })}
              onDropTask={transitionTask}
              onAddTask={() => setNewTaskStatus("todo")}
            >
              {todoTasks.length === 0 ? (
                <p className="type-caption py-4 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
              ) : (
                <>
                  {readyTodos.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="type-caption px-0.5 font-medium text-primary-text">
                        {i18n.text(messages.readySection)} · {readyTodos.length}
                      </p>
                      {readyTodos.map(task => renderCard(task, true))}
                    </div>
                  )}
                  {waitingTodos.length > 0 && (
                    <div className={cn("space-y-1.5", readyTodos.length > 0 && "pt-2")}>
                      <p className="type-caption px-0.5 text-muted-foreground">
                        {i18n.text(messages.waitingSection)} · {waitingTodos.length}
                      </p>
                      {waitingTodos.map(task => renderCard(task, true))}
                    </div>
                  )}
                </>
              )}
            </StageColumn>
          )}

          {/* Active Heat Zone: In Progress */}
          <StageColumn
            stage="in_progress"
            title={i18n.text(messages.statusInProgress)}
            count={inProgressTasks.length}
            emphasis="active"
            onDropTask={transitionTask}
            onAddTask={() => setNewTaskStatus("in_progress")}
          >
            {inProgressTasks.length === 0 ? (
              <p className="type-caption py-6 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
            ) : (
              inProgressTasks.map(task => renderCard(task))
            )}
          </StageColumn>

          {/* Active Heat Zone: In Review */}
          <StageColumn
            stage="review"
            title={i18n.text(messages.statusReview)}
            count={reviewTasks.length}
            emphasis="review"
            onDropTask={transitionTask}
          >
            {reviewTasks.length === 0 ? (
              <p className="type-caption py-6 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
            ) : (
              reviewTasks.map(task => renderCard(task))
            )}
          </StageColumn>

          {/* Exit Rail: Done (+ optional Cancelled) */}
          {retained.doneCollapsed ? (
            <CollapsedRail
              side="right"
              title={i18n.text(messages.statusDone)}
              count={doneTasks.length}
              onExpand={() => onChangeRetained({ doneCollapsed: false })}
              onDropTask={taskId => transitionTask(taskId, "done")}
            />
          ) : (
            <StageColumn
              stage="done"
              title={i18n.text(messages.statusDone)}
              count={doneTasks.length}
              emphasis="cold"
              collapsible="right"
              onCollapse={() => onChangeRetained({ doneCollapsed: true })}
              onDropTask={transitionTask}
            >
              {doneTasks.length === 0 && cancelledTasks.length === 0 ? (
                <p className="type-caption py-4 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
              ) : (
                <>
                  {doneTasks.map(task => renderCard(task, true))}
                  {cancelledTasks.length > 0 && (
                    <div className="pt-1.5">
                      <button
                        type="button"
                        onClick={() => onChangeRetained({ showCancelled: !retained.showCancelled })}
                        className="type-caption w-full rounded px-1.5 py-1 text-center text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      >
                        {i18n.formatMessage(retained.showCancelled ? messages.hideCancelled : messages.showCancelled, { count: cancelledTasks.length })}
                      </button>
                      {retained.showCancelled && (
                        <div className="mt-1.5 space-y-1.5">
                          {cancelledTasks.map(task => renderCard(task, true))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </StageColumn>
          )}
        </div>
      )
    ) : (
      /* Narrow Island / Canvas Card: Vertical Pipeline Flow + Collapsible Entry/Exit Drawers */
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-2.5 p-2.5">
          {/* Compact stage-flow ribbon */}
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">{i18n.text(messages.statusTodo)} {todoTasks.length}</span>
            {readyTodos.length > 0 && <span className="text-primary-text">({readyTodos.length})</span>}
            <ArrowRight className="size-3 opacity-50" aria-hidden />
            <span className={cn(inProgressTasks.length > 0 && "font-medium text-primary-text")}>
              {i18n.text(messages.statusInProgress)} {inProgressTasks.length}
            </span>
            <ArrowRight className="size-3 opacity-50" aria-hidden />
            <span className={cn(reviewTasks.length > 0 && "font-medium text-warning")}>
              {i18n.text(messages.statusReview)} {reviewTasks.length}
            </span>
            <ArrowRight className="size-3 opacity-50" aria-hidden />
            <span className={cn(doneTasks.length > 0 && "text-success")}>
              {i18n.text(messages.statusDone)} {doneTasks.length}
            </span>
          </div>

          {/* Entry drawer: Todo */}
          <NarrowDrawer
            title={i18n.text(messages.statusTodo)}
            count={todoTasks.length}
            meta={[
              readyTodos.length ? i18n.formatMessage(messages.readyCount, { count: readyTodos.length }) : null,
              waitingTodos.length ? i18n.formatMessage(messages.waitingCount, { count: waitingTodos.length }) : null,
            ].filter(Boolean).join(" · ")}
            open={retained.narrowTodoOpen || (inProgressTasks.length === 0 && reviewTasks.length === 0)}
            onToggle={() => onChangeRetained({ narrowTodoOpen: !retained.narrowTodoOpen })}
          >
            {readyTodos.map(task => renderCard(task, true))}
            {waitingTodos.map(task => renderCard(task, true))}
            {todoTasks.length === 0 && (
              <p className="type-caption py-2 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
            )}
          </NarrowDrawer>

          {/* Highlighted Active Core: Review + In Progress */}
          <div className="space-y-2">
            {reviewTasks.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 px-0.5">
                  <BoardStatusIcon status="review" />
                  <span className="type-label text-warning">{i18n.text(messages.statusReview)}</span>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{reviewTasks.length}</span>
                </div>
                {reviewTasks.map(task => renderCard(task, true))}
              </div>
            )}

            {inProgressTasks.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 px-0.5">
                  <BoardStatusIcon status="in_progress" />
                  <span className="type-label text-primary-text">{i18n.text(messages.statusInProgress)}</span>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{inProgressTasks.length}</span>
                </div>
                {inProgressTasks.map(task => renderCard(task, true))}
              </div>
            )}

            {reviewTasks.length === 0 && inProgressTasks.length === 0 && (
              <p className="type-caption rounded-lg border border-dashed px-3 py-3 text-center text-muted-foreground">
                {i18n.text(messages.emptyActive)}
              </p>
            )}
          </div>

          {/* Exit drawer: Done */}
          <NarrowDrawer
            title={i18n.text(messages.statusDone)}
            count={doneTasks.length}
            meta={doneTasks.at(-1)?.title}
            open={retained.narrowDoneOpen}
            onToggle={() => onChangeRetained({ narrowDoneOpen: !retained.narrowDoneOpen })}
          >
            {doneTasks.map(task => renderCard(task, true))}
            {cancelledTasks.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onChangeRetained({ showCancelled: !retained.showCancelled })}
                  className="type-caption w-full rounded px-1.5 py-1 text-center text-muted-foreground hover:bg-muted/60"
                >
                  {i18n.formatMessage(retained.showCancelled ? messages.hideCancelled : messages.showCancelled, { count: cancelledTasks.length })}
                </button>
                {retained.showCancelled && (
                  <div className="mt-1 space-y-1.5">
                    {cancelledTasks.map(task => renderCard(task, true))}
                  </div>
                )}
              </div>
            )}
            {doneTasks.length === 0 && cancelledTasks.length === 0 && (
              <p className="type-caption py-2 text-center text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>
            )}
          </NarrowDrawer>
        </div>
      </ScrollArea>
    )}

    {newTaskStatus && (
      <NewTaskDialog
        groups={state.groups}
        tasks={state.tasks}
        agents={full.agents}
        defaultGroupId={retained.groupFilter !== "__all__" && retained.groupFilter !== "__ungrouped__" ? retained.groupFilter : null}
        defaultStatus={newTaskStatus}
        onClose={() => setNewTaskStatus(null)}
      />
    )}

    {groupsOpen && (
      <GroupsDialog groups={state.groups} onClose={() => setGroupsOpen(false)} />
    )}
  </div>;
}

export function BoardCard({ data }: { data: BoardCardData }) {
  const object = useRendererObject();
  const calls = useRendererCalls();
  const i18n = useI18n();

  const retainedRef = object.retained.get("asterism.builtin/board-view", defaultRetained);
  const [retained, setRetained] = useState<RetainedBoardView>(() => ({ ...retainedRef }));
  const [full, setFull] = useState<BoardFullView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openedDetail, setOpenedDetail] = useState(false);
  const direction = useRef<1 | -1>(1);

  const patchRetained = (patch: Partial<RetainedBoardView>) => {
    Object.assign(retainedRef, patch);
    setRetained(current => ({ ...current, ...patch }));
  };

  useEffect(() => {
    notifyResourceChange(object.ref);
    const controller = new AbortController();
    void calls.invoke(ReadBoardState, {}, { object: object.ref, signal: controller.signal }).then(
      result => {
        if (controller.signal.aborted) return;
        setFull(result);
        setError(null);
      },
      failure => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : i18n.text(messages.failed));
      },
    );
    return () => controller.abort();
  }, [calls, object.ref, data.latestRecordId, data.counts.total, data.groupCount, i18n]);

  const selectTask = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    patchRetained({ selectedTaskId: id });
    setOpenedDetail(id !== null);
  };

  if (!full) {
    return <div className="nodrag nopan flex min-h-0 flex-1 flex-col">
      <BoardHeader data={data} />
      {error
        ? <EmptyState className="flex-1 p-6" icon={<AlertTriangle />} label={error} />
        : <div className="flex flex-1 items-center justify-center"><Spinner className="text-muted-foreground" /></div>}
    </div>;
  }

  return <div className="nodrag nopan relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={retained.selectedTaskId ? `task:${retained.selectedTaskId}` : "board"} direction={direction.current}>
        {retained.selectedTaskId ? (
          <TaskDetail
            taskId={retained.selectedTaskId}
            state={full.state}
            agents={full.agents}
            focus={openedDetail}
            back={() => selectTask(null)}
            onSelectTask={id => selectTask(id)}
          />
        ) : (
          <BoardMainPage
            full={full}
            retained={retained}
            onChangeRetained={patchRetained}
            onOpenTask={id => selectTask(id)}
          />
        )}
      </SlidePage>
    </AnimatePresence>
  </div>;
}
