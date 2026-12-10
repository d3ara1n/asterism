import { useEffect, useId, useRef, useState } from "react";
import { useI18n, useRendererCalls } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { Button, StatefulButton, Field, FieldLabel, PopoverDescription, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, cn, commonMessages } from "@asterism-app/sdk/ui";
import { todoMessages as messages } from "../messages/todo";
import shared from "../shared/shared.module.css";
import { BrowseTodoLists, DeleteSharedTodoList } from "./contract";
import type { TodoList } from "./model";
import { TodoError, todoFailure } from "./ui";
import styles from "./todo.module.css";

/** Popover body for deleting a shared list; a successful deletion leaves the bound card unavailable. */
export function DeleteListConfirm({ list, onClose }: { list: TodoList; onClose(): void }) {
  const i18n = useI18n(), calls = useRendererCalls(), id = useId();
  const [lists, setLists] = useState<TodoList[] | null>(null);
  const [target, setTarget] = useState("discard");
  const [error, setError] = useState<UiText | null>(null);
  const [pending, setPending] = useState(false);
  const gate = useRef(false);
  const unfinished = list.counts.pending + list.counts.in_progress;
  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(BrowseTodoLists, {}, { signal: controller.signal }).then(setLists, failure => {
      if (!controller.signal.aborted) setError(todoFailure(failure));
    });
    return () => controller.abort();
  }, [calls]);
  const others = lists?.filter(item => item.id !== list.id) ?? [];
  return <>
    <PopoverDescription>{i18n.text(messages.deleteWarning)}</PopoverDescription>
    {unfinished > 0 && others.length > 0 && <Field className={styles.compactField}>
      <FieldLabel htmlFor={id} className="type-label">{i18n.text(messages.openTasks)} · {unfinished}</FieldLabel>
      <Select value={target} onValueChange={setTarget} disabled={pending}>
        <SelectTrigger id={id} size="sm" className={styles.transferSelect}><SelectValue /></SelectTrigger>
        <SelectContent><SelectGroup>
          <SelectItem value="discard">{i18n.text(messages.discard)}</SelectItem>
          {others.map(item => <SelectItem key={item.id} value={item.id}>
            {i18n.formatMessage(messages.transfer, { title: item.title })}
            <span className={cn("type-caption", shared.tabular)}>{i18n.formatMessage(messages.listCounts, { open: item.counts.pending + item.counts.in_progress, done: item.counts.done })}</span>
          </SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </Field>}
    <TodoError error={error} />
    <div className={styles.confirmActions}>
      <Button size="sm" variant="ghost" disabled={pending} onClick={onClose}>{i18n.text(commonMessages.cancel)}</Button>
      <StatefulButton size="sm" variant="destructive" busy={pending} disabled={lists === null} onClick={async () => {
        if (gate.current) return;
        gate.current = true; setPending(true); setError(null);
        try {
          await calls.invoke(DeleteSharedTodoList, { listId: list.id, ...(target === "discard" ? {} : { transferOpenTodosTo: target }) }, {});
          onClose();
        } catch (failure) { setError(todoFailure(failure)); }
        finally { gate.current = false; setPending(false); }
      }}>{i18n.text(messages.deleteList)}</StatefulButton>
    </div>
  </>;
}
