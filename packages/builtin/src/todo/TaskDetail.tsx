import type { z } from "zod";
import { ScrollArea, Markdown, ResourceSource, Button, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, PopoverDescription, Separator, Spinner, StatefulButton, StatefulIconButton, cn, commonMessages } from "@asterism-app/sdk/ui";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, FilePenLine, NotebookPen, Pencil, Trash2, Undo2, UserRoundCheck } from "lucide-react";
import { CardHeader, IslandPanel, useI18n, useOptionalRendererObject, useRendererCalls, useRendererIsland, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { referenceMarkdown, resourceUrl, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import { todoMessages as messages } from "../messages/todo";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import { SkillReferences } from "../skills/references";
import { MutateTodo, ReadTodoItem, todoItemLocation } from "./contract";
import { formatTodoMarkdown, type Todo } from "./model";
import { ConfirmButton } from "../shared/confirm-button";
import { TodoError, actorName, formatMoment, isNotFound, todoFailure, todoTones, useTodoMutation } from "./ui";
import styles from "./todo.module.css";

import sharedStyles from "../shared/shared.module.css";
const EditorIsland = lazy(() => import("../editor/EditorIsland").then(module => ({ default: module.EditorIsland })));

/** The current task, refreshed on list changes while the previous value stays on screen. */
function useTodo(resource: ResourceRef, id: string, latest: number) {
  const calls = useRendererCalls();
  const [state, setState] = useState<{ id: string; todo: Todo | null; gone: boolean; error: UiText | null }>({ id, todo: null, gone: false, error: null });
  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(ReadTodoItem, { id }, { object: resource, signal: controller.signal }).then(todo => {
      if (!controller.signal.aborted) setState({ id, todo, gone: false, error: null });
    }, failure => {
      if (controller.signal.aborted) return;
      setState(current => isNotFound(failure) ? { id, todo: null, gone: true, error: null }
        : { id, todo: current.id === id ? current.todo : null, gone: false, error: todoFailure(failure) });
    });
    return () => controller.abort();
  }, [calls, resource, id, latest]);
  return state.id === id ? state : { id, todo: null, gone: false, error: null };
}

/** Completion note composer that replaces the action bar; Cmd/Ctrl+Enter completes the task and Escape returns to the actions. */
function CompletionComposer({ todo, invoke, onSuccess, onDone }: { todo: Todo; invoke?: RendererResourceOpenContext["invoke"]; onSuccess?: () => void; onDone(): void }) {
  const i18n = useI18n();
  const [note, setNote] = useState("");
  const { run, pending, error } = useTodoMutation(undefined, { invoke, onSuccess });
  const submit = async () => {
    if (await run({ action: "complete", id: todo.id, ...(note.trim() ? { note } : {}) })) onDone();
  };
  const label = i18n.text(messages.complete);
  return <form className={styles.detailFooter} onSubmit={event => { event.preventDefault(); void submit(); }}>
    <TodoError error={error} />
    <InputGroup>
      <InputGroupTextarea autoFocus value={note} rows={2} aria-label={i18n.text(messages.completionNote)}
        placeholder={i18n.text(messages.completionNote)} disabled={pending}
        className={styles.completionInput}
        onChange={event => setNote(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDone(); }
          else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
        }} />
      <InputGroupAddon align="block-end" className={styles.completionActions}>
        <InputGroupButton size="xs" disabled={pending} onClick={onDone}>{i18n.text(commonMessages.cancel)}</InputGroupButton>
        <InputGroupButton type="submit" size="xs" variant="default" disabled={pending} aria-busy={pending}>
          {pending ? <Spinner /> : <Check />}{label}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  </form>;
}

