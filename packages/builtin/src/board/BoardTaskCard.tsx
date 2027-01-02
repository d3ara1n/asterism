import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowDownRight, ArrowUpLeft, CheckCircle2, ChevronLeft, ChevronRight, Eye, Paperclip, Play, Plus, RotateCcw,
  TriangleAlert, UserRound,
} from "lucide-react";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { Collapsible, CollapsibleContent, CollapsibleTrigger, IconButton, ScrollArea, TooltipHint, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import shared from "../shared/shared.module.css";
import { droppedTaskId, taskDragPayload, type BoardStatus, type BoardTask, type BoardTaskDerived } from "./model";
import { actorDisplayName, BoardStatusIcon, statusLabels } from "./ui";
import styles from "./board.module.css";

export type QuickFilter = "all" | "ready" | "blocked" | "review";
export type PipelineStage = "todo" | "in_progress" | "review" | "done";
/** A transition that records a note opens the task's composer instead of applying directly. */
export type ComposerMode = "submit_review" | "request_refine" | "complete";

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

const BOARD_TASK_DRAG_TYPE = "text/x-asterism-board-task";

/** Layout motion matches the host's --motion-fast duration and --ease-out curve. */
const layoutTransition = { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] } as const;

export function PipelineTaskCard({
  board,
  task,
  derived,
  waitingOn,
  groupTitle,
  topology,
  onHover,
  onOpen,
  onTransition,
}: {
  board: ResourceRef;
  task: BoardTask;
  derived: BoardTaskDerived;
  waitingOn: string[];
  groupTitle: string | null;
  topology: TopologyHighlight;
  onHover(id: string | null): void;
  onOpen(id: string, composer?: ComposerMode): void;
  onTransition(id: string, status: BoardStatus): void;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion();

  const isHovered = topology.hoveredId === task.id;
  const isUpstream = topology.upstreamIds.has(task.id);
  const isDownstream = topology.downstreamIds.has(task.id);
  const dimmed = topology.hoveredId !== null && !isHovered && !isUpstream && !isDownstream;
  const closed = task.status === "done" || task.status === "cancelled";

  const nextAction: { label: string; icon: ReactNode; run(): void } | null =
    task.status === "todo" && derived.isReady
      ? { label: i18n.text(messages.startTask), icon: <Play />, run: () => onTransition(task.id, "in_progress") }
      : task.status === "in_progress"
        ? { label: i18n.text(messages.submitReview), icon: <Eye />, run: () => onOpen(task.id, "submit_review") }
        : task.status === "review"
          ? { label: i18n.text(messages.approveDone), icon: <CheckCircle2 />, run: () => onOpen(task.id, "complete") }
          : null;

  const ownerLabel = task.owner ? actorDisplayName(i18n, task.owner) : null;
  const reviewerLabel = task.reviewer ? actorDisplayName(i18n, task.reviewer) : null;
  const feedback = (task.status === "in_progress" || task.status === "todo") && task.reviewNote;
  const relation = isUpstream ? { icon: <ArrowUpLeft aria-hidden />, label: i18n.text(messages.prerequisiteTag), className: styles.taskCardUpstream }
    : isDownstream ? { icon: <ArrowDownRight aria-hidden />, label: i18n.text(messages.unblocksTag), className: styles.taskCardDownstream }
      : null;

  return <motion.div
    layout={reducedMotion ? false : "position"}
    transition={layoutTransition}
    draggable
    onDragStartCapture={event => {
      event.dataTransfer.setData(BOARD_TASK_DRAG_TYPE, taskDragPayload(board, task.id));
      event.dataTransfer.effectAllowed = "move";
    }}
    onMouseEnter={() => onHover(task.id)}
    onMouseLeave={() => onHover(null)}
    className={cn(styles.taskCard, closed && styles.taskCardInactive, dimmed && styles.taskCardDimmed, relation && styles.taskCardRelated, relation?.className)}
  >
    <button type="button" onClick={() => onOpen(task.id)} className={styles.taskCardTrigger}>
      <span className={cn(styles.taskTopRow, nextAction && styles.withAction)}>
        <BoardStatusIcon status={task.status} blocked={derived.isBlocked} />
        <span className={styles.itemCode}>{task.id}</span>
        {task.revision > 0 && !closed && (
          <span className={styles.taskMeta}>
            <RotateCcw aria-hidden />
            {i18n.formatMessage(messages.refineBadge, { revision: task.revision })}
          </span>
        )}
        {groupTitle && <span className={styles.taskGroup}>{groupTitle}</span>}
        <span className={shared.srOnly}>{i18n.text(statusLabels[task.status])}</span>
      </span>

      <span className={cn(styles.taskTitle, closed && styles.taskTitleMuted)}>{task.title}</span>

      {/* Notes share one shape, a glyph and one clamped line; the external blocker alone takes a fill. */}
      {!closed && task.blocker && (
        <span className={cn(styles.taskNote, styles.taskAlert)}>
          <TriangleAlert aria-hidden />
          <span className={shared.srOnly}>{i18n.text(messages.fieldBlocker)}</span>
          <span className={styles.clampOne}>{task.blocker}</span>
        </span>
      )}
      {feedback && (
        <span className={cn(styles.taskNote, styles.taskFeedback)}>
          <RotateCcw aria-hidden />
          <span className={styles.clampOne}>{feedback}</span>
        </span>
      )}
      {waitingOn.length > 0 && (
        <span className={styles.taskNote}>
          <ArrowUpLeft aria-hidden />
          <span className={styles.clampOne}>{i18n.formatMessage(messages.blockedByLabel, { ids: waitingOn.join(", ") })}</span>
        </span>
      )}

      {(ownerLabel || reviewerLabel || task.outcome) && (
        <span className={styles.taskFooter}>
          {ownerLabel && (
            <span className={styles.taskActor}>
              <span className={shared.srOnly}>{i18n.text(messages.fieldOwner)}</span>
              <UserRound aria-hidden />
              <span className={shared.truncate}>{ownerLabel}</span>
            </span>
          )}
          {reviewerLabel && (
            <span className={styles.taskActor}>
              <span className={shared.srOnly}>{i18n.text(messages.fieldReviewer)}</span>
              <Eye aria-hidden />
              <span className={shared.truncate}>{reviewerLabel}</span>
            </span>
          )}
          {task.outcome && (
            <span className={styles.taskOutcome}>
              <Paperclip aria-hidden />
              <span className={shared.srOnly}>{i18n.text(messages.fieldOutcome)}</span>
            </span>
          )}
        </span>
      )}
    </button>

    {/* Overlaid on the card's top edge, so marking a relation never changes the card's layout. */}
    {relation && <span className={styles.taskRelation}>{relation.icon}{relation.label}</span>}

    {nextAction && (
      <div className={styles.taskQuickAction}>
        <IconButton variant="outline" size="icon-xs" label={nextAction.label}
          onClick={event => { event.stopPropagation(); nextAction.run(); }}>
          {nextAction.icon}
        </IconButton>
      </div>
    )}
  </motion.div>;
}

/** Drop handling shared by stage columns, collapsed rails, and swimlane cells; the hover state marks where a drop lands. */
export function useTaskDrop(onDropTask: (taskId: string) => void) {
  const board = useRendererResource().ref;
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver(event: React.DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes(BOARD_TASK_DRAG_TYPE)) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave(event: React.DragEvent<HTMLElement>) {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setOver(false);
      },
      onDrop(event: React.DragEvent<HTMLElement>) {
        event.preventDefault();
        setOver(false);
        const taskId = droppedTaskId(board, event.dataTransfer.getData(BOARD_TASK_DRAG_TYPE));
        if (taskId) onDropTask(taskId);
      },
    },
  };
}

