import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { AlertTriangle, Check, Columns3, FolderKanban, Layers, ListFilter, PenLine, Plus, Rows3, X } from "lucide-react";
import { CardHeader, useI18n, useRendererCalls, useRendererObject } from "@asterism-app/sdk/renderer";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { cn } from "@asterism-app/ui/utils";
import { toast } from "sonner";
import { boardMessages as messages } from "../messages/board";
import { SlidePage } from "../shared/slide-page";
import { ReadBoardState, type BoardCardData, type BoardFullView, type BoardUpdateArgs } from "./contract";
import {
  buildBlocksMap, buildTaskMap, deriveTaskState,
  type BoardGroup, type BoardState, type BoardStatus, type BoardTask, type BoardTaskDerived,
} from "./model";
import { GroupsDialog, NewTaskDialog } from "./BoardDialogs";
import { PipelineTaskCard, type QuickFilter, type RetainedBoardView, type TopologyHighlight } from "./BoardTaskCard";
import { BoardKanbanView, BoardNarrowView, BoardSwimlaneView, type SwimlaneRow } from "./BoardViews";
import { TaskDetail } from "./TaskDetail";
import { SegmentedPipelineBar, useBoardMutation } from "./ui";

const WIDE_BREAKPOINT = 720;

function defaultRetained(): RetainedBoardView {
  return {
    selectedTaskId: null,
    quickFilter: "all",
    groupFilter: "__all__",
    swimlanes: false,
    todoCollapsed: false,
    doneCollapsed: false,
    showCancelled: false,
    narrowTodoOpen: null,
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

  useLayoutEffect(() => {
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

  const effectiveGroupFilter = retained.groupFilter === "__all__"
    || retained.groupFilter === "__ungrouped__"
    || groupById.has(retained.groupFilter)
    ? retained.groupFilter
    : "__all__";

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
      if (effectiveGroupFilter === "__ungrouped__" && task.groupId !== null) return false;
      if (effectiveGroupFilter !== "__all__" && effectiveGroupFilter !== "__ungrouped__" && task.groupId !== effectiveGroupFilter) {
        return false;
      }
      const derived = derivedById.get(task.id)!;
      if (retained.quickFilter === "ready" && !derived.isReady) return false;
      if (retained.quickFilter === "blocked" && (!derived.isBlocked || task.status === "done" || task.status === "cancelled")) return false;
      if (retained.quickFilter === "review" && task.status !== "review") return false;
      return true;
    });
  }, [state.tasks, effectiveGroupFilter, retained.quickFilter, derivedById]);

  const todoTasks = useMemo(() => filteredTasks.filter(t => t.status === "todo"), [filteredTasks]);
  const readyTodos = useMemo(() => todoTasks.filter(t => derivedById.get(t.id)!.isReady), [todoTasks, derivedById]);
  const waitingTodos = useMemo(() => todoTasks.filter(t => !derivedById.get(t.id)!.isReady), [todoTasks, derivedById]);
  const inProgressTasks = useMemo(() => filteredTasks.filter(t => t.status === "in_progress"), [filteredTasks]);
  const reviewTasks = useMemo(() => filteredTasks.filter(t => t.status === "review"), [filteredTasks]);
  const doneTasks = useMemo(() => filteredTasks.filter(t => t.status === "done"), [filteredTasks]);
  const cancelledTasks = useMemo(() => filteredTasks.filter(t => t.status === "cancelled"), [filteredTasks]);

  const isWide = width >= WIDE_BREAKPOINT;

  const transitionTask = (id: string, status: BoardStatus, groupId?: string | null) => {
    const existing = taskMap.get(id);
    if (!existing) return;
    const patch: BoardUpdateArgs = {};
    if (existing.status !== status) patch.status = status;
    if (groupId !== undefined && existing.groupId !== groupId) patch.groupId = groupId;
    if (patch.status === undefined && patch.groupId === undefined) return;
    void run({ action: "update_task", id, patch });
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
    const lanes: SwimlaneRow[] = [];
    for (const group of state.groups) {
      if (effectiveGroupFilter !== "__all__" && effectiveGroupFilter !== group.id) continue;
      lanes.push({
        id: group.id,
        title: `${group.id} · ${group.title}`,
        tasks: filteredTasks.filter(task => task.groupId === group.id),
      });
    }
    if (effectiveGroupFilter === "__all__" || effectiveGroupFilter === "__ungrouped__") {
      const ungrouped = filteredTasks.filter(task => task.groupId === null);
      if (ungrouped.length || effectiveGroupFilter === "__ungrouped__") {
        lanes.push({ id: "__ungrouped__", title: i18n.text(messages.ungrouped), tasks: ungrouped });
      }
    }
    return lanes;
  }, [retained.swimlanes, state.groups, effectiveGroupFilter, filteredTasks, i18n]);

  const activeFilterCount = (retained.quickFilter !== "all" ? 1 : 0) + (effectiveGroupFilter !== "__all__" ? 1 : 0);
  const narrowTodoOpen = retained.narrowTodoOpen ?? (inProgressTasks.length === 0 && reviewTasks.length === 0);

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
                <DropdownMenuRadioGroup value={effectiveGroupFilter}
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
          <StatefulIconButton type="submit" size="icon-xs" label={i18n.text(messages.save)} busy={pending}>
            <Check />
          </StatefulIconButton>
          <IconButton type="button" size="icon-xs" label={i18n.text(commonMessages.cancel)} disabled={pending}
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
        <BoardSwimlaneView rows={swimlaneRows} onTransitionTask={transitionTask} renderCard={renderCard} />
      ) : (
        <BoardKanbanView
          todoTasks={todoTasks}
          readyTodos={readyTodos}
          waitingTodos={waitingTodos}
          inProgressTasks={inProgressTasks}
          reviewTasks={reviewTasks}
          doneTasks={doneTasks}
          cancelledTasks={cancelledTasks}
          retained={retained}
          onChangeRetained={onChangeRetained}
          onTransitionTask={transitionTask}
          onNewTask={setNewTaskStatus}
          renderCard={renderCard}
        />
      )
    ) : (
      <BoardNarrowView
        todoTasks={todoTasks}
        readyTodos={readyTodos}
        waitingTodos={waitingTodos}
        inProgressTasks={inProgressTasks}
        reviewTasks={reviewTasks}
        doneTasks={doneTasks}
        cancelledTasks={cancelledTasks}
        narrowTodoOpen={narrowTodoOpen}
        retained={retained}
        onChangeRetained={onChangeRetained}
        renderCard={renderCard}
      />
    )}

    {newTaskStatus && (
      <NewTaskDialog
        groups={state.groups}
        tasks={state.tasks}
        agents={full.agents}
        defaultGroupId={effectiveGroupFilter !== "__all__" && effectiveGroupFilter !== "__ungrouped__" ? effectiveGroupFilter : null}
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
  const loadedRef = useRef(false);

  const patchRetained = (patch: Partial<RetainedBoardView>) => {
    Object.assign(retainedRef, patch);
    setRetained(current => ({ ...current, ...patch }));
  };

  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(ReadBoardState, {}, { object: object.ref, signal: controller.signal }).then(
      result => {
        if (controller.signal.aborted) return;
        loadedRef.current = true;
        setFull(result);
        setError(null);
      },
      failure => {
        if (controller.signal.aborted) return;
        const message = failure instanceof Error ? failure.message : i18n.text(messages.failed);
        setError(message);
        if (loadedRef.current) toast.error(message);
      },
    );
    return () => controller.abort();
  }, [calls, object.ref, data.latestRecordId, data.counts.total, data.groupCount, data.agentStamp, data.unavailable, i18n]);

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
