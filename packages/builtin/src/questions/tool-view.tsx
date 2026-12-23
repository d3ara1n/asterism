import { MessageCircleQuestion } from "lucide-react";
import type { Json } from "@asterism-app/sdk/contracts";
import { toolRenderer, useI18n, type ToolExecutionRenderProps, type ToolResultRenderProps } from "@asterism-app/sdk/renderer";
import { StatusText, ToolHeader, ToolScrollArea, cn } from "@asterism-app/sdk/ui";
import { questionMessages as messages } from "../messages/questions";
import { AnswerSummary } from "./answer-summary";
import { askUserArgs, AskUserResult, type Answer, type Question } from "./contract";
import { QuestionPanel } from "./panel";
import { questionTitles } from "./preview";
import { resultRows } from "./summary";

import shared from "../shared/shared.module.css";
type ExecutionProps = ToolExecutionRenderProps<Answer>;
type ResultProps = ToolResultRenderProps<Answer>;

/** Only validated inputs supply form controls and additional option details. */
function parseQuestions(args: Json): Question[] | null {
  const parsed = askUserArgs.safeParse(args);
  return parsed.success ? parsed.data.questions : null;
}
/** Answering is available once the waiting instance identity has been published during execution. */
function waitingRequest(props: ExecutionProps): string | null {
  const data = props.result?.data;
  return props.phase === "executing" && data && "requestId" in data ? data.requestId : null;
}

function ExecutionHeader({ phase, args }: ExecutionProps) {
  const i18n = useI18n();
  return <ToolHeader label={i18n.text(messages.navigation)} summary={questionTitles(args)[0]}
    meta={i18n.text(phase === "ready" ? messages.queued : messages.waiting)} />;
}
function ResultHeader({ args, result }: ResultProps) {
  const i18n = useI18n();
  const data = result.data;
  const meta = data && "answers" in data && data.answers.length > 0
    ? i18n.formatMessage(messages.answeredCount, { done: data.answers.filter(answer => answer.status === "answered").length, total: data.answers.length })
    : undefined;
  return <ToolHeader label={i18n.text(messages.navigation)} summary={questionTitles(args)[0]} meta={meta} />;
}

function Titles({ args }: { args: Json }) {
  return <div className={shared.toolStack}>
    {questionTitles(args).map((title, index) => <p key={index} className={cn("type-body", shared.preWrap)}>{title}</p>)}
  </div>;
}
function ExecutionBody(props: ExecutionProps) {
  const requestId = waitingRequest(props);
  const questions = parseQuestions(props.args);
  if (requestId && questions) return <QuestionPanel requestId={requestId} questions={questions} />;
  return <Titles args={props.args} />;
}
function IslandQuestion(props: ExecutionProps) {
  const requestId = waitingRequest(props);
  const questions = parseQuestions(props.args);
  return requestId && questions ? <QuestionPanel key={requestId} requestId={requestId} questions={questions} island /> : null;
}
function ResultBody({ args, result }: ResultProps) {
  const i18n = useI18n();
  const data = result.data;
  if (data && "answers" in data) return <ToolScrollArea><AnswerSummary rows={resultRows(parseQuestions(args), data)} message={data.message} /></ToolScrollArea>;
  return <div className={shared.toolStackSpacious}>
    <Titles args={args} />
    <StatusText tone="neutral">{i18n.text(result.kind === "cancelled" ? messages.cancelled : messages.unanswered)}</StatusText>
  </div>;
}

/** Argument filling uses the default view; the execution body is the answer UI, which becomes a read-only receipt in place after submission. */
export const questionToolRenderer = toolRenderer(AskUserResult, {
  label: messages.navigation, icon: <MessageCircleQuestion size={14} />,
  execution: { headerRenderer: ExecutionHeader, bodyRenderer: ExecutionBody, islandRenderer: IslandQuestion,
    attention: props => waitingRequest(props) !== null },
  result: { headerRenderer: ResultHeader, bodyRenderer: ResultBody },
});