export function CollapsedRail({
  side,
  title,
  count,
  ready,
  onExpand,
  onDropTask,
}: {
  side: "left" | "right";
  title: string;
  count: number;
  ready?: number;
  onExpand(): void;
  onDropTask(taskId: string): void;
}) {
  const i18n = useI18n();
  const drop = useTaskDrop(onDropTask);
  return <TooltipHint content={i18n.text(messages.expandColumn)}>
    <button type="button" onClick={onExpand} {...drop.handlers}
      className={cn(styles.collapsedRail, drop.over && styles.dropTarget)}>
      {side === "left" ? <ChevronRight size={14} className={shared.shrink} aria-hidden /> : <ChevronLeft size={14} className={shared.shrink} aria-hidden />}
      <span className={cn("type-caption", styles.count)}>{count}</span>
      <span className={styles.railTitle}>{title}</span>
      {ready !== undefined && (
        <span className={cn("type-caption", styles.railReady, ready > 0 && shared.primaryText)}>
          {i18n.formatMessage(messages.readyCount, { count: ready })}
        </span>
      )}
    </button>
  </TooltipHint>;
}

/** The active stages are the board's hot zone: their regions take a faint status tone, the edge stages stay neutral. */
export function stageToneClass(stage: PipelineStage): string | undefined {
  return stage === "in_progress" ? styles.stageHotProgress : stage === "review" ? styles.stageHotReview : undefined;
}