function ActionBar({ todo, invoke, onSuccess, onComplete }: { todo: Todo; invoke?: RendererResourceOpenContext["invoke"]; onSuccess?: () => void; onComplete(): void }) {
  const i18n = useI18n();
  const { run, pending, error } = useTodoMutation(undefined, { invoke, onSuccess });
  const act = (action: "claim" | "release" | "reopen") => { void run({ action, id: todo.id }); };
  return <div className={styles.detailFooter}>
    <TodoError error={error} />
    <div className={styles.actionRow}>
      {todo.status !== "done" && <Button size="sm" disabled={pending} onClick={onComplete}><Check />{i18n.text(messages.complete)}</Button>}
      {todo.status === "pending" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("claim")}><UserRoundCheck />{i18n.text(messages.claim)}</Button>}
      {todo.status === "in_progress" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("release")}><Undo2 />{i18n.text(messages.release)}</Button>}
      {todo.status === "done" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("reopen")}><Undo2 />{i18n.text(messages.reopen)}</Button>}
      {pending && <Spinner className={sharedStyles.muted} />}
    </div>
  </div>;
}

export function TaskDetail({ id, latest, focus, back, resource: providedResource, invoke, onMutated }: {
  id: string; latest: number; focus: boolean; back(): void; resource?: ResourceRef; invoke?: RendererResourceOpenContext["invoke"]; onMutated?: () => void;
}) {
  const i18n = useI18n(), object = useOptionalRendererObject(), island = useRendererIsland(), navigation = useRendererResourceNavigation();
  const resource = providedResource ?? object?.ref;
  if (!resource) throw new Error("Todo TaskDetail requires a mounted object or resource reference.");
  const isIsland = !object && providedResource !== undefined;
  const { todo, gone, error } = useTodo(resource, id, latest);
  const [completing, setCompleting] = useState(false), [confirming, setConfirming] = useState(false);
  const [opening, setOpening] = useState<"content" | "completion" | null>(null), [openError, setOpenError] = useState<UiText | null>(null);
  const removal = useTodoMutation(undefined, { invoke, onSuccess: onMutated });
  /** The description and the completion note open in the same Markdown editor island, each saving through its own mutation. */
  const openEditor = async (origin: HTMLElement, field: "content" | "completion") => {
    if (!todo || opening) return;
    setOpening(field); setOpenError(null);
    const title = field === "content" ? todo.title : `${todo.title} · ${i18n.text(messages.completionNoteTitle)}`;
    try {
      await island.open({ key: `todo-${field}:${resource.sessionId}:${resource.id}:${todo.id}`, label: title, size: "content", origin,
        render: () => <Suspense fallback={<IslandPanel title={title}><Spinner /></IslandPanel>}>
          <EditorIsland title={title} filename={field === "content" ? "task.md" : "completion.md"}
            text={field === "content" ? todo.content : todo.completion?.note ?? ""} onSave={async text => {
              const input: z.input<typeof MutateTodo.schema> = field === "content"
                ? { action: "write", id: todo.id, content: text }
                : { action: "complete", id: todo.id, ...(text.trim() ? { note: text } : {}) };
              const execute = invoke ?? object?.invoke;
              if (!execute) throw new Error("Todo editor requires a mounted object or open-context invoke.");
              const receipt = await execute(MutateTodo, input);
              if (!receipt.ok) throw receipt.error;
              onMutated?.();
            }} />
        </Suspense> });
    } catch (failure) { setOpenError(todoFailure(failure)); }
    finally { setOpening(null); }
  };
  const edit = (origin: HTMLElement) => openEditor(origin, "content");
  const actions = todo && !gone && <>
    <DetailActionsMenu
      onCopyReference={() => referenceMarkdown(todo.title, resourceUrl(resource.id, todoItemLocation(todo.id)))}
      onCopyAll={() => formatTodoMarkdown(todo)}
      onOpenInIsland={!isIsland ? () => { void navigation.open(resource, todoItemLocation(todo.id)); } : undefined}
    />
    <StatefulIconButton label={i18n.text(messages.editContent)} busy={opening === "content"} disabled={opening !== null && opening !== "content"}
      onClick={event => { void edit(event.currentTarget); }}><Pencil /></StatefulIconButton>
    {todo.status === "done" && <StatefulIconButton label={i18n.text(messages.editCompletion)} busy={opening === "completion"} disabled={opening !== null && opening !== "completion"}
      onClick={event => { void openEditor(event.currentTarget, "completion"); }}><NotebookPen /></StatefulIconButton>}
    <ConfirmButton label={i18n.text(messages.deleteTask)} icon={<Trash2 />} open={confirming}
      onOpenChange={open => { if (open) removal.clearError(); if (open || !removal.pending) setConfirming(open); }}>
      <PopoverDescription>{i18n.text(messages.deleteTaskConfirm)}</PopoverDescription>
      <TodoError error={removal.error} />
      <div className={sharedStyles.confirmActions}>
        <Button size="sm" variant="ghost" disabled={removal.pending} onClick={() => setConfirming(false)}>{i18n.text(commonMessages.cancel)}</Button>
        <StatefulButton size="sm" variant="destructive" busy={removal.pending} onClick={async () => {
          if (await removal.run({ action: "delete", id: todo.id })) { setConfirming(false); back(); }
        }}>{i18n.text(messages.deleteTask)}</StatefulButton>
      </div>
    </ConfirmButton>
  </>;

  const content = <>
    <ScrollArea className={sharedStyles.fillY} contentClassName={styles.detailBody}>
      {gone ? <div className={styles.goneState}>
        <p className="type-caption">{i18n.text(messages.taskGone)}</p>
        {!isIsland && <Button size="sm" variant="outline" onClick={back}><ArrowLeft />{i18n.text(messages.back)}</Button>}
      </div>
        : !todo ? !error && <div className={styles.loadingState}><Spinner className={sharedStyles.muted} /></div>
          : <>
            <div className={sharedStyles.stackXs}>
              <h3 className={cn("type-section", styles.detailTitle)}>{todo.title}</h3>
              <p className="type-caption">{[
                todo.assignee && i18n.formatMessage(messages.assignedTo, { actor: actorName(i18n, todo.assignee) }),
                i18n.formatMessage(messages.createdBy, { actor: actorName(i18n, todo.createdBy) }),
                formatMoment(i18n, todo.createdAt),
              ].filter(Boolean).join(" · ")}</p>
            </div>
            {todo.content.trim()
              ? <div className={styles.selectableContent}><SkillReferences><Markdown>{todo.content}</Markdown></SkillReferences></div>
              : <Button size="sm" variant="ghost" className={styles.emptyContentAction} disabled={!!opening}
                onClick={event => { void edit(event.currentTarget); }}><FilePenLine />{i18n.text(messages.noContent)}</Button>}
            {todo.completion && <>
              <Separator />
              <section className={sharedStyles.stackSm}>
                <p className="type-label">{i18n.formatMessage(messages.completedBy, { actor: actorName(i18n, todo.completion.completedBy) })} · {formatMoment(i18n, todo.completion.completedAt)}</p>
                {todo.completion.note !== null && <div className={styles.selectableContent}><SkillReferences><Markdown>{todo.completion.note}</Markdown></SkillReferences></div>}
              </section>
            </>}
          </>}
      <TodoError error={error ?? openError} />
    </ScrollArea>

    {todo && !gone && (completing
      ? <CompletionComposer todo={todo} invoke={invoke} onSuccess={onMutated} onDone={() => setCompleting(false)} />
      : <ActionBar todo={todo} invoke={invoke} onSuccess={onMutated} onComplete={() => setCompleting(true)} />)}
  </>;

  if (isIsland) {
    return <IslandPanel title={todo?.title ?? id}
      description={todo && !gone ? i18n.text(messages[todo.status]) : undefined}
      source={<ResourceSource resource={resource} />} action={actions} layout="fill">
      {content}
    </IslandPanel>;
  }

  return <div className={cn("nodrag nopan", sharedStyles.fillColumn)}>
    <CardHeader page={{ title: todo?.title ?? "", backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
      status={todo && !gone ? { tone: todoTones[todo.status], label: i18n.text(messages[todo.status]), still: true } : undefined}
      actions={actions} />
    {content}
  </div>;
}

export function TodoTaskIsland({
  resource,
  id,
  invoke,
  subscribe,
}: {
  resource: ResourceRef;
  id: string;
  invoke: RendererResourceOpenContext["invoke"];
  subscribe: RendererResourceOpenContext["subscribe"];
}) {
  const island = useRendererIsland();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => { setVersion(value => value + 1); }, []);
  useEffect(() => subscribe(refresh), [subscribe, refresh]);
  return <TaskDetail id={id} latest={version} focus={false} resource={resource} invoke={invoke} onMutated={refresh}
    back={() => { void island.close(); }} />;
}
