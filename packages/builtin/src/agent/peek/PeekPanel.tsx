import { memo, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { ArrowUp, FileText, ScanSearch, Search, Square } from "lucide-react";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { createPeekClient } from "@asterism-app/builtin-api/renderer";
import type { PeekResult } from "@asterism-app/builtin-api/contracts";
import { Alert, AlertDescription, Button, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, StatusBadge, StatusIcon, StatusText, MessageScroller, MessageScrollerButton, MessageScrollerItem, MessageScrollerProvider, Markdown, VirtualMessageList, cn } from "@asterism-app/sdk/ui";
import { peekMessages as messages } from "../../messages/peek";
import { WidgetMarkdownProvider } from "../../widget/provider";
import { commonMessages } from "../../messages/common";
import { conversationMessages } from "../../messages/conversation";
import { Disclosure } from "../conversation/Disclosure";
import { createPeekConversation, type PeekConversation, type PeekTurn } from "./conversation";
import styles from "../agent.module.css";

import shared from "../../shared/shared.module.css";

const starterSuggestions = [
  messages.suggestionProgress,
  messages.suggestionLastStep,
  messages.suggestionDecisions,
] as const;

/** Ephemeral conversation investigator: starts focused on the question, then switches to a report stream with follow-ups. */
export function PeekPanel({ ready }: { ready: boolean }) {
  const i18n = useI18n();
  const object = useRendererResource();
  const [conversation] = useState<PeekConversation>(() => createPeekConversation(createPeekClient(object)));
  const { turns, draft, pending } = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => () => conversation.stop(), [conversation]);
  // Return focus to the input on mount and once a run settles, unless the user moved focus elsewhere meanwhile.
  useEffect(() => {
    if (pending) return;
    const active = document.activeElement;
    if (active && active !== document.body && !form.current?.contains(active)) return;
    form.current?.querySelector<HTMLElement>("[data-slot=input-group-control]")?.focus({ preventScroll: true });
  }, [pending, turns.length]);
  const phase = turns.at(-1)?.progress?.phase ?? "investigating";
  const submit = (text: string) => { if (ready) void conversation.submit(text); };

  if (turns.length === 0) {
    return <div className={styles.peekLandingScroll}>
      <div className={styles.peekLanding}>
        <div className={styles.peekHero}>
          <div aria-hidden="true" className={styles.peekHeroIcon}><ScanSearch size={18} /></div>
          <p className={cn("type-section", styles.peekHeroTitle)}>{i18n.text(messages.question)}</p>
        </div>
        <PeekComposer formRef={form} draft={draft} pending={false} phase={phase} ready={ready} rows={2}
          placeholder={i18n.text(messages.ask)}
          onDraft={conversation.setDraft} onSubmit={() => submit(draft)} onStop={conversation.stop} />
        <div className={styles.peekSuggestions}>
          {starterSuggestions.map(suggestion => {
            const text = i18n.text(suggestion);
            return <Button key={suggestion.id} type="button" variant="outline" size="sm"
              className={styles.peekSuggestion} disabled={!ready} onClick={() => submit(text)}>
              {text}
            </Button>;
          })}
        </div>
      </div>
    </div>;
  }

  return <div className={shared.fillColumn}>
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <PeekTimeline turns={turns} />
    </MessageScrollerProvider>
    <div className={styles.peekFollowUpBar}>
      <PeekComposer formRef={form} draft={draft} pending={pending} phase={phase} ready={ready} rows={1}
        placeholder={i18n.text(messages.askFollowUp)}
        onDraft={conversation.setDraft} onSubmit={() => submit(draft)} onStop={conversation.stop} />
    </div>
  </div>;
}

/** Investigations accept no follow-up input while running; the tray becomes the phase status and stop control. */
function PeekComposer({ formRef, draft, pending, phase, ready, rows, placeholder, onDraft, onSubmit, onStop }: {
  formRef: RefObject<HTMLFormElement | null>;
  draft: string; pending: boolean; phase: PeekResult["phase"]; ready: boolean; rows: number; placeholder: string;
  onDraft(value: string): void; onSubmit(): void; onStop(): void;
}) {
  const i18n = useI18n();
  return <form ref={formRef} className={styles.peekForm} onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    <div className={styles.peekTray}>
      <InputGroup className={styles.peekInputSheet}>
        {pending
          ? <div className={styles.peekPendingStatus}>
            <span role="status" className={shared.minW0}><StatusText tone="progress">{i18n.text(messages[phase])}</StatusText></span>
          </div>
          : <InputGroupTextarea value={draft} rows={rows} onChange={event => onDraft(event.target.value)}
            aria-label={placeholder} placeholder={placeholder} disabled={!ready}
            className={styles.peekTextarea}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                onSubmit();
              }
            }} />}
        <InputGroupAddon align="inline-end" className={styles.peekAddon}>
          {pending
            ? <InputGroupButton size="icon-xs" variant="default" className={styles.peekActionButton}
              aria-label={i18n.text(conversationMessages.stop)} onClick={onStop}>
              <Square className={styles.peekStopIcon} />
            </InputGroupButton>
            : <InputGroupButton type="submit" size="icon-xs" variant="default" className={styles.peekActionButton}
              disabled={!ready || !draft.trim()} aria-label={i18n.text(commonMessages.sendMessage)}>
              <ArrowUp />
            </InputGroupButton>}
        </InputGroupAddon>
      </InputGroup>
    </div>
  </form>;
}