/** Labels describe the pipeline; only individual tasks carry status glyphs. */
export function StageHeading({ stage, count }: { stage: PipelineStage; count: number }) {
  const i18n = useI18n();
  const tone = stage === "review" ? shared.warning : stage === "in_progress" ? shared.primaryText : shared.muted;
  return <h4 className={cn("type-label", styles.stageHeading, count > 0 ? tone : shared.muted)}>
    <span className={shared.truncate}>{i18n.text(statusLabels[stage])}</span>
    <span className={styles.stageCount}>{count}</span>
  </h4>;
}

export function StageColumn({
  stage,
  count,
  collapsible,
  onCollapse,
  onDropTask,
  onAddTask,
  children,
}: {
  stage: PipelineStage;
  count: number;
  collapsible?: "left" | "right";
  onCollapse?(): void;
  onDropTask(taskId: string, status: PipelineStage): void;
  onAddTask?(): void;
  children: ReactNode;
}) {
  const i18n = useI18n();
  const drop = useTaskDrop(taskId => onDropTask(taskId, stage));
  const active = stage === "in_progress" || stage === "review";
  return <div {...drop.handlers}
    className={cn(styles.stageColumn, active ? styles.stageColumnFlow : styles.stageColumnEdge, stageToneClass(stage), drop.over && styles.dropTarget)}>
    <div className={styles.stageHeader}>
      <StageHeading stage={stage} count={count} />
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
      <div className={styles.stageBody}>
        {active && !count
          ? <p className={cn("type-caption", styles.emptyActive)}>{i18n.text(messages.emptyStage)}</p>
          : children}
      </div>
    </ScrollArea>
  </div>;
}

/** A folding list section: one header row with a chevron, a title, its count, and passive detail. */
export function Disclosure({
  title,
  count,
  disabled = false,
  meta,
  open,
  onOpenChange,
  className,
  children,
}: {
  title: string;
  disabled?: boolean;
  count: number;
  meta?: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  className?: string;
  children: ReactNode;
}) {
  return <Collapsible open={open && !disabled} onOpenChange={onOpenChange} disabled={disabled} className={className}>
    <CollapsibleTrigger className={styles.disclosureTrigger}>
      <ChevronRight className={styles.disclosureChevron} aria-hidden />
      <span className={cn("type-label", shared.muted)}>{title}</span>
      <span className={cn("type-caption", styles.count)}>{count}</span>
      {meta && <span className={cn("type-caption", styles.disclosureMeta)}>{meta}</span>}
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div className={styles.disclosureBody}>{children}</div>
    </CollapsibleContent>
  </Collapsible>;
}
