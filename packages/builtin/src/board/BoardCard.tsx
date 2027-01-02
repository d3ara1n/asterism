import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { AlertTriangle, Check, FolderKanban, Layers, ListFilter, PenLine, Plus, X } from "lucide-react";
import { CardHeader, useI18n, useRendererCalls, useRendererResource } from "@asterism-app/sdk/renderer";
import {
  ActionMenuToggleItem, DialogSlot, commonMessages, DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, EmptyState, IconButton, Input, Spinner, StatefulIconButton, cn,
} from "@asterism-app/sdk/ui";
import { toast } from "sonner";
import { boardMessages as messages } from "../messages/board";
import { SlidePage } from "../shared/slide-page";
import { usePresentedObservation } from "../shared/history-observation";
import { ReadBoardState, type BoardCardData, type BoardFullView, type BoardUpdateArgs } from "./contract";
import {
  buildBlocksMap, buildTaskMap, deriveTaskState, tasksByGroup,
  type BoardGroup, type BoardState, type BoardStatus, type BoardTask, type BoardTaskDerived,
} from "./model";
import { GroupsDialog, NewTaskDialog } from "./BoardDialogs";
import { PipelineTaskCard, type ComposerMode, type QuickFilter, type RetainedBoardView, type TopologyHighlight } from "./BoardTaskCard";
import { BoardKanbanView, BoardNarrowView, BoardSwimlaneView, type SwimlaneRow } from "./BoardViews";
import { TaskDetail } from "./TaskDetail";
import { SegmentedPipelineBar, useBoardMutation, waitingDependencies } from "./ui";
import styles from "./board.module.css";

import sharedStyles from "../shared/shared.module.css";
/** Below this content width the four stage columns no longer fit and the card shows the vertical pipeline. */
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

const quickFilterLabels = {
  ready: messages.filterReady,
  review: messages.filterReview,
  blocked: messages.filterBlocked,
} as const;

/** Passive progress facts. The header status names review or, without review, active work, so the summary omits that one. */
function boardSummaryText(i18n: ReturnType<typeof useI18n>, counts: BoardCardData["counts"]): string {
  const parts: string[] = [];
  if (counts.total > 0) {
    parts.push(i18n.formatMessage(messages.doneRatio, { done: counts.done, total: counts.total - counts.cancelled }));
  }
  if (counts.review > 0 && counts.in_progress > 0) parts.push(i18n.formatMessage(messages.activeCount, { count: counts.in_progress }));
  if (counts.blocked > 0) parts.push(i18n.formatMessage(messages.blockedCount, { count: counts.blocked }));
  return parts.join(" · ") || i18n.formatMessage(messages.taskCount, { count: 0 });
}

function boardHeaderStatus(i18n: ReturnType<typeof useI18n>, counts: BoardCardData["counts"]) {
  return counts.review > 0
    ? { tone: "warning" as const, label: i18n.formatMessage(messages.reviewCount, { count: counts.review }), still: true }
    : counts.in_progress > 0
      ? { tone: "progress" as const, label: i18n.formatMessage(messages.activeCount, { count: counts.in_progress }), still: true }
      : undefined;
}

