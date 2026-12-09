import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { cn } from "@asterism-app/ui/utils";
import { boardMessages as messages } from "../messages/board";
import type { BoardStatus, BoardTask } from "./model";
import { CollapsedRail, NarrowDrawer, StageColumn, type PipelineStage, type RetainedBoardView } from "./BoardTaskCard";
import { BoardStatusIcon, statusLabels } from "./ui";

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
  return <ScrollArea className="min-h-0 flex-1">
    <div className="space-y-3 p-2.5">
      {rows.map(lane => {
        const byStage = (stage: PipelineStage) => lane.tasks.filter(task => task.status === stage);
        const doneInLane = lane.tasks.filter(t => t.status === "done").length;
        const activeInLane = lane.tasks.filter(t => t.status !== "cancelled").length;
        const laneGroupId = lane.id === "__ungrouped__" ? null : lane.id;
        return (
          <div key={lane.id} className="overflow-hidden rounded-lg border bg-muted/20">
            <div className="flex items-center justify-between border-b bg-muted/40 px-3 py-1.5">
              <span className="type-label">{lane.title}</span>
              <span className="type-caption tabular-nums text-muted-foreground">
                {doneInLane}/{activeInLane}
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
                      if (taskId) onTransitionTask(taskId, stage, laneGroupId);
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
  return <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2">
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
      onDropTask={onTransitionTask}
      onAddTask={() => onNewTask("in_progress")}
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
      onDropTask={onTransitionTask}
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
  return <ScrollArea className="min-h-0 flex-1">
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
        open={narrowTodoOpen}
        onToggle={() => onChangeRetained({ narrowTodoOpen: !narrowTodoOpen })}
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
  </ScrollArea>;
}
