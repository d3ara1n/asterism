import type { z } from "zod";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, FilePenLine, NotebookPen, Pencil, Trash2, Undo2, UserRoundCheck } from "lucide-react";
import { CardHeader, IslandPanel, useI18n, useOptionalRendererObject, useRendererCalls, useRendererIsland, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { referenceMarkdown, resourceUrl, type ResourceRef, type UiText } from "@asterism-app/sdk/contracts";
import { Markdown } from "@asterism-app/ui/markdown";
import { ResourceSource } from "@asterism-app/ui/reference-chip";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@asterism-app/ui/ui/input-group";
import { PopoverDescription } from "@asterism-app/ui/ui/popover";
import { Separator } from "@asterism-app/ui/ui/separator";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatefulButton, StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { todoMessages as messages } from "../messages/todo";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import { SkillReferences } from "../skills/references";
import { MutateTodo, ReadTodoItem, todoItemLocation } from "./contract";
import { formatTodoMarkdown, type Todo } from "./model";
import { ConfirmButton, TodoError, actorName, formatMoment, isNotFound, todoFailure, todoTones, useTodoMutation } from "./ui";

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
  return <form className="flex flex-col gap-2 border-t p-2" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <TodoError error={error} />
    <InputGroup>
      <InputGroupTextarea autoFocus value={note} rows={2} aria-label={i18n.text(messages.completionNote)}
        placeholder={i18n.text(messages.completionNote)} disabled={pending}
        className="max-h-40 min-h-0 py-2 text-xs md:text-xs"
        onChange={event => setNote(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDone(); }
          else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
        }} />
      <InputGroupAddon align="block-end" className="justify-end gap-1">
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
  return <div className="flex flex-col gap-2 border-t p-2">
    <TodoError error={error} />
    <div className="flex flex-wrap items-center gap-2">
      {todo.status !== "done" && <Button size="sm" disabled={pending} onClick={onComplete}><Check />{i18n.text(messages.complete)}</Button>}
      {todo.status === "pending" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("claim")}><UserRoundCheck />{i18n.text(messages.claim)}</Button>}
      {todo.status === "in_progress" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("release")}><Undo2 />{i18n.text(messages.release)}</Button>}
      {todo.status === "done" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("reopen")}><Undo2 />{i18n.text(messages.reopen)}</Button>}
      {pending && <Spinner className="text-muted-foreground" />}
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
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={removal.pending} onClick={() => setConfirming(false)}>{i18n.text(commonMessages.cancel)}</Button>
        <StatefulButton size="sm" variant="destructive" busy={removal.pending} onClick={async () => {
          if (await removal.run({ action: "delete", id: todo.id })) { setConfirming(false); back(); }
        }}>{i18n.text(messages.deleteTask)}</StatefulButton>
      </div>
    </ConfirmButton>
  </>;

  const content = <>
    <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-3 p-3">
      {gone ? <div className="flex flex-col items-center gap-3 py-6 text-center">
        <p className="type-caption">{i18n.text(messages.taskGone)}</p>
        {!isIsland && <Button size="sm" variant="outline" onClick={back}><ArrowLeft />{i18n.text(messages.back)}</Button>}
      </div>
        : !todo ? !error && <div className="flex justify-center py-6"><Spinner className="text-muted-foreground" /></div>
          : <>
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="type-section select-text break-words">{todo.title}</h3>
              <p className="type-caption">{[
                todo.assignee && i18n.formatMessage(messages.assignedTo, { actor: actorName(i18n, todo.assignee) }),
                i18n.formatMessage(messages.createdBy, { actor: actorName(i18n, todo.createdBy) }),
                formatMoment(i18n, todo.createdAt),
              ].filter(Boolean).join(" · ")}</p>
            </div>
            {todo.content.trim()
              ? <div className="select-text"><SkillReferences><Markdown>{todo.content}</Markdown></SkillReferences></div>
              : <Button size="sm" variant="ghost" className="self-start text-muted-foreground" disabled={!!opening}
                onClick={event => { void edit(event.currentTarget); }}><FilePenLine />{i18n.text(messages.noContent)}</Button>}
            {todo.completion && <>
              <Separator />
              <section className="flex flex-col gap-1.5">
                <p className="type-label">{i18n.formatMessage(messages.completedBy, { actor: actorName(i18n, todo.completion.completedBy) })} · {formatMoment(i18n, todo.completion.completedAt)}</p>
                {todo.completion.note !== null && <div className="select-text"><SkillReferences><Markdown>{todo.completion.note}</Markdown></SkillReferences></div>}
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

  return <div className="nodrag nopan flex min-h-0 flex-1 flex-col">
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
