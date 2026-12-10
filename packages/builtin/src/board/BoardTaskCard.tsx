import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Eye, Paperclip, Play, Plus, RotateCcw,
} from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { TooltipHint, Badge, IconButton, ScrollArea, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import shared from "../shared/shared.module.css";
import type { BoardStatus, BoardTask, BoardTaskDerived } from "./model";
import { actorDisplayName, BoardStatusIcon } from "./ui";
import styles from "./board.module.css";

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
      ? { label: i18n.text(messages.startTask), icon: <Play size={12} />, status: "in_progress" }
      : task.status === "in_progress"
        ? { label: i18n.text(messages.submitReview), icon: <Eye size={12} />, status: "review" }
        : task.status === "review"
          ? { label: i18n.text(messages.approveDone), icon: <CheckCircle2 size={12} />, status: "done" }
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
      styles.taskCard,
      compact && styles.taskCardCompact,
      task.status === "review" && styles.taskCardReview,
      task.status === "in_progress" && styles.taskCardInProgress,
      task.status === "done" && styles.taskCardDone,
      task.status === "cancelled" && styles.taskCardCancelled,
      isUpstream && styles.taskCardUpstream,
      isDownstream && styles.taskCardDownstream,
      dimmed && styles.taskCardDimmed,
    )}
  >
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className={styles.taskCardTrigger}
    >
      {/* Top line: ID + topology pill + refine round + group */}
      <div className={shared.rowSm}>
        <BoardStatusIcon status={task.status} blocked={derived.isBlocked} />
        <span className={styles.itemCode}>{task.id}</span>
        {task.revision > 0 && task.status !== "done" && (
          <Badge variant="outline" className={styles.refineBadge}>
            <RotateCcw size={10} aria-hidden />
            {i18n.formatMessage(messages.refineBadge, { revision: task.revision })}
          </Badge>
        )}
        {isUpstream && (
          <Badge variant="outline" className={styles.upstreamBadge}>
            ← {i18n.text(messages.prerequisiteTag)}
          </Badge>
        )}
        {isDownstream && (
          <Badge variant="outline" className={styles.downstreamBadge}>
            → {i18n.text(messages.unblocksTag)}
          </Badge>
        )}
        {groupTitle && (
          <span className={styles.taskGroupTag}>
            {groupTitle}
          </span>
        )}
      </div>

      {/* Title */}
      <p className={cn(
        styles.taskTitle,
        (task.status === "done" || task.status === "cancelled") && styles.taskTitleMuted,
      )}>
        {task.title}
      </p>

      {/* Refine feedback preview on active cards */}
      {task.status === "in_progress" && task.reviewNote && (
        <p className={styles.taskReviewNote}>
          ↳ {task.reviewNote}
        </p>
      )}

      {/* External blocker preview */}
      {task.blocker && task.status !== "done" && task.status !== "cancelled" && (
        <p className={styles.taskBlocker}>
          <AlertTriangle size={12} className={shared.shrink} aria-hidden />
          <span className={styles.clampOne}>{task.blocker}</span>
        </p>
      )}

      {/* Waiting dependency chip */}
      {derived.isDependencyBlocked && task.status === "todo" && (
        <p className={cn("type-caption", styles.taskWaitingDep)}>
          {i18n.formatMessage(messages.blockedByLabel, { ids: task.blockedBy.join(", ") })}
        </p>
      )}

      {/* Footer: owner / reviewer / deliverable indicator */}
      {(ownerLabel || reviewerLabel || task.outcome) && (
        <div className={styles.taskFooter}>
          {ownerLabel && (
            <span className={styles.taskOwner}>
              <span className={styles.taskOwnerDot} aria-hidden />
              <span className={shared.truncate}>{ownerLabel}</span>
            </span>
          )}
          {reviewerLabel && (
            <span className={styles.taskReviewer}>
              <ArrowRight size={10} className={styles.taskReviewerArrow} aria-hidden />
              <span className={shared.truncate}>{reviewerLabel}</span>
            </span>
          )}
          {task.outcome && (
            <span className={styles.taskOutcomeIcon}>
              <Paperclip size={10} aria-hidden />
            </span>
          )}
        </div>
      )}
    </button>

    {/* Hover quick-advance action */}
    {nextAction && (
      <div className={styles.taskQuickAction}>
        <TooltipHint content={nextAction.label}>
          <button
            type="button"
            aria-label={nextAction.label}
            onClick={event => {
              event.stopPropagation();
              onTransition(task.id, nextAction.status);
            }}
            className={styles.taskQuickActionButton}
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
        styles.collapsedRail,
        dragOver && styles.collapsedRailDragOver,
      )}
    >
      {side === "left" ? <ChevronRight size={14} className={shared.shrink} /> : <ChevronLeft size={14} className={shared.shrink} />}
      <span className={styles.railCount}>
        {count}
      </span>
      <span className={styles.railTitle}>
        {title}
      </span>
      {badgeText && (
        <span className={styles.railBadge}>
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
      styles.stageColumn,
      emphasis === "cold" && styles.stageColumnCold,
      emphasis === "active" && styles.stageColumnActive,
      emphasis === "review" && styles.stageColumnReview,
      dragOver && styles.stageColumnDragOver,
    )}
  >
    <div className={styles.stageHeader}>
      <BoardStatusIcon status={stage} />
      <span className={cn("type-label", shared.truncate)}>{title}</span>
      <span className={styles.stageCount}>
        {count}
      </span>
      {subtitle && <span className={cn("type-caption", styles.stageSubtitle)}>{subtitle}</span>}
      <div className={styles.stageHeaderActions}>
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
    <ScrollArea className={shared.fillY}>
      <div className={styles.stageBody}>{children}</div>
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
  return <div className={styles.narrowDrawer}>
    <button
      type="button"
      onClick={onToggle}
      className={styles.narrowDrawerToggle}
    >
      {open ? <ChevronDown size={14} className={shared.shrinkMuted} /> : <ChevronRight size={14} className={shared.shrinkMuted} />}
      <span className="type-label">{title}</span>
      <span className={styles.narrowDrawerCount}>{count}</span>
      {meta && <span className={cn("type-caption", styles.narrowDrawerMeta)}>{meta}</span>}
    </button>
    {open && <div className={styles.narrowDrawerBody}>{children}</div>}
  </div>;
}
