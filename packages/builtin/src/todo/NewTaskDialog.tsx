import { useId, useRef, useState } from "react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, StatefulButton, Input, Textarea, Field, FieldGroup, FieldLabel, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, commonMessages } from "@asterism-app/sdk/ui";
import { todoMessages as messages } from "../messages/todo";
import shared from "../shared/shared.module.css";
import { todoCreationSchema } from "./model";
import { TodoError, useTodoMutation } from "./ui";
import styles from "./todo.module.css";

const submitKeys = (event: React.KeyboardEvent) => event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing;

/** Enter in the title moves to the description; Cmd/Ctrl+Enter creates from either field. */
export function NewTaskDialog({ onClose, onCreated }: { onClose(): void; onCreated(): void }) {
  const i18n = useI18n(), id = useId();
  const [title, setTitle] = useState(""), [content, setContent] = useState("");
  const form = useRef<HTMLFormElement>(null), body = useRef<HTMLTextAreaElement>(null);
  const { pending, error, run } = useTodoMutation();
  const valid = todoCreationSchema.safeParse({ title, content }).success;
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent className={styles.newTaskDialog}>
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.newTask)}</DialogTitle>
        <DialogDescription className={shared.srOnly}>{i18n.text(messages.newTask)}</DialogDescription>
      </DialogHeader>
      <form ref={form} className={styles.newTaskForm} onSubmit={async event => {
        event.preventDefault();
        if (valid && await run({ action: "create", title: title.trim(), content })) { onCreated(); onClose(); }
      }}>
        <FieldGroup>
          <Field><FieldLabel htmlFor={`${id}-title`}>{i18n.text(messages.title)}</FieldLabel>
            <Input id={`${id}-title`} autoFocus required maxLength={160} disabled={pending} value={title}
              onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.key !== "Enter") return;
                event.preventDefault();
                if (event.metaKey || event.ctrlKey) form.current?.requestSubmit(); else body.current?.focus();
              }} />
          </Field>
          <Field><FieldLabel htmlFor={`${id}-content`}>{i18n.text(messages.content)}</FieldLabel>
            <Textarea ref={body} id={`${id}-content`} rows={8} className={styles.newTaskContent} disabled={pending} value={content}
              onChange={event => setContent(event.target.value)}
              onKeyDown={event => { if (submitKeys(event)) { event.preventDefault(); form.current?.requestSubmit(); } }} />
          </Field>
        </FieldGroup>
        <TodoError error={error} />
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{i18n.text(commonMessages.cancel)}</Button>
          <StatefulButton type="submit" busy={pending} disabled={!valid}>{i18n.text(commonMessages.create)}</StatefulButton>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
