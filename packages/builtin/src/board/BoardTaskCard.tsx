import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Eye, Paperclip, Play, Plus, RotateCcw,
} from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Badge } from "@asterism-app/ui/ui/badge";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { cn } from "@asterism-app/ui/utils";
import { boardMessages as messages } from "../messages/board";
import type { BoardStatus, BoardTask, BoardTaskDerived } from "./model";
import { actorDisplayName, BoardStatusIcon } from "./ui";

export type QuickFilter = "all" | "ready" | "blocked" | "review";
export type PipelineStage = "todo" | "in_progress" | "review" | "done";

export interface RetainedBoardView {
  selectedTaskId: string | null;
  quickFilter: QuickFilter;
  groupFilter: string; // "__all__" | "__ungrouped__" | groupId
  swimlanes: boolean;
  todoCollapsed: boolean;
  doneCollapsed: boolean;
  showCancelled: boolean;
  narrowTodoOpen: boolean | null;
  narrowDoneOpen: boolean;
}

export interface TopologyHighlight {
  hoveredId: string | null;
  upstreamIds: ReadonlySet<string>;
  downstreamIds: ReadonlySet<string>;
}

export function PipelineTaskCard({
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

  const nextAction: { label: string; icon: ReactNode; status: BoardStatus } | null =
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

export function CollapsedRail({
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
      onDragLeave={event => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragOver(false);
      }}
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

export function StageColumn({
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
  children: ReactNode;
}) {
  const i18n = useI18n();
  const [dragOver, setDragOver] = useState(false);

  return <div
    onDragOver={event => { event.preventDefault(); setDragOver(true); }}
    onDragLeave={event => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDragOver(false);
    }}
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

export function NarrowDrawer({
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
  children: ReactNode;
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