/** Turns only append, so their index remains a stable identity as the last turn streams. */
function PeekTimeline({ turns }: { turns: readonly PeekTurn[] }) {
  const i18n = useI18n();
  const [focused, setFocused] = useState<number | null>(null);
  return <MessageScroller className={styles.peekScroller}>
    <VirtualMessageList data={turns}
      viewportProps={{ "aria-label": i18n.text(messages.title), className: styles.peekViewport }}
      contentClassName={styles.peekContent} keepMounted={focused === null ? [] : [focused]}>
      {(turn, index) => <MessageScrollerItem key={index} messageId={String(index)}
        className={cn(styles.peekTurnItem, index === 0 ? styles.peekTurnItemFirst : styles.peekTurnItemNext)}
        onFocusCapture={() => setFocused(index)}>
        <PeekTurnView turn={turn} />
      </MessageScrollerItem>}
    </VirtualMessageList>
    <MessageScrollerButton />
  </MessageScroller>;
}

type PeekQuery = PeekResult["queries"][number];

function describeQuery(query: PeekQuery): { kind: "search" | "list" | "read" | "readDetail"; term?: string } {
  const args = query.arguments && typeof query.arguments === "object" && !Array.isArray(query.arguments)
    ? query.arguments as Record<string, unknown> : null;
  if (query.tool === "read_records") {
    return { kind: args?.section === "detail" ? "readDetail" : "read" };
  }
  const term = typeof args?.query === "string" ? args.query.trim() : "";
  return term ? { kind: "search", term } : { kind: "list" };
}

/** Investigation trace: stays visible while active and folds away after completion when lookups occurred. */
function PeekActivityBlock({ data, settled }: { data: PeekResult | null; settled: boolean }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const queries = data?.queries ?? [];
  if (settled && queries.length === 0) return null;
  const phase = data?.phase ?? "investigating";
  const phaseLabel = i18n.text(messages[phase]);
  const summary = settled
    ? i18n.formatMessage(messages.activitySummary, { records: data?.snapshot.records ?? 0, queries: queries.length })
    : queries.length > 0
      ? i18n.formatMessage(messages.activityRunning, { phase: phaseLabel, queries: queries.length })
      : phaseLabel;
  return <Disclosure open={open} onOpenChange={setOpen} expandable={queries.length > 0}
    header={<span className={styles.peekActivityHeader}>
      {settled
        ? <ScanSearch aria-hidden="true" className={styles.peekActivityIcon} />
        : <StatusIcon tone="progress" className={styles.peekActivityIcon} />}
      <span className={cn("type-caption", shared.truncateGrow)}>{summary}</span>
    </span>}>
    <ul className={styles.peekQueryList}>
      {queries.map((query, index) => {
        const info = describeQuery(query);
        const label = info.kind === "search" ? i18n.text(messages.querySearch)
          : info.kind === "list" ? i18n.text(messages.queryList)
            : info.kind === "readDetail" ? i18n.text(messages.queryReadDetail)
              : i18n.text(messages.queryRead);
        return <li key={index} className={styles.peekQueryRow}>
          {info.kind === "read" || info.kind === "readDetail"
            ? <FileText aria-hidden="true" className={styles.peekQueryIcon} />
            : <Search aria-hidden="true" className={styles.peekQueryIcon} />}
          <span className={cn("type-caption", styles.peekQueryLabel)}>{label}</span>
          {info.term && <code className={cn("type-code", styles.peekQueryTerm)}>{info.term}</code>}
          {(info.kind === "search" || info.kind === "list") && <span className={cn("type-caption", styles.peekQueryMeta)}>
            {i18n.formatMessage(messages.queryHits, { count: query.records.length })}
          </span>}
        </li>;
      })}
    </ul>
  </Disclosure>;
}

/** Each exchange pairs the question with its optional investigation trace, report, and non-successful outcome marker. */
const PeekTurnView = memo(function PeekTurnView({ turn }: { turn: PeekTurn }) {
  const i18n = useI18n();
  const data = turn.result?.data ?? turn.progress;
  const report = data?.report;
  const outcome = turn.result?.kind;
  const settled = turn.result !== null;
  return <div className={styles.peekTurn}>
    <div className={styles.peekQuestionBlock}>
      <p className={cn("type-body", styles.peekQuestion)}>{turn.question}</p>
    </div>
    <PeekActivityBlock data={data} settled={settled} />
    {report && <div className={styles.peekReport}>
      <WidgetMarkdownProvider><Markdown streaming={!settled}>{report}</Markdown></WidgetMarkdownProvider>
    </div>}
    {(outcome === "partial" || outcome === "cancelled") && <div>
      <StatusBadge tone={outcome === "partial" ? "warning" : "neutral"}>{i18n.text(messages[outcome])}</StatusBadge>
    </div>}
    {turn.result?.kind === "failed" && <Alert variant="destructive">
      <AlertDescription>{turn.result.error.message}</AlertDescription>
    </Alert>}
  </div>;
});
