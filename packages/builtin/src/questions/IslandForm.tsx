import { useId, useLayoutEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, MessageSquarePlus, Sparkle } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, IconButton, Markdown, StatefulButton, StatusText, Textarea } from "@asterism-app/sdk/ui";
import { questionMessages as messages } from "../messages/questions";
import { answerIssue } from "./answers";
import type { Question } from "./contract";
import { draftSubmission, type AnswerDraft } from "./drafts";
import type { QuestionControls } from "./panel";
import styles from "./island.module.css";

function Choices({ question, value, change }: {
  question: Exclude<Question, { type: "text" }>;
  value: AnswerDraft;
  change(patch: Partial<AnswerDraft>): void;
}) {
  const i18n = useI18n();
  const name = useId();
  const single = question.type === "single";
  const type = single ? "radio" : "checkbox";
  const custom = i18n.text(messages.custom);
  return <div className={styles.choices}>
    {question.options.map(option => {
      const recommended = question.recommendation?.optionId === option.id;
      return <div key={option.id}>
        <label className={styles.option}>
          <input type={type} name={name} checked={(!single || !value.custom) && value.selected.includes(option.id)}
            onChange={event => change(single ? { selected: [option.id], custom: false }
              : { selected: event.target.checked ? [...value.selected, option.id] : value.selected.filter(id => id !== option.id) })} />
          <span>
            {option.label}
            {recommended && <span className={styles.recommended}><Sparkle size={12} />{i18n.text(messages.recommended)}</span>}
            {option.description && <small>{option.description}</small>}
            {recommended && <small>{question.recommendation!.reason}</small>}
          </span>
        </label>
        {option.detail && <details className={styles.detail}>
          <summary aria-label={i18n.formatMessage(messages.detail, { option: option.label })}>{i18n.text(messages.details)}</summary>
          <Markdown>{option.detail}</Markdown>
        </details>}
      </div>;
    })}
    <div className={styles.custom}>
      <input type={type} name={name} aria-label={custom} checked={value.custom}
        onChange={event => change({ custom: event.target.checked })} />
      <Textarea rows={1} value={value.text} aria-label={custom} placeholder={i18n.text(messages.customPlaceholder)}
        onChange={event => change({ text: event.target.value, custom: true })} />
    </div>
  </div>;
}

export function IslandForm({ questions, draft, update, answer, cancel, busy, failed, invalidId, setInvalidId }: QuestionControls) {
  const i18n = useI18n();
  const { page } = draft;
  const question = questions[page]!;
  const value = draft.answers[page]!;
  const last = page === questions.length - 1;
  const submission = draftSubmission(questions, draft);
  const invalid = questions.findIndex((item, index) => answerIssue(item, submission.answers[index]));
  const content = useRef<HTMLDivElement>(null);
  const noteId = useId();
  useLayoutEffect(() => {
    content.current?.scrollTo({ top: 0 });
  }, [page]);
  function change(patch: Partial<AnswerDraft>, next = page) {
    setInvalidId(null);
    update({ ...draft, page: next, answers: draft.answers.map((item, index) => index === page ? { ...item, ...patch } : item) });
  }
  function proceed() {
    if (busy) return;
    if (!last) update({ ...draft, page: page + 1 });
    else if (invalid !== -1) {
      setInvalidId(questions[invalid]!.id);
      update({ ...draft, page: invalid });
      content.current?.scrollTo({ top: 0 });
    } else answer(submission);
  }
  const kind = question.type === "single" ? messages.one : question.type === "multiple" ? messages.many : messages.text;
  return <form className={styles.form} onSubmit={event => { event.preventDefault(); proceed(); }}
    onKeyDown={event => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat) proceed();
    }}>
    <fieldset disabled={busy}>
      <div ref={content} className={styles.content}>
        <fieldset key={question.id} className={styles.page}>
          <legend>
            <span className={styles.meta}>
              {questions.length > 1 && <span>{page + 1} / {questions.length}</span>}
              {i18n.text(kind)} · {i18n.text(question.required ? messages.required : messages.optional)}
            </span>
            {question.question}
          </legend>
          {invalidId === question.id && <div role="alert"><StatusText tone="error">{i18n.text(messages.invalid)}</StatusText></div>}
          {question.context && <Markdown>{question.context}</Markdown>}
          {value.skipped ? <Button type="button" size="sm" variant="ghost" onClick={() => change({ skipped: false })}>
            {i18n.text(messages.skipped)} · {i18n.text(messages.resume)}
          </Button> : question.type === "text"
            ? <Textarea rows={3} value={value.text} aria-label={question.question} onChange={event => change({ text: event.target.value })} />
            : <Choices question={question} value={value} change={change} />}
        </fieldset>
      </div>
      {draft.messageOpen && <Textarea id={noteId} rows={2} aria-label={i18n.text(messages.message)}
        placeholder={i18n.text(messages.message)} value={draft.message}
        onChange={event => update({ ...draft, message: event.target.value })} />}
      {failed && <StatusText tone="error">{i18n.text(messages.submitFailed)}</StatusText>}
      <div className={styles.footer}>
        <Button type="button" size="xs" variant="ghost" onClick={cancel}>{i18n.text(messages.cancel)}</Button>
        <Button type="button" size="xs" variant="ghost" aria-expanded={draft.messageOpen} aria-controls={draft.messageOpen ? noteId : undefined}
          data-filled={!!draft.message.trim()} onClick={() => update({ ...draft, messageOpen: !draft.messageOpen })}>
          <MessageSquarePlus />{i18n.text(messages.note)}
        </Button>
        <div className={styles.actions}>
          {!question.required && !value.skipped && <Button type="button" size="xs" variant="ghost"
            onClick={() => change({ skipped: true }, last ? page : page + 1)}>{i18n.text(messages.skip)}</Button>}
          {page > 0 && <IconButton type="button" size="icon-xs" variant="ghost" label={i18n.text(messages.previous)}
            onClick={() => update({ ...draft, page: page - 1 })}><ArrowLeft /></IconButton>}
          <StatefulButton type="submit" size="sm" busy={busy} disabled={questions.length === 1 && invalid !== -1}>
            {i18n.text(last ? messages.answer : messages.next)}{last ? <ArrowUp /> : <ArrowRight />}
          </StatefulButton>
        </div>
      </div>
    </fieldset>
  </form>;
}
