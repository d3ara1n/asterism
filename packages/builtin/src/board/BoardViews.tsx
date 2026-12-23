import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { ScrollArea, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import shared from "../shared/shared.module.css";
import type { BoardStatus, BoardTask } from "./model";
import { CollapsedRail, Disclosure, StageColumn, useTaskDrop, type PipelineStage, type RetainedBoardView } from "./BoardTaskCard";
import { BoardStatusIcon, statusLabels } from "./ui";
import styles from "./board.module.css";

export interface SwimlaneRow {
  id: string;
  title: string;
  tasks: BoardTask[];
}

export type RenderTaskCard = (task: BoardTask, showGroup?: boolean) => ReactNode;

export interface StageTasks {
  todoTasks: readonly BoardTask[];
  readyTodos: readonly BoardTask[];
  waitingTodos: readonly BoardTask[];
  inProgressTasks: readonly BoardTask[];
  reviewTasks: readonly BoardTask[];
  doneTasks: readonly BoardTask[];
  cancelledTasks: readonly BoardTask[];
}

const pipelineStages = ["todo", "in_progress", "review", "done"] as const;

function SwimlaneCell({ stage, groupId, tasks, onTransitionTask, renderCard }: {
  stage: PipelineStage;
  groupId: string | null;
  tasks: readonly BoardTask[];
  onTransitionTask(id: string, status: BoardStatus, groupId?: string | null): void;
  renderCard: RenderTaskCard;
}) {
  const drop = useTaskDrop(taskId => onTransitionTask(taskId, stage, groupId));
  return <div {...drop.handlers} className={cn(styles.swimlaneCell, drop.over && styles.dropTarget)}>
    {tasks.map(task => renderCard(task, false))}
  </div>;
}

export function BoardSwimlaneView({
  rows,
  onTransitionTask,
  renderCard,
}: {
  rows: readonly SwimlaneRow[];
  onTransitionTask(id: string, status: BoardStatus, groupId?: string | null): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  return <ScrollArea className={shared.fillY}>
    <div className={styles.swimlaneStack}>
      {rows.map(lane => {
        const doneInLane = lane.tasks.filter(t => t.status === "done").length;
        const activeInLane = lane.tasks.filter(t => t.status !== "cancelled").length;
        const laneGroupId = lane.id === "__ungrouped__" ? null : lane.id;
        return (
          <section key={lane.id} className={styles.swimlane}>
            <div className={styles.swimlaneHeader}>
              <span className={cn("type-label", shared.foreground, styles.swimlaneTitle)}>{lane.title}</span>
              <span className={cn("type-caption", styles.count)}>
                {i18n.formatMessage(messages.doneRatio, { done: doneInLane, total: activeInLane })}
              </span>
            </div>
            <div className={styles.swimlaneGrid}>
              {pipelineStages.map(stage => (
                <div key={stage} className={shared.stackXs}>
                  <div className={styles.swimlaneCellHeader}>
                    <BoardStatusIcon status={stage} />
                    <span className={cn("type-caption", shared.truncate)}>{i18n.text(statusLabels[stage])}</span>
                    <span className={cn("type-caption", styles.count, shared.pushEnd)}>
                      {lane.tasks.filter(task => task.status === stage).length}
                    </span>
                  </div>
                  <SwimlaneCell stage={stage} groupId={laneGroupId} tasks={lane.tasks.filter(task => task.status === stage)}
                    onTransitionTask={onTransitionTask} renderCard={renderCard} />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  </ScrollArea>;
}

function CancelledSection({ tasks, open, onOpenChange, renderCard }: {
  tasks: readonly BoardTask[];
  open: boolean;
  onOpenChange(open: boolean): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  if (!tasks.length) return null;
  return <Disclosure title={i18n.text(messages.statusCancelled)} count={tasks.length} open={open} onOpenChange={onOpenChange}>
    {tasks.map(task => renderCard(task))}
  </Disclosure>;
}

export function BoardKanbanView({
  todoTasks,
  readyTodos,
  waitingTodos,
  inProgressTasks,
  reviewTasks,
  doneTasks,
  cancelledTasks,
  retained,
  onChangeRetained,
  onTransitionTask,
  onNewTask,
  renderCard,
}: StageTasks & {
  retained: RetainedBoardView;
  onChangeRetained(patch: Partial<RetainedBoardView>): void;
  onTransitionTask(id: string, status: BoardStatus, groupId?: string | null): void;
  onNewTask(status: BoardStatus): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  return <div className={styles.kanbanBoard}>
    {retained.todoCollapsed ? (
      <CollapsedRail
        side="left"
        title={i18n.text(messages.statusTodo)}
        count={todoTasks.length}
        onExpand={() => onChangeRetained({ todoCollapsed: false })}
        onDropTask={taskId => onTransitionTask(taskId, "todo")}
      />
    ) : (
      <StageColumn
        stage="todo"
        title={i18n.text(messages.statusTodo)}
        count={todoTasks.length}
        width="edge"
        collapsible="left"
        onCollapse={() => onChangeRetained({ todoCollapsed: true })}
        onDropTask={onTransitionTask}
        onAddTask={() => onNewTask("todo")}
      >
        {readyTodos.length > 0 && waitingTodos.length > 0 ? (
          <>
            <div className={styles.stageSection}>
              <p className={cn("type-caption", styles.sectionTitle)}>{i18n.text(messages.readySection)} · {readyTodos.length}</p>
              {readyTodos.map(task => renderCard(task))}
            </div>
            <div className={styles.stageSection}>
              <p className={cn("type-caption", styles.sectionTitle)}>{i18n.text(messages.waitingSection)} · {waitingTodos.length}</p>
              {waitingTodos.map(task => renderCard(task))}
            </div>
          </>
        ) : (
          todoTasks.map(task => renderCard(task))
        )}
      </StageColumn>
    )}

    <StageColumn
      stage="in_progress"
      title={i18n.text(messages.statusInProgress)}
      count={inProgressTasks.length}
      width="flow"
      onDropTask={onTransitionTask}
      onAddTask={() => onNewTask("in_progress")}
    >
      {inProgressTasks.map(task => renderCard(task))}
    </StageColumn>

    <StageColumn
      stage="review"
      title={i18n.text(messages.statusReview)}
      count={reviewTasks.length}
      width="flow"
      onDropTask={onTransitionTask}
    >
      {reviewTasks.map(task => renderCard(task))}
    </StageColumn>

    {retained.doneCollapsed ? (
      <CollapsedRail
        side="right"
        title={i18n.text(messages.statusDone)}
        count={doneTasks.length}
        onExpand={() => onChangeRetained({ doneCollapsed: false })}
        onDropTask={taskId => onTransitionTask(taskId, "done")}
      />
    ) : (
      <StageColumn
        stage="done"
        title={i18n.text(messages.statusDone)}
        count={doneTasks.length}
        width="edge"
        collapsible="right"
        onCollapse={() => onChangeRetained({ doneCollapsed: true })}
        onDropTask={onTransitionTask}
      >
        {doneTasks.map(task => renderCard(task))}
        <CancelledSection tasks={cancelledTasks} open={retained.showCancelled}
          onOpenChange={open => onChangeRetained({ showCancelled: open })} renderCard={renderCard} />
      </StageColumn>
    )}
  </div>;
}

function NarrowStage({ status, tasks, renderCard }: { status: BoardStatus; tasks: readonly BoardTask[]; renderCard: RenderTaskCard }) {
  const i18n = useI18n();
  if (!tasks.length) return null;
  return <section className={styles.narrowGroup}>
    <div className={styles.narrowHeader}>
      <BoardStatusIcon status={status} />
      <span className={cn("type-label", shared.foreground)}>{i18n.text(statusLabels[status])}</span>
      <span className={cn("type-caption", styles.count)}>{tasks.length}</span>
    </div>
    <div className={shared.stackSm}>{tasks.map(task => renderCard(task))}</div>
  </section>;
}

/** The whole pipeline at a glance: each stage's count, in its status tone while the stage holds tasks. */
function StageRibbon({ todo, inProgress, review, done }: { todo: number; inProgress: number; review: number; done: number }) {
  const i18n = useI18n();
  const arrow = <ArrowRight className={styles.ribbonArrow} aria-hidden />;
  return <p className={cn("type-caption", styles.stageRibbon)}>
    <span className={cn(styles.ribbonStage, todo > 0 && shared.foreground)}>
      {i18n.text(messages.statusTodo)} <span className={styles.ribbonCount}>{todo}</span>
    </span>
    {arrow}
    <span className={cn(styles.ribbonStage, inProgress > 0 && shared.primaryText)}>
      {i18n.text(messages.statusInProgress)} <span className={styles.ribbonCount}>{inProgress}</span>
    </span>
    {arrow}
    <span className={cn(styles.ribbonStage, review > 0 && shared.warning)}>
      {i18n.text(messages.statusReview)} <span className={styles.ribbonCount}>{review}</span>
    </span>
    {arrow}
    <span className={cn(styles.ribbonStage, done > 0 && shared.success)}>
      {i18n.text(messages.statusDone)} <span className={styles.ribbonCount}>{done}</span>
    </span>
  </p>;
}

/** A vertical pipeline in the same stage order as the Kanban columns; entry and exit stages fold. */
export function BoardNarrowView({
  todoTasks,
  readyTodos,
  waitingTodos,
  inProgressTasks,
  reviewTasks,
  doneTasks,
  cancelledTasks,
  narrowTodoOpen,
  retained,
  onChangeRetained,
  renderCard,
}: StageTasks & {
  narrowTodoOpen: boolean;
  retained: RetainedBoardView;
  onChangeRetained(patch: Partial<RetainedBoardView>): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  return <ScrollArea className={shared.fillY}>
    <div className={styles.narrowStack}>
      <StageRibbon todo={todoTasks.length} inProgress={inProgressTasks.length}
        review={reviewTasks.length} done={doneTasks.length} />

      <Disclosure
        className={styles.narrowGroup}
        title={i18n.text(messages.statusTodo)}
        icon={<BoardStatusIcon status="todo" />}
        count={todoTasks.length}
        meta={[
          readyTodos.length ? i18n.formatMessage(messages.readyCount, { count: readyTodos.length }) : null,
          waitingTodos.length ? i18n.formatMessage(messages.waitingCount, { count: waitingTodos.length }) : null,
        ].filter(Boolean).join(" · ")}
        open={narrowTodoOpen}
        onOpenChange={open => onChangeRetained({ narrowTodoOpen: open })}
      >
        {readyTodos.map(task => renderCard(task))}
        {waitingTodos.map(task => renderCard(task))}
      </Disclosure>

      <NarrowStage status="in_progress" tasks={inProgressTasks} renderCard={renderCard} />
      <NarrowStage status="review" tasks={reviewTasks} renderCard={renderCard} />

      <Disclosure
        className={styles.narrowGroup}
        title={i18n.text(messages.statusDone)}
        icon={<BoardStatusIcon status="done" />}
        count={doneTasks.length + cancelledTasks.length}
        open={retained.narrowDoneOpen}
        onOpenChange={open => onChangeRetained({ narrowDoneOpen: open })}
      >
        {doneTasks.map(task => renderCard(task))}
        <CancelledSection tasks={cancelledTasks} open={retained.showCancelled}
          onOpenChange={open => onChangeRetained({ showCancelled: open })} renderCard={renderCard} />
      </Disclosure>
    </div>
  </ScrollArea>;
}
