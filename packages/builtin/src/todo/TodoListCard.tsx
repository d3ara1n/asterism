import { DialogSlot, TooltipHint, VirtualList, IconButton, DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger, useDelayedBusy, Spinner, EmptyState, ItemGroup, ListRow, ListRowAction, cn } from "@asterism-app/sdk/ui";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import type { VirtualizerHandle } from "virtua";
import { Check, ListFilter, ListTodo, ListX, Plus, Undo2, UserRoundCheck } from "lucide-react";
import { CardHeader, useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { toast } from "sonner";
import { todoMessages as messages } from "../messages/todo";
import { SlidePage } from "../shared/slide-page";
import { usePresentedObservation } from "../shared/history-observation";
import type { TodoListCardData } from "./contract";
import type { TodoList, TodoSummary } from "./model";
import { DeleteListConfirm } from "./DeleteListConfirm";
import { NewTaskDialog } from "./NewTaskDialog";
import { TaskDetail } from "./TaskDetail";
import { ConfirmButton } from "../shared/confirm-button";
import { TodoError, TodoStatusIcon, actorName, formatMoment, useTodoMutation } from "./ui";
import { useTodoPages, type TodoFilterKey } from "./use-todo-pages";
import styles from "./todo.module.css";

import sharedStyles from "../shared/shared.module.css";
/** The row's next step in the lifecycle, revealed on hover or focus; the detail page offers every transition. */
function QuickAction({ todo }: { todo: TodoSummary }) {
  const i18n = useI18n();
  const { run, pending } = useTodoMutation(useRendererResource().invoke, { onError: error => { toast.error(i18n.text(error)); } });
  const showPending = useDelayedBusy(pending);
  const [label, Icon, input] = todo.status === "pending" ? [messages.claim, UserRoundCheck, { action: "claim", id: todo.id } as const]
    : todo.status === "in_progress" ? [messages.complete, Check, { action: "complete", id: todo.id } as const]
      : [messages.reopen, Undo2, { action: "reopen", id: todo.id } as const];
  return <TooltipHint content={i18n.text(label)}><ListRowAction aria-label={i18n.text(label)} aria-busy={pending || undefined}
    onClick={() => { if (!pending) void run(input); }}>
    {showPending ? <Spinner /> : <Icon />}
  </ListRowAction></TooltipHint>;
}

function TaskRow({ todo, onOpen }: { todo: TodoSummary; onOpen(): void }) {
  const i18n = useI18n();
  const facts = [todo.assignee && actorName(i18n, todo.assignee), formatMoment(i18n, todo.updatedAt)].filter(Boolean).join(" · ");
  return <ListRow size="sm" title={<span className={styles.taskTitle}>{todo.title}</span>} onOpen={onOpen} inactive={todo.status === "done"} tooltip={i18n.text(messages[todo.status])}
    media={<TodoStatusIcon status={todo.status} tooltip={false} />}
    contentClassName={styles.taskRowContent} description={facts} actions={<QuickAction todo={todo} />} />;
}

function ListPage({ list, latest, filter, onFilter, onOpen }: {
  list: TodoList; latest: number; filter: TodoFilterKey; onFilter(filter: TodoFilterKey): void; onOpen(id: string): void;
}) {
  const i18n = useI18n();
  const { pages, error, loadingMore, loadMore } = useTodoPages(filter, latest);
  const [creating, setCreating] = useState(false), [deleting, setDeleting] = useState(false);
  const scroller = useRef<VirtualizerHandle>(null);
  const counts = { open: list.counts.pending + list.counts.in_progress, done: list.counts.done, all: list.counts.pending + list.counts.in_progress + list.counts.done };
  const reachEnd = () => {
    const handle = scroller.current;
    if (handle && handle.scrollOffset + handle.viewportSize >= handle.scrollSize - 120) loadMore();
  };
  return <div className={sharedStyles.fillColumn}>
      <CardHeader summary={i18n.formatMessage(messages.filterSummary, { filter, count: counts[filter] })} actions={<>
        <DropdownMenu>
          <IconButton label={i18n.text(messages.status)} asChild><DropdownMenuTrigger><ListFilter /></DropdownMenuTrigger></IconButton>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup value={filter} onValueChange={value => onFilter(value as TodoFilterKey)}>
              {(["open", "done", "all"] as const).map(key => <DropdownMenuRadioItem key={key} value={key}>
                {i18n.text(messages[key])}<span className={styles.filterCount}>{counts[key]}</span>
              </DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <IconButton label={i18n.text(messages.newTask)} onClick={() => setCreating(true)}><Plus /></IconButton>
        <ConfirmButton label={i18n.text(messages.deleteList)} icon={<ListX />} open={deleting} onOpenChange={setDeleting}>
          {deleting && <DeleteListConfirm list={list} onClose={() => setDeleting(false)} />}
        </ConfirmButton>
      </>} />
      <TodoError error={error} className={styles.listError} />
      {!pages ? !error && <div className={styles.loadingState}><Spinner className={sharedStyles.muted} /></div>
        : pages.todos.length === 0 ? <EmptyState className={styles.emptyState} icon={<ListTodo />} label={i18n.text(messages.noTasks)} />
          : <ItemGroup className={styles.taskListGroup}>
            <VirtualList ref={scroller} data={pages.todos} onScroll={reachEnd} viewportClassName={styles.taskListViewport}>
              {todo => <TaskRow key={todo.id} todo={todo} onOpen={() => onOpen(todo.id)} />}
            </VirtualList>
            {loadingMore && <Spinner className={styles.loadingMoreSpinner} />}
          </ItemGroup>}
      <DialogSlot>{creating && <NewTaskDialog onClose={() => setCreating(false)} onCreated={() => { if (filter === "done") onFilter("open"); }} />}</DialogSlot>
    </div>;
}

/** Collapsed title bar: unfinished work, or an unavailable list. The list page replaces it with its filter and actions. */
export function TodoListHeader({ data }: { data: TodoListCardData }) {
  const i18n = useI18n();
  if (!data.list) return <CardHeader status={{ tone: "warning", label: i18n.text(messages.unavailable) }} />;
  const open = data.list.counts.pending + data.list.counts.in_progress;
  return <CardHeader summary={i18n.formatMessage(messages.filterSummary, { filter: "open", count: open })} />;
}

export function TodoListCard({ data }: { data: TodoListCardData }) {
  const object = useRendererResource(), i18n = useI18n();
  const retained = object.retained.get("asterism.builtin/todo-view", () => ({ id: null as string | null, filter: "open" as TodoFilterKey }));
  const [selected, setSelected] = useState(retained.id), [filter, setFilter] = useState(retained.filter);
  // Only automatic refresh follows presentation. Keep list availability, filter actions and pagination live.
  const latest = usePresentedObservation(() => data.latest);
  /** Focus moves into the details only when the user opens them, not when a retained selection is restored. */
  const [opened, setOpened] = useState(false);
  const direction = useRef<1 | -1>(1);
  const select = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    retained.id = id; setSelected(id); setOpened(id !== null);
  };
  if (!data.list) return <EmptyState className={styles.emptyState} icon={<ListX />} label={i18n.text(messages.unavailable)} />;
  if (latest === null) return null;
  return <div className={cn("nodrag nopan", styles.cardRoot)}>
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <SlidePage key={selected ? `task:${selected}` : "list"} direction={direction.current}>
        {selected ? <TaskDetail id={selected} latest={latest} focus={opened} resource={object.ref} invoke={object.invoke} back={() => select(null)} />
          : <ListPage list={data.list} latest={latest} filter={filter} onOpen={select}
            onFilter={value => { retained.filter = value; setFilter(value); }} />}
      </SlidePage>
    </AnimatePresence>
  </div>;
}
