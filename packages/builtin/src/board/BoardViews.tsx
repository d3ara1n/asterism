import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { ScrollArea, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import shared from "../shared/shared.module.css";
import type { BoardStatus, BoardTask } from "./model";
import { CollapsedRail, NarrowDrawer, StageColumn, type PipelineStage, type RetainedBoardView } from "./BoardTaskCard";
import { BoardStatusIcon, statusLabels } from "./ui";
import styles from "./board.module.css";

export interface SwimlaneRow {
  id: string;
  title: string;
  tasks: BoardTask[];
}

export type RenderTaskCard = (task: BoardTask, compact?: boolean, showGroup?: boolean) => ReactNode;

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
        const byStage = (stage: PipelineStage) => lane.tasks.filter(task => task.status === stage);
        const doneInLane = lane.tasks.filter(t => t.status === "done").length;
        const activeInLane = lane.tasks.filter(t => t.status !== "cancelled").length;
        const laneGroupId = lane.id === "__ungrouped__" ? null : lane.id;
        return (
          <div key={lane.id} className={styles.swimlaneCard}>
            <div className={styles.swimlaneHeader}>
              <span className="type-label">{lane.title}</span>
              <span className={cn("type-caption", shared.tabular, shared.muted)}>
                {doneInLane}/{activeInLane}
              </span>
            </div>
            <div className={styles.swimlaneGrid}>
              {(["todo", "in_progress", "review", "done"] as const).map(stage => {
                const items = byStage(stage);
                return (
                  <div key={stage}
                    onDragOver={event => event.preventDefault()}
                    onDrop={event => {
                      event.preventDefault();
                      const taskId = event.dataTransfer.getData("text/x-asterism-board-task");
                      if (taskId) onTransitionTask(taskId, stage, laneGroupId);
                    }}
                    className={cn(
                      styles.swimlaneCell,
                      stage === "in_progress" ? styles.swimlaneCellActive
                        : stage === "review" ? styles.swimlaneCellReview
                          : styles.swimlaneCellDefault,
                    )}>
                    <div className={styles.swimlaneCellHeader}>
                      <BoardStatusIcon status={stage} size={12} />
                      <span>{i18n.text(statusLabels[stage])}</span>
                      <span className={styles.swimlaneCellCount}>{items.length}</span>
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
  </ScrollArea>;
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
}: {
  todoTasks: readonly BoardTask[];
  readyTodos: readonly BoardTask[];
  waitingTodos: readonly BoardTask[];
  inProgressTasks: readonly BoardTask[];
  reviewTasks: readonly BoardTask[];
  doneTasks: readonly BoardTask[];
  cancelledTasks: readonly BoardTask[];
  retained: RetainedBoardView;
  onChangeRetained(patch: Partial<RetainedBoardView>): void;
  onTransitionTask(id: string, status: BoardStatus, groupId?: string | null): void;
  onNewTask(status: BoardStatus): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  return <div className={styles.kanbanBoard}>
    {/* Entry Rail: Todo */}
    {retained.todoCollapsed ? (
      <CollapsedRail
        side="left"
        title={i18n.text(messages.statusTodo)}
        count={todoTasks.length}
        badgeText={readyTodos.length > 0 ? i18n.formatMessage(messages.readyCount, { count: readyTodos.length }) : undefined}
        onExpand={() => onChangeRetained({ todoCollapsed: false })}
        onDropTask={taskId => onTransitionTask(taskId, "todo")}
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
        onDropTask={onTransitionTask}
        onAddTask={() => onNewTask("todo")}
      >
        {todoTasks.length === 0 ? (
          <p className={cn("type-caption", styles.emptyColumnHint)}>{i18n.text(messages.emptyColumn)}</p>
        ) : (
          <>
            {readyTodos.length > 0 && (
              <div className={shared.stackSm}>
                <p className={cn("type-caption", styles.readySectionTitle)}>
                  {i18n.text(messages.readySection)} · {readyTodos.length}
                </p>
                {readyTodos.map(task => renderCard(task, true))}
              </div>
            )}
            {waitingTodos.length > 0 && (
              <div className={cn(shared.stackSm, readyTodos.length > 0 && styles.waitingGroupSpaced)}>
                <p className={cn("type-caption", styles.waitingSectionTitle)}>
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
      onDropTask={onTransitionTask}
      onAddTask={() => onNewTask("in_progress")}
    >
      {inProgressTasks.length === 0 ? (
        <p className={cn("type-caption", styles.emptyActiveColumnHint)}>{i18n.text(messages.emptyColumn)}</p>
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
      onDropTask={onTransitionTask}
    >
      {reviewTasks.length === 0 ? (
        <p className={cn("type-caption", styles.emptyActiveColumnHint)}>{i18n.text(messages.emptyColumn)}</p>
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
        onDropTask={taskId => onTransitionTask(taskId, "done")}
      />
    ) : (
      <StageColumn
        stage="done"
        title={i18n.text(messages.statusDone)}
        count={doneTasks.length}
        emphasis="cold"
        collapsible="right"
        onCollapse={() => onChangeRetained({ doneCollapsed: true })}
        onDropTask={onTransitionTask}
      >
        {doneTasks.length === 0 && cancelledTasks.length === 0 ? (
          <p className={cn("type-caption", styles.emptyColumnHint)}>{i18n.text(messages.emptyColumn)}</p>
        ) : (
          <>
            {doneTasks.map(task => renderCard(task, true))}
            {cancelledTasks.length > 0 && (
              <div className={styles.cancelledSection}>
                <button
                  type="button"
                  onClick={() => onChangeRetained({ showCancelled: !retained.showCancelled })}
                  className={cn("type-caption", styles.cancelledToggle)}
                >
                  {i18n.formatMessage(retained.showCancelled ? messages.hideCancelled : messages.showCancelled, { count: cancelledTasks.length })}
                </button>
                {retained.showCancelled && (
                  <div className={styles.cancelledList}>
                    {cancelledTasks.map(task => renderCard(task, true))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </StageColumn>
    )}
  </div>;
}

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
}: {
  todoTasks: readonly BoardTask[];
  readyTodos: readonly BoardTask[];
  waitingTodos: readonly BoardTask[];
  inProgressTasks: readonly BoardTask[];
  reviewTasks: readonly BoardTask[];
  doneTasks: readonly BoardTask[];
  cancelledTasks: readonly BoardTask[];
  narrowTodoOpen: boolean;
  retained: RetainedBoardView;
  onChangeRetained(patch: Partial<RetainedBoardView>): void;
  renderCard: RenderTaskCard;
}) {
  const i18n = useI18n();
  return <ScrollArea className={shared.fillY}>
    <div className={styles.narrowStack}>
      {/* Compact stage-flow ribbon */}
      <div className={styles.stageRibbon}>
        <span className={styles.ribbonTodo}>{i18n.text(messages.statusTodo)} {todoTasks.length}</span>
        {readyTodos.length > 0 && <span className={shared.primaryText}>({readyTodos.length})</span>}
        <ArrowRight size={12} className={styles.ribbonArrow} aria-hidden />
        <span className={cn(inProgressTasks.length > 0 && styles.ribbonInProgress)}>
          {i18n.text(messages.statusInProgress)} {inProgressTasks.length}
        </span>
        <ArrowRight size={12} className={styles.ribbonArrow} aria-hidden />
        <span className={cn(reviewTasks.length > 0 && styles.ribbonReview)}>
          {i18n.text(messages.statusReview)} {reviewTasks.length}
        </span>
        <ArrowRight size={12} className={styles.ribbonArrow} aria-hidden />
        <span className={cn(doneTasks.length > 0 && shared.success)}>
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
        open={narrowTodoOpen}
        onToggle={() => onChangeRetained({ narrowTodoOpen: !narrowTodoOpen })}
      >
        {readyTodos.map(task => renderCard(task, true))}
        {waitingTodos.map(task => renderCard(task, true))}
        {todoTasks.length === 0 && (
          <p className={cn("type-caption", styles.emptyDrawerHint)}>{i18n.text(messages.emptyColumn)}</p>
        )}
      </NarrowDrawer>

      {/* Highlighted Active Core: Review + In Progress */}
      <div className={shared.toolStack}>
        {reviewTasks.length > 0 && (
          <div className={shared.stackSm}>
            <div className={styles.narrowSectionHeader}>
              <BoardStatusIcon status="review" />
              <span className={cn("type-label", shared.warning)}>{i18n.text(messages.statusReview)}</span>
              <span className={styles.narrowSectionCount}>{reviewTasks.length}</span>
            </div>
            {reviewTasks.map(task => renderCard(task, true))}
          </div>
        )}

        {inProgressTasks.length > 0 && (
          <div className={shared.stackSm}>
            <div className={styles.narrowSectionHeader}>
              <BoardStatusIcon status="in_progress" />
              <span className={cn("type-label", shared.primaryText)}>{i18n.text(messages.statusInProgress)}</span>
              <span className={styles.narrowSectionCount}>{inProgressTasks.length}</span>
            </div>
            {inProgressTasks.map(task => renderCard(task, true))}
          </div>
        )}

        {reviewTasks.length === 0 && inProgressTasks.length === 0 && (
          <p className={cn("type-caption", styles.emptyActiveBox)}>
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
          <div className={styles.narrowCancelledSection}>
            <button
              type="button"
              onClick={() => onChangeRetained({ showCancelled: !retained.showCancelled })}
              className={cn("type-caption", styles.cancelledToggle)}
            >
              {i18n.formatMessage(retained.showCancelled ? messages.hideCancelled : messages.showCancelled, { count: cancelledTasks.length })}
            </button>
            {retained.showCancelled && (
              <div className={styles.narrowCancelledList}>
                {cancelledTasks.map(task => renderCard(task, true))}
              </div>
            )}
          </div>
        )}
        {doneTasks.length === 0 && cancelledTasks.length === 0 && (
          <p className={cn("type-caption", styles.emptyDrawerHint)}>{i18n.text(messages.emptyColumn)}</p>
        )}
      </NarrowDrawer>
    </div>
  </ScrollArea>;
}
