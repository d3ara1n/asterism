import { useId, useRef, useState } from "react";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { FormDialog, Input, Textarea, Field, FieldGroup, FieldLabel, commonMessages } from "@asterism-app/sdk/ui";
import { todoMessages as messages } from "../messages/todo";
import { todoCreationSchema } from "./model";
import { useTodoMutation } from "./ui";
import styles from "./todo.module.css";

const submitKeys = (event: React.KeyboardEvent) => event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing;

/** Enter in the title moves to the description; Cmd/Ctrl+Enter creates from either field. */
export function NewTaskDialog({ onClose, onCreated }: { onClose(): void; onCreated(): void }) {
  const i18n = useI18n(), id = useId();
  const [title, setTitle] = useState(""), [content, setContent] = useState("");
  const form = useRef<HTMLFormElement>(null), body = useRef<HTMLTextAreaElement>(null);
  const { error, run } = useTodoMutation(useRendererResource().invoke);
  const valid = todoCreationSchema.safeParse({ title, content }).success;
  return <FormDialog size="form" title={messages.newTask} action={commonMessages.create} formRef={form}
    disabled={!valid} error={error} onClose={onClose} onSubmit={async () => {
      const created = await run({ action: "create", title: title.trim(), content });
      if (created) onCreated();
      return created;
    }}>
    {pending => <FieldGroup>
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
    </FieldGroup>}
  </FormDialog>;
}