export function BoardHeader({ data }: { data: BoardCardData }) {
  const i18n = useI18n();
  if (data.unavailable) return <CardHeader status={{ tone: "warning", label: i18n.text(messages.unavailable) }} />;
  return <CardHeader status={boardHeaderStatus(i18n, data.counts)} summary={boardSummaryText(i18n, data.counts)} />;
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
  onOpenTask(id: string, composer?: ComposerMode): void;
}) {
  const i18n = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(full.state.goal ?? "");
  const [newTaskStatus, setNewTaskStatus] = useState<BoardStatus | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  const { ref, invoke } = useRendererResource();
  const { run, pending } = useBoardMutation(invoke, { onError: message => { toast.error(message); } });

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
    const upstreamIds = new Set(hovered?.blockedBy ?? []);
    const downstreamIds = new Set(blocksMap.get(hoveredTaskId) ?? []);
    // A task without relations highlights nothing, so the rest of the board stays still.
    if (!upstreamIds.size && !downstreamIds.size) return { hoveredId: null, upstreamIds, downstreamIds };
    return { hoveredId: hoveredTaskId, upstreamIds, downstreamIds };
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

  const renderCard = (task: BoardTask, showGroup = true) => (
    <PipelineTaskCard
      key={task.id}
      board={ref}
      task={task}
      derived={derivedById.get(task.id)!}
      waitingOn={derivedById.get(task.id)!.isDependencyBlocked ? waitingDependencies(task, taskMap) : []}
      groupTitle={showGroup && task.groupId ? (groupById.get(task.groupId)?.title ?? task.groupId) : null}
      topology={topology}
      onHover={setHoveredTaskId}
      onOpen={onOpenTask}
      onTransition={transitionTask}
    />
  );

  const swimlaneRows = useMemo(() => {
    if (!isWide || !retained.swimlanes || state.groups.length === 0) return [];
    const grouped = tasksByGroup(filteredTasks);
    const lanes: SwimlaneRow[] = [];
    for (const group of state.groups) {
      if (effectiveGroupFilter !== "__all__" && effectiveGroupFilter !== group.id) continue;
      lanes.push({
        id: group.id,
        title: `${group.id} · ${group.title}`,
        tasks: grouped.get(group.id) ?? [],
      });
    }
    if (effectiveGroupFilter === "__all__" || effectiveGroupFilter === "__ungrouped__") {
      const ungrouped = grouped.get(null) ?? [];
      if (ungrouped.length || effectiveGroupFilter === "__ungrouped__") {
        lanes.push({ id: "__ungrouped__", title: i18n.text(messages.ungrouped), tasks: ungrouped });
      }
    }
    return lanes;
  }, [isWide, retained.swimlanes, state.groups, effectiveGroupFilter, filteredTasks, i18n]);

  const filterLabels = [
    retained.quickFilter !== "all" ? i18n.text(quickFilterLabels[retained.quickFilter]) : null,
    effectiveGroupFilter === "__ungrouped__" ? i18n.text(messages.ungrouped)
      : effectiveGroupFilter !== "__all__" ? (groupById.get(effectiveGroupFilter)?.title ?? effectiveGroupFilter) : null,
  ].filter((label): label is string => label !== null);
  const summary = [...filterLabels, boardSummaryText(i18n, full.counts)].join(" · ");
  const narrowTodoOpen = retained.narrowTodoOpen ?? (inProgressTasks.length === 0 && reviewTasks.length === 0);
  const canSwimlane = isWide && state.groups.length > 0;

  const cancelGoal = () => { setEditingGoal(false); setGoalDraft(state.goal ?? ""); };

  return <div ref={containerRef} className={sharedStyles.fillColumn}>
    <CardHeader
      status={boardHeaderStatus(i18n, full.counts)}
      summary={summary}
      actions={<>
        <DropdownMenu>
          <IconButton label={i18n.text(messages.filter)} asChild>
            <DropdownMenuTrigger className={cn(filterLabels.length > 0 && sharedStyles.primaryText)}>
              <ListFilter />
            </DropdownMenuTrigger>
          </IconButton>
          <DropdownMenuContent align="end" className={styles.filterMenu}>
            <DropdownMenuLabel>{i18n.text(messages.fieldStatus)}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={retained.quickFilter}
              onValueChange={val => onChangeRetained({ quickFilter: val as QuickFilter })}>
              <DropdownMenuRadioItem value="all">{i18n.text(messages.filterAll)}</DropdownMenuRadioItem>
              {(["ready", "review", "blocked"] as const).map(key => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {i18n.text(quickFilterLabels[key])}
                  <span className={styles.filterCount}>{full.counts[key]}</span>
                </DropdownMenuRadioItem>
              ))}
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
                      <span className={sharedStyles.truncate}>{group.id} · {group.title}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </>
            )}
            {canSwimlane && (
              <>
                <DropdownMenuSeparator />
                <ActionMenuToggleItem checked={retained.swimlanes}
                  onCheckedChange={checked => onChangeRetained({ swimlanes: checked })}>
                  {i18n.text(messages.swimlanes)}
                </ActionMenuToggleItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <IconButton label={i18n.text(messages.manageGroups)} onClick={() => setGroupsOpen(true)}>
          <Layers />
        </IconButton>

        <IconButton label={i18n.text(messages.newTask)} onClick={() => setNewTaskStatus("todo")}>
          <Plus />
        </IconButton>
      </>}
    />

    <div className={styles.goalBanner}>
      {editingGoal ? (
        <form className={styles.goalForm} onSubmit={event => { event.preventDefault(); void saveGoal(); }}>
          <Input autoFocus value={goalDraft} onChange={event => setGoalDraft(event.target.value)}
            aria-label={i18n.text(messages.goal)} placeholder={i18n.text(messages.goalPlaceholder)} disabled={pending} className={styles.goalInput}
            onKeyDown={event => { if (event.key === "Escape") cancelGoal(); }} />
          <StatefulIconButton type="submit" size="icon-sm" label={i18n.text(messages.save)} busy={pending}>
            <Check />
          </StatefulIconButton>
          <IconButton type="button" size="icon-sm" label={i18n.text(commonMessages.cancel)} disabled={pending} onClick={cancelGoal}>
            <X />
          </IconButton>
        </form>
      ) : (
        <div className={styles.goalRow}>
          <p className={cn("type-caption", styles.goalText, state.goal && sharedStyles.foreground)} title={state.goal ?? undefined}>
            {state.goal ?? i18n.text(messages.goalEmpty)}
          </p>
          <IconButton size="icon-xs" label={i18n.text(messages.editGoal)} onClick={() => setEditingGoal(true)}>
            <PenLine />
          </IconButton>
        </div>
      )}
      <SegmentedPipelineBar counts={full.counts} />
    </div>

    {state.tasks.length === 0 ? (
      <EmptyState className={styles.emptyBoard} icon={<FolderKanban />} label={i18n.text(messages.emptyBoard)} />
    ) : filteredTasks.length === 0 ? (
      <EmptyState className={styles.emptyBoard} icon={<ListFilter />} label={i18n.text(messages.noFilterMatches)} />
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

    <DialogSlot>{newTaskStatus && (
      <NewTaskDialog
        groups={state.groups}
        tasks={state.tasks}
        recipients={full.recipients}
        defaultGroupId={effectiveGroupFilter !== "__all__" && effectiveGroupFilter !== "__ungrouped__" ? effectiveGroupFilter : null}
        defaultStatus={newTaskStatus}
        onClose={() => setNewTaskStatus(null)}
      />
    )}</DialogSlot>

    <DialogSlot>{groupsOpen && (
      <GroupsDialog groups={state.groups} tasks={state.tasks} onClose={() => setGroupsOpen(false)} />
    )}</DialogSlot>
  </div>;
}

export function BoardCard({ data }: { data: BoardCardData }) {
  const i18n = useI18n();
  // Availability is authoritative even while presentation is paused. Unmount the old read and its actions.
  if (data.unavailable) return <EmptyState className={styles.emptyBoard} icon={<AlertTriangle />} label={i18n.text(messages.unreadableHistory)} />;
  return <AvailableBoard data={data} />;
}

function AvailableBoard({ data }: { data: BoardCardData }) {
  const object = useRendererResource();
  const calls = useRendererCalls();
  const i18n = useI18n();

  const retainedRef = object.retained.get("asterism.builtin/board-view", defaultRetained);
  const [retained, setRetained] = useState<RetainedBoardView>(() => ({ ...retainedRef }));
  const [full, setFull] = useState<BoardFullView | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Focus moves into the details, and a requested composer opens, only when the user opens a task rather than when a retained selection is restored. */
  const [opened, setOpened] = useState<{ composer: ComposerMode | null } | null>(null);
  const direction = useRef<1 | -1>(1);
  const loadedRef = useRef(false);
  const observed = usePresentedObservation(() => data);

  const patchRetained = (patch: Partial<RetainedBoardView>) => {
    Object.assign(retainedRef, patch);
    setRetained(current => ({ ...current, ...patch }));
  };

  useEffect(() => {
    if (!observed) return;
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
  }, [calls, object.ref, observed?.latestRecordId, observed?.counts.total, observed?.groupCount, observed?.recipientStamp, i18n]);

  const selectTask = (id: string | null, composer: ComposerMode | null = null) => {
    direction.current = id === null ? -1 : 1;
    patchRetained({ selectedTaskId: id });
    setOpened(id !== null ? { composer } : null);
  };

  if (!full) {
    return <div className={cn("nodrag nopan", sharedStyles.fillColumn)}>
      <BoardHeader data={data} />
      {error
        ? <EmptyState className={styles.emptyBoard} icon={<AlertTriangle />} label={error} />
        : <div className={styles.loadingState}><Spinner className={sharedStyles.muted} /></div>}
    </div>;
  }

  return <div className={cn("nodrag nopan", styles.boardShell)}>
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={retained.selectedTaskId ? `task:${retained.selectedTaskId}` : "board"} direction={direction.current}>
        {retained.selectedTaskId ? (
          <TaskDetail
            resource={object.ref}
            invoke={object.invoke}
            taskId={retained.selectedTaskId}
            state={full.state}
            recipients={full.recipients}
            focus={opened !== null}
            initialComposer={opened?.composer ?? null}
            back={() => selectTask(null)}
            onSelectTask={id => selectTask(id)}
          />
        ) : (
          <BoardMainPage
            full={full}
            retained={retained}
            onChangeRetained={patchRetained}
            onOpenTask={(id, composer) => selectTask(id, composer ?? null)}
          />
        )}
      </SlidePage>
    </AnimatePresence>
  </div>;
}
