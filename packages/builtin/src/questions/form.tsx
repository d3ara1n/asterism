import { TooltipHint, Button, IconButton, Textarea, Field, FieldDescription, FieldLabel, StatusText, StatefulButton, ScrollArea } from "@asterism-app/sdk/ui";
import { useLayoutEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Maximize2, MessageSquarePlus, Pencil, Send } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { AgentScrollArea } from "@asterism-app/builtin-api/renderer";
import { questionMessages as messages } from "../messages/questions";
import { answerIssue } from "./answers";
import { AnswerSummary } from "./answer-summary";
import type { Question, Submission } from "./contract";
import { draftSubmission, type QuestionDraft } from "./drafts";
import { QuestionFields } from "./question-fields";
import { submissionRows } from "./summary";
import shared from "../shared/shared.module.css";
import styles from "./questions.module.css";

/** Only the body scrolls in bounded surfaces. Navigation and submission remain reachable. */
export function QuestionForm({ questions, draft, update, answer, cancel, busy, failed, invalidId, setInvalidId, layout, onEnlarge }: {
  questions: Question[]; draft: QuestionDraft; update(value: QuestionDraft): void;
  answer(value: Submission): void; cancel(): void; busy: boolean; failed: boolean;
  invalidId: string | null; setInvalidId(id: string | null): void; layout: "inline" | "expanded" | "island"; onEnlarge?(): void;
}) {
  const i18n = useI18n();
  const messageId = useId();
  const region = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const review = draft.page >= questions.length;
  const question = questions[draft.page];
  const submission = draftSubmission(questions, draft);
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    if (layout === "island") region.current?.querySelector('nav [aria-current="step"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [draft.page, layout]);
  const navigate = (page: number) => update({ ...draft, page });
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    if (!review) { navigate(questions.length); return; }
    const invalid = questions.findIndex((question, index) => answerIssue(question, submission.answers[index]));
    if (invalid !== -1) {
      setInvalidId(questions[invalid]!.id); navigate(invalid);
      requestAnimationFrame(() => {
        const target = region.current?.querySelector<HTMLElement>('[aria-invalid="true"] button, button[aria-invalid="true"], textarea[aria-invalid="true"]');
        (target ?? region.current)?.focus({ preventScroll: layout !== "island" });
      });
      return;
    }
    setInvalidId(null);
    answer(submission);
  };
  const content: ReactNode = <div key={layout === "island" ? draft.page : undefined} className={styles.formContent}>
    {question && <QuestionFields key={question.id} question={question} value={draft.answers[draft.page]!}
      update={value => { setInvalidId(null); update({ ...draft, answers: draft.answers.map((answer, index) => index === draft.page ? value : answer) }); }}
      invalid={invalidId === question.id} />}
    {review && <div className={shared.toolStackSpacious}>
      <p className="type-section">{i18n.text(messages.review)}</p>
      <AnswerSummary rows={submissionRows(questions, submission)} action={index =>
        <Button type="button" size="xs" variant="ghost" onClick={() => navigate(index)}><Pencil />{i18n.text(messages.edit)}</Button>} />
    </div>}
    {review && (draft.messageOpen ? <Field>
      <FieldLabel htmlFor={messageId}>{i18n.text(messages.message)}</FieldLabel>
      <FieldDescription>{i18n.text(messages.messageHint)}</FieldDescription>
      <Textarea id={messageId} rows={2} value={draft.message} onChange={event => update({ ...draft, message: event.target.value })} />
    </Field> : <Button type="button" variant="ghost" size="sm" className={styles.addMessageButton} onClick={() => update({ ...draft, messageOpen: true })}>
      <MessageSquarePlus />{i18n.text(messages.message)}
    </Button>)}
  </div>;
  return <div ref={region} tabIndex={-1} className={styles.formRegion} aria-label={i18n.text(messages.navigation)}>
    <form onSubmit={submit} onKeyDown={event => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
    }}>
      <fieldset disabled={busy} className={styles.formFieldset}>
        <ScrollArea orientation="horizontal"><nav className={styles.stepNav} aria-label={i18n.text(messages.navigation)}>
          {questions.map((item, index) => {
            const status = submission.answers[index]?.status === "skipped" ? "skipped" : answerIssue(item, submission.answers[index]) ? "pending" : "answered";
            return <TooltipHint key={item.id} content={`${item.question} · ${i18n.text(messages[status])}`}><Button type="button" size="xs" variant={index === draft.page ? "selected" : "ghost"}
              className={styles.stepButton} aria-current={index === draft.page ? "step" : undefined} onClick={() => navigate(index)}>
              <StatusText tone={status === "answered" ? "success" : "neutral"}><span className={shared.srOnly}>{i18n.text(messages[status])} · </span>
                <span className={styles.stepLabel}>{index + 1}. {item.label ?? item.question}</span>
              </StatusText>
            </Button></TooltipHint>;
          })}
          <Button type="button" size="xs" variant={review ? "selected" : "ghost"} aria-current={review ? "step" : undefined}
            onClick={() => navigate(questions.length)}>{i18n.text(messages.review)}</Button>
        </nav></ScrollArea>
        {layout === "expanded"
          ? <AgentScrollArea ref={scroller} className={styles.expandedScroll}>{content}</AgentScrollArea>
          : layout === "island" ? <div ref={scroller} className={styles.islandScroll}>{content}</div>
          : <div className={shared.minW0}>{content}</div>}
        {failed && <StatusText tone="error">{i18n.text(messages.submitFailed)}</StatusText>}
        <div className={styles.formFooter}>
          <div className={styles.footerSecondary}>
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>{i18n.text(messages.cancel)}</Button>
            {onEnlarge && <IconButton type="button" label={i18n.text(messages.enlarge)} onClick={onEnlarge}><Maximize2 /></IconButton>}
          </div>
          <div className={styles.footerActions}>
            {question && !question.required && !draft.answers[draft.page]!.skipped && <Button type="button" size="sm" variant="ghost"
              onClick={() => { setInvalidId(null); update({ ...draft,
                answers: draft.answers.map((answer, index) => index === draft.page ? { ...answer, skipped: true } : answer),
                page: draft.page + 1,
              }); }}>{i18n.text(messages.skip)}</Button>}
            {draft.page > 0 && <Button type="button" size="sm" variant="outline" onClick={() => navigate(draft.page - 1)}>
              <ArrowLeft />{i18n.text(messages.previous)}
            </Button>}
            {!review ? <Button type="button" size="sm" onClick={() => navigate(draft.page + 1)}>
              {i18n.text(draft.page === questions.length - 1 ? messages.review : messages.next)}<ArrowRight />
            </Button> : <TooltipHint content="⌘ / Ctrl + Enter"><StatefulButton type="button" size="sm" busy={busy} onClick={() => submit()}>
              <Send />{i18n.text(messages.answer)}
            </StatefulButton></TooltipHint>}
          </div>
        </div>
      </fieldset>
    </form>
  </div>;
}
