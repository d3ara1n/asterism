import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog } from "radix-ui";
import { ArrowUp, ScanSearch, Square, X } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, Alert, AlertDescription, EmptyState, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, Message, MessageContent, Bubble, BubbleContent, StatusBadge, StatusText, MessageScroller, MessageScrollerButton, MessageScrollerItem, MessageScrollerProvider, commonMessages as uiMessages, Markdown, VirtualMessageList, cn } from "@asterism-app/sdk/ui";
import { peekMessages as messages } from "../../messages/peek";
import { WidgetMarkdownProvider } from "../../widget/provider";
import { commonMessages } from "../../messages/common";
import { conversationMessages } from "../../messages/conversation";
import type { PeekConversation, PeekTurn } from "./conversation";
import styles from "../agent.module.css";

import shared from "../../shared/shared.module.css";
/** Investigations accept no follow-up input while running; the composer becomes the phase and stop control. */
export function PeekPanel({ conversation, ready, onClose }: { conversation: PeekConversation; ready: boolean; onClose(): void }) {
  const i18n = useI18n();
  const { turns, draft, pending } = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => () => conversation.stop(), [conversation]);
  // Return focus to the input once a run settles, unless the user moved it elsewhere meanwhile.
  useEffect(() => {
    if (pending) return;
    const active = document.activeElement;
    if (active && active !== document.body && !form.current?.contains(active)) return;
    form.current?.querySelector<HTMLElement>("[data-slot=input-group-control]")?.focus({ preventScroll: true });
  }, [pending]);
  const phase = turns.at(-1)?.progress?.phase ?? "investigating";
  const send = () => { if (ready) void conversation.submit(draft); };
  return <div className={shared.fillColumn}>
    <div className={styles.peekHeader}>
      <Dialog.Title className={cn("type-label", shared.truncateGrow)}>{i18n.text(messages.explain)}</Dialog.Title>
      <Button variant="ghost" size="icon-sm" aria-label={i18n.text(uiMessages.close)} onClick={onClose}><X /></Button>
    </div>
    {turns.length === 0
      ? <EmptyState className={styles.peekEmpty} icon={<ScanSearch />} label={i18n.text(messages.question)} />
      : <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <PeekTimeline turns={turns} />
      </MessageScrollerProvider>}
    <form ref={form} className={styles.peekForm} onSubmit={event => { event.preventDefault(); send(); }}>
      <InputGroup>
        {pending
          ? <div className={styles.peekPendingStatus}>
            <span role="status" className={shared.minW0}><StatusText tone="progress">{i18n.text(messages[phase])}</StatusText></span>
          </div>
          : <InputGroupTextarea value={draft} rows={1} onChange={event => conversation.setDraft(event.target.value)}
            aria-label={i18n.text(messages.ask)} placeholder={i18n.text(messages.ask)} disabled={!ready}
            className={styles.peekTextarea}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                send();
              }
            }} />}
        <InputGroupAddon align="inline-end" className={styles.peekAddon}>
          {pending
            ? <InputGroupButton size="icon-xs" aria-label={i18n.text(conversationMessages.stop)} onClick={conversation.stop}><Square /></InputGroupButton>
            : <InputGroupButton type="submit" size="icon-xs" variant="default" disabled={!ready || !draft.trim()}
              aria-label={i18n.text(commonMessages.sendMessage)}><ArrowUp /></InputGroupButton>}
        </InputGroupAddon>
      </InputGroup>
    </form>
  </div>;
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

/** Each exchange marks its own non-successful outcome; a running turn streams without a marker. */
const PeekTurnView = memo(function PeekTurnView({ turn }: { turn: PeekTurn }) {
  const i18n = useI18n();
  const report = (turn.result?.data ?? turn.progress)?.report;
  const outcome = turn.result?.kind;
  return <div className={shared.toolStackSpacious}>
    <Message align="end"><MessageContent>
      <Bubble variant="muted"><BubbleContent className={styles.peekQuestion}>{turn.question}</BubbleContent></Bubble>
    </MessageContent></Message>
    {report && <WidgetMarkdownProvider><Markdown streaming={!turn.result}>{report}</Markdown></WidgetMarkdownProvider>}
    {(outcome === "partial" || outcome === "cancelled") && <div>
      <StatusBadge tone={outcome === "partial" ? "warning" : "neutral"}>{i18n.text(messages[outcome])}</StatusBadge>
    </div>}
    {turn.result?.kind === "failed" && <Alert variant="destructive">
      <AlertDescription>{turn.result.error.message}</AlertDescription>
    </Alert>}
  </div>;
});
