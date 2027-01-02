import { useMemo, useState, useSyncExternalStore } from "react";
import { useI18n, useRendererCalls, useRendererResource } from "@asterism-app/sdk/renderer";
import { AgentModal } from "@asterism-app/builtin-api/renderer";
import { Button, cn } from "@asterism-app/sdk/ui";
import { questionMessages as messages } from "../messages/questions";
import { answerIssue } from "./answers";
import { AnswerQuestion, CancelQuestion, type Question, type Submission } from "./contract";
import { draftSubmission, questionDrafts, type QuestionDraft } from "./drafts";
import { QuestionForm } from "./form";
import { IslandForm } from "./IslandForm";
import styles from "./questions.module.css";

export interface QuestionControls {
  questions: Question[];
  draft: QuestionDraft;
  update(value: QuestionDraft): void;
  answer(value: Submission): void;
  cancel(): void;
  busy: boolean;
  failed: boolean;
  invalidId: string | null;
  setInvalidId(id: string | null): void;
}

/**
 * Answer UI within the tool execution body; drafts are retained by waiting instance and survive entry unmounts or switches to the enlarged view.
 * While it waits, the form sits on a raised sheet inside the tool call, whose ring-tone line marks the block that needs the user.
 */
export function QuestionPanel({ requestId, questions, island = false }: { requestId: string; questions: Question[]; island?: boolean }) {
  const { ref } = useRendererResource();
  const calls = useRendererCalls();
  const i18n = useI18n();
  const entry = useMemo(() => questionDrafts.get(ref.sessionId, ref.id, { id: requestId, questions }), [ref.sessionId, ref.id, requestId]);
  const draft = useSyncExternalStore(entry.subscribe, entry.getSnapshot);
  const { busy, failed } = useSyncExternalStore(entry.subscribe, entry.getOperationSnapshot);
  const [invalidId, setInvalidId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const object = { id: ref.id, sessionId: ref.sessionId, kind: ref.kind };
  const controls = {
    questions, draft, update: entry.update, busy, failed, invalidId, setInvalidId,
    answer(value: Submission) {
      void entry.perform(async () => { await calls.invoke(AnswerQuestion, { id: requestId, submission: value }, { object }); });
    },
    cancel() {
      void entry.perform(async () => { await calls.invoke(CancelQuestion, { id: requestId }, { object }); });
    },
  };
  if (island) return <IslandForm {...controls} />;
  const submission = draftSubmission(questions, draft);
  const done = questions.filter((question, index) => !answerIssue(question, submission.answers[index])).length;
  const progress = i18n.formatMessage(messages.progress, { done, total: questions.length });
  const form = (large: boolean) => <QuestionForm {...controls} layout={large ? "expanded" : "inline"}
    onEnlarge={large ? undefined : () => setExpanded(true)} />;
  return <>
    {expanded ? <div className={styles.expandedNotice}>
      <p className="type-caption" aria-live="polite">{progress}</p>
      <Button type="button" variant="ghost" size="sm" onClick={() => setExpanded(false)}>{i18n.text(messages.return)}</Button>
    </div> : <div data-slot="question-sheet" className={cn("surface-inset", styles.sheet)}>{form(false)}</div>}
    <AgentModal open={expanded} onOpenChange={setExpanded} size="wide" title={messages.title} description={progress}>
      {expanded && form(true)}
    </AgentModal>
  </>;
}
