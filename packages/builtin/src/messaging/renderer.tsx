import { toast } from "sonner";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { z } from "zod";
import type { VirtualizerHandle } from "virtua";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { Bell, BellOff, CornerUpLeft, Hash, Link2, List, MessageSquare, RefreshCw, Send, Settings, X } from "lucide-react";
import { CardHeader, cardRenderer, creationEntry, recordRenderer, useI18n, useRendererCalls, useRendererObject, useRendererSettings,
  type CreationInputProps, type I18n, type RendererModule, type RendererReceipt } from "@asterism-app/sdk/renderer";
import { messagingText, referenceMarkdown, resourceUrl, type MessagingConversation, type MessagingConnectionInfo, type MessagingMessage } from "@asterism-app/sdk/contracts";
import { MessageAttachments } from "../shared/attachments";
import { Message, MessageContent, MessageHeader } from "@asterism-app/ui/ui/message";
import { Bubble, BubbleContent } from "@asterism-app/ui/ui/bubble";
import { Marker, MarkerContent } from "@asterism-app/ui/ui/marker";
import { MessageScroller, MessageScrollerButton, MessageScrollerItem, MessageScrollerProvider,
  useMessageScroller, useMessageScrollerScrollable } from "@asterism-app/ui/ui/message-scroller";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Toggle } from "@asterism-app/ui/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@asterism-app/ui/ui/item";
import { VirtualList } from "@asterism-app/ui/ui/virtual-list";
import { VirtualMessageList } from "@asterism-app/ui/ui/virtual-message-list";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatusIcon, StatusText } from "@asterism-app/ui/ui/status";
import { ChoiceField, TextField } from "@asterism-app/ui/configuration-forms";
import { cn } from "@asterism-app/ui/utils";
import { CreationForm } from "../shared/creation-form";
import { clearResourceJump, requestResourceJump, usePendingResourceJump } from "../shared/resource-jump";
import { conversationsCard, chatCard } from "../shared/card-appearance";
import { editorMessages } from "../messages/editor";
import { messagingMessages as messages } from "../messages/messaging";
import { Conversations, Chat, CreateConversations, CreateChat, chatCreateSchema, ConversationsView, ChatView,
  BrowseConversations, ReadChat, SendChat, ChatMessageSent, ConfigureSubscription, SubscriptionChanged,
  chatMessageLocation, parseChatMessageLocation,
  type SubscriptionTarget, type ViewConnection, type ChatMessage } from "./contract";
import { subscriptionKey } from "./subscriptions";
import { chatEntries, chatEntryKey, chatReadingAnchorIndex } from "./timeline";
import { chatFiles, chatTexts, kindIcon, relativeTime, statusLabel, statusTone } from "./presentation";
import { messagingToolRenderers } from "./tool-views";

const addressTarget = (connectionId: string, address: { conversationId: string; threadId?: string }): SubscriptionTarget =>
  ({ connectionId, conversationId: address.conversationId, ...(address.threadId ? { threadId: address.threadId } : {}) });

function receiptError(i18n: I18n, receipt: RendererReceipt) {
  return receipt.ok ? null : receipt.error.display ? i18n.text(receipt.error.display) : receipt.error.message;
}
/**
 * Pending operations keyed by their target: an entry ignores repeated input while it runs,
 * and other controls stay usable, so one action does not disable the whole view.
 */
function useOperations() {
  const i18n = useI18n();
  const active = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, work: () => Promise<RendererReceipt | void>,
    reportError: (message: string) => void = setError): Promise<boolean> {
    if (active.current.has(key)) return false;
    active.current.add(key); setPending(new Set(active.current)); setError(null);
    try {
      const receipt = await work();
      const failure = receipt ? receiptError(i18n, receipt) : null;
      if (failure === null) setError(null);
      else reportError(failure);
      return failure === null;
    } catch (error) {
      reportError(error instanceof Error ? error.message : i18n.text(messages.failed));
      return false;
    } finally { active.current.delete(key); setPending(new Set(active.current)); }
  }
  return { pending: (key: string) => pending.has(key), error, run, clear: () => setError(null) };
}
/** One status line: the label, followed by failure details when present. */
function connectionStatusText(i18n: I18n, connection: Pick<MessagingConnectionInfo, "status" | "error">) {
  return [i18n.text(statusLabel[connection.status]), connection.error].filter(Boolean).join(" · ");
}
/** The Chat's connection and the account it speaks as; an unusable connection is the state to notice. */
function ChatHeader({ data }: { data: z.infer<typeof ChatView.schema> }) {
  const i18n = useI18n();
  const connection = data.connection ?? { status: "unavailable" as const };
  return <CardHeader summary={[data.connection?.name ?? data.connectionId, data.connection?.identity].filter(Boolean).join(" · ")}
    status={connection.status === "connected" ? undefined : { tone: statusTone[connection.status], label: connectionStatusText(i18n, connection) }} />;
}
/** Status that explains itself: failure details follow the label when present. */
function ConnectionStatus({ connection, showTooltip = true }: { connection: Pick<MessagingConnectionInfo, "status" | "error">; showTooltip?: boolean }) {
  const i18n = useI18n();
  const detail = connection.error;
  return <StatusText tone={statusTone[connection.status]} className="max-w-full">
    <TooltipHint content={showTooltip ? detail || undefined : undefined}><span className="truncate">{i18n.text(statusLabel[connection.status])}{detail ? ` · ${detail}` : ""}</span></TooltipHint>
  </StatusText>;
}
function NotifyToggle({ label, pressed, pending, onChange }: { label: string; pressed: boolean; pending: boolean; onChange(value: boolean): void }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Toggle size="sm" aria-label={label} aria-busy={pending || undefined} pressed={pressed} onPressedChange={onChange}
        className="text-muted-foreground data-[state=on]:text-foreground">
        {pending ? <Spinner aria-hidden="true" /> : pressed ? <Bell /> : <BellOff />}
      </Toggle>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}
function ErrorLine({ error }: { error: string | null }) {
  return error ? <p role="alert" className="type-caption px-1 text-destructive">{error}</p> : null;
}

const pageVariants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 8 }),
  center: { opacity: 1, x: 0, transition: { duration: 0.18, ease: [0, 0, 0.2, 1] } },
  exit: (direction: number) => ({ opacity: 0, x: direction * -8, transition: { duration: 0.1, ease: [0.4, 0, 1, 1] } } as const),
} as const;
/** Directional page transition: opening slides in from the right, going back slides toward it. */
function Page({ children, direction }: { children: ReactNode; direction: number }) {
  const present = useIsPresent(), reducedMotion = useReducedMotion();
  return <motion.div inert={!present} custom={direction} variants={pageVariants} initial={reducedMotion ? false : "enter"}
    animate={reducedMotion ? { opacity: 1, x: 0, transition: { duration: 0 } } : "center"}
    exit={reducedMotion ? { opacity: 0, x: 0, transition: { duration: 0 } } : "exit"}
    className="flex min-h-0 min-w-0 flex-1 flex-col">
    {children}
  </motion.div>;
}

/* ---------- Conversations: messaging providers, then a provider's observed conversations ---------- */

function ConversationsCard({ data }: { data: z.infer<typeof ConversationsView.schema> }) {
  const object = useRendererObject(), i18n = useI18n(), settings = useRendererSettings(), operations = useOperations();
  const retained = object.retained.get("asterism.builtin/conversations-selection", () => ({ id: null as string | null }));
  const [selectedId, setSelectedId] = useState(retained.id);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const direction = useRef<1 | -1>(1);
  const select = (id: string | null) => {
    direction.current = id === null ? -1 : 1;
    retained.id = id; setSelectedId(id); operations.clear();
  };
  const selected = data.connections.find(connection => connection.id === selectedId) ?? null;
  const focusedIndex = data.connections.findIndex(connection => connection.id === focusedId);
  const notify = (target: SubscriptionTarget, title: string, label: string) => {
    const key = subscriptionKey(target);
    return <NotifyToggle label={label} pending={operations.pending(key)}
      pressed={data.subscriptions.some(value => subscriptionKey(value) === key)}
      onChange={enabled => void operations.run(key, () => object.invoke(ConfigureSubscription, { target, enabled, title }))} />;
  };

  if (!data.connections.length) return <div className="nodrag nopan flex min-h-0 flex-1 flex-col justify-center p-3">
    <EmptyState icon={<MessageSquare />} label={i18n.text(messages.noConnections)}
      action={<Button size="sm" variant="outline" onClick={() => settings.openHost("providers")}>
        <Settings data-icon="inline-start" />{i18n.text(messages.openSettings)}</Button>} />
  </div>;
  return <div className="nodrag nopan relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <AnimatePresence initial={false} mode="popLayout" custom={direction.current}>
      <Page key={selected ? `connection:${selected.id}` : "list"} direction={direction.current}>
        {selected ? <ConnectionConversations connection={selected} back={() => select(null)} notify={notify} error={operations.error} />
          : <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
            <CardHeader />
            <ItemGroup className="min-h-0 flex-1"><VirtualList data={data.connections} keepMounted={focusedIndex >= 0 ? [focusedIndex] : []}>
              {connection => <div key={connection.id} onFocusCapture={() => setFocusedId(connection.id)}>
                <ListRow inactive={connection.status === "disabled"}
                  onOpen={() => select(connection.id)} mediaVariant="icon"
                  media={<StatusIcon tone={statusTone[connection.status]} className="size-4" />} title={connection.name}
                  description={[connection.identity, connection.providerLabel && i18n.text(connection.providerLabel)].filter(Boolean).join(" · ") || undefined}
                  tooltip={connection.status !== "connected" ? connection.error ?? undefined : undefined}
                  details={connection.status !== "connected" ? <ConnectionStatus connection={connection} showTooltip={false} /> : undefined}
                  actions={notify({ connectionId: connection.id }, connection.name,
                    i18n.formatMessage(messages.subscribeConnection, { name: connection.name }))} />
              </div>}
            </VirtualList></ItemGroup>
            <ErrorLine error={operations.error} />
          </div>}
      </Page>
    </AnimatePresence>
  </div>;
}

/** Observed conversations are read-only rows; Chats are created explicitly by a user or an Agent. */
function ConnectionConversations({ connection, back, notify, error }: {
  connection: ViewConnection; back(): void; error: string | null;
  notify(target: SubscriptionTarget, title: string, label: string): ReactNode;
}) {
  const calls = useRendererCalls(), i18n = useI18n();
  const [dialogs, setDialogs] = useState<MessagingConversation[] | null>(null);
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const focusedIndex = dialogs?.findIndex(dialog => subscriptionKey(addressTarget(connection.id, dialog)) === focusedKey) ?? -1;
  const usable = connection.enabled && connection.status !== "unavailable";
  // Reload on each observed event, status change, and explicit refresh; the current list stays visible meanwhile.
  useEffect(() => {
    setLoadError(null);
    if (!usable) { setDialogs(null); setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true);
    calls.invoke(BrowseConversations, { connectionId: connection.id }, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && result.kind === "conversations") setDialogs(result.conversations);
    }, error => { if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : i18n.text(messages.failed)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [calls, connection.id, connection.latest, connection.status, revision, usable]);
  return <>
    <CardHeader page={{ title: connection.name, backLabel: i18n.text(messages.back), onBack: back }}
      status={connection.status === "connected" ? undefined : { tone: statusTone[connection.status], label: connectionStatusText(i18n, connection) }}
      summary={connection.identity ?? undefined} actions={<>
      <IconButton label={i18n.text(messages.refresh)} aria-busy={loading || undefined} disabled={!usable}
        onClick={() => { if (!loading) setRevision(revision + 1); }}>
        {loading && dialogs ? <Spinner aria-hidden="true" /> : <RefreshCw />}
      </IconButton>
      {notify({ connectionId: connection.id }, connection.name, i18n.formatMessage(messages.subscribeConnection, { name: connection.name }))}
    </>} />
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {loading && dialogs === null && !loadError && <div className="flex justify-center py-6"><Spinner aria-hidden="true" /></div>}
      {dialogs?.length === 0 && <p className="type-caption px-1 py-4 text-center text-balance">{i18n.text(messages.empty)}</p>}
      {dialogs && dialogs.length > 0 && <ItemGroup className="min-h-0 flex-1"><VirtualList data={dialogs} keepMounted={focusedIndex >= 0 ? [focusedIndex] : []}>{dialog => {
        const target = addressTarget(connection.id, dialog), Icon = dialog.threadId ? Hash : kindIcon[dialog.kind] ?? MessageSquare;
        const key = subscriptionKey(target);
        return <Item key={key} size="sm" onFocusCapture={() => setFocusedKey(key)}>
          <ItemMedia variant="icon"><Icon /></ItemMedia>
          <ItemContent className="min-w-0">
            <TooltipHint content={dialog.title}><ItemTitle className="max-w-full truncate">{dialog.title}</ItemTitle></TooltipHint>
            {dialog.activity && <ItemDescription className="truncate">{relativeTime(i18n, dialog.activity)}</ItemDescription>}
          </ItemContent>
          <ItemActions>{notify(target, dialog.title, i18n.formatMessage(messages.subscribeConversation, { name: dialog.title }))}</ItemActions>
        </Item>;
      }}</VirtualList></ItemGroup>}
      <ErrorLine error={loadError ?? error} />
    </div>
  </>;
}

/* ---------- Chat: message timeline and composer ---------- */

const liveEdgeThreshold = 8;
const entrance = { duration: 0.22, ease: [0.23, 1, 0.32, 1] } as const;

function ChatCard({ data }: { data: z.infer<typeof ChatView.schema> }) {
  const object = useRendererObject(), calls = useRendererCalls(), i18n = useI18n(), operations = useOperations(), reducedMotion = useReducedMotion();
  const [items, setItems] = useState<ChatMessage[] | null>(null), [truncated, setTruncated] = useState(false), [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState(""), [replyTo, setReplyTo] = useState<MessagingMessage | null>(null);
  // Each successful send asks the timeline to return to the newest message, which it then follows as the reload arrives.
  const [follow, setFollow] = useState(0);
  const [externalJump, setExternalJump] = useState<{ id: string; token: number } | null>(null);
  const jumpToken = useRef(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const status = data.connection?.status ?? "unavailable";
  const usable = !!data.connection?.enabled && status !== "unavailable";
  // Reload on mount, on each observed event for this conversation, and when the connection becomes usable.
  useEffect(() => {
    setLoadError(null);
    if (!usable) { setItems(null); setTruncated(false); setReplyTo(null); return; }
    const controller = new AbortController();
    calls.invoke(ReadChat, null, { object: object.ref, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setItems(result.messages); setTruncated(result.truncated); }
    }, error => { if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : i18n.text(messages.failed)); });
    return () => controller.abort();
  }, [calls, object.ref.id, data.connectionId, data.latest, status === "connected", usable]);
  usePendingResourceJump(object.ref, !usable || items !== null || loadError !== null, id => {
    if (!usable || items === null) {
      toast.info(i18n.text(messages.jumpNotFound));
      return;
    }
    setExternalJump({ id, token: ++jumpToken.current });
  });
  const nameOf = (message: MessagingMessage) => message.sender.role === "self" ? i18n.text(messages.you) : message.sender.name;
  // Sending keeps the composer in place: the draft is read-only and repeated submits are ignored, without dimming the card.
  const sending = operations.pending("send");
  const send = () => {
    if (!usable || !text.trim()) return;
    void operations.run("send", async () => {
      const receipt = await object.invoke(SendChat, { text, ...(replyTo ? { replyTo: replyTo.id } : {}) });
      if (receipt.ok) { setText(""); setReplyTo(null); setFollow(value => value + 1); }
      return receipt;
    }, message => toast.error(message));
  };
  const reply = (message: MessagingMessage) => { setReplyTo(message); composer.current?.focus(); };
  return <div className="nodrag nopan flex min-h-0 flex-1 flex-col">
    <div className="relative min-h-0 flex-1">
      {items ? <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={liveEdgeThreshold}>
        <ChatTimeline items={items} truncated={truncated} externalJump={externalJump} follow={follow} usable={usable} nameOf={nameOf} onReply={reply} />
      </MessageScrollerProvider>
        : usable && !loadError && <div className="flex h-full items-center justify-center"><Spinner aria-hidden="true" /></div>}
    </div>
    <ErrorLine error={loadError} />
    <form className="flex flex-col border-t p-2" onSubmit={event => { event.preventDefault(); send(); }}>
      <AnimatePresence initial={false}>
        {replyTo && <motion.div key="reply" className="overflow-hidden"
          initial={reducedMotion ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
          exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0 }} transition={entrance}>
          <div className="flex min-w-0 items-center gap-2 pb-2">
            <CornerUpLeft className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col rounded-md border-l-2 border-primary/60 bg-muted px-2 py-1 text-xs leading-snug">
              <span className="truncate font-medium">{i18n.formatMessage(messages.replyingTo, { name: nameOf(replyTo) })}</span>
              <span className="truncate text-muted-foreground">{messagingText(replyTo)}</span>
            </div>
            <IconButton size="icon-xs" label={i18n.text(messages.cancelReply)} onClick={() => setReplyTo(null)}><X /></IconButton>
          </div>
        </motion.div>}
      </AnimatePresence>
      <div className="flex items-end gap-1.5">
        <Textarea ref={composer} rows={1} value={text} disabled={!usable} readOnly={sending} aria-label={i18n.text(messages.text)}
          placeholder={i18n.text(messages.composerHint)} className="max-h-32 min-h-9 flex-1 resize-none"
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault(); send();
          }} />
        <IconButton type="submit" variant="default" size="icon" label={i18n.text(messages.send)} aria-busy={sending || undefined}
          disabled={!usable || !text.trim()}>
          {sending ? <Spinner aria-hidden="true" /> : <Send />}
        </IconButton>
      </div>
    </form>
  </div>;
}

/** Mounted with loaded messages; only visible rows, focus, the jump target, and the last message stay mounted. */
function ChatTimeline({ items, truncated, externalJump, follow, usable, nameOf, onReply }: {
  items: readonly ChatMessage[]; truncated: boolean; externalJump: { id: string; token: number } | null;
  follow: number; usable: boolean; nameOf(message: MessagingMessage): string; onReply(message: MessagingMessage): void;
}) {
  const i18n = useI18n(), { scrollToEnd, scrollToMessage } = useMessageScroller(), reducedMotion = useReducedMotion();
  const viewport = useRef<HTMLDivElement>(null), virtual = useRef<VirtualizerHandle>(null);
  const entries = useMemo(() => chatEntries(items), [items]);
  const byId = useMemo(() => new Map(items.map(message => [message.id, message])), [items]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [requestedJump, setJumpTarget] = useState<{ id: string; follow: number } | null>(null);
  // A successful send explicitly resumes following, invalidating navigation requested before that send.
  const jumpTarget = requestedJump?.follow === follow ? requestedJump : null;
  const { end: reading } = useMessageScrollerScrollable();
  const readingAnchor = useRef<{ id: string; offset: number } | null>(null);
  const previousRows = useRef({ entries, follow });
  const jumpIndex = jumpTarget ? entries.findIndex(entry => entry.kind !== "day" && entry.message.id === jumpTarget.id) : -1;
  const focusedIndex = focusedId ? entries.findIndex(entry => entry.kind !== "day" && entry.message.id === focusedId) : -1;
  const seen = useRef<Set<string> | null>(null);
  seen.current ??= new Set(items.map(message => message.id));
  const known = seen.current;
  useLayoutEffect(() => {
    // Keep animation history bounded by the currently loaded page; remounting a known row never replays its entrance.
    for (const id of known) if (!byId.has(id)) known.delete(id);
    for (const id of byId.keys()) known.add(id);
  }, [byId, known]);
  useEffect(() => { if (follow) scrollToEnd({ behavior: reducedMotion ? "auto" : "smooth" }); }, [follow, scrollToEnd, reducedMotion]);
  useLayoutEffect(() => {
    const previous = previousRows.current;
    previousRows.current = { entries, follow };
    const saved = readingAnchor.current;
    if (!saved || !reading || jumpTarget || previous.follow !== follow) return;
    const index = chatReadingAnchorIndex(previous.entries, entries, saved.id);
    if (index !== null) virtual.current?.scrollToIndex(index, { align: "start", offset: -saved.offset });
  }, [entries, follow, reading, jumpTarget]);
  const captureReadingPosition = () => {
    const element = viewport.current, handle = virtual.current;
    if (!element || !handle || element.scrollHeight - element.scrollTop - element.clientHeight <= liveEdgeThreshold) {
      readingAnchor.current = null;
      return;
    }
    let index = handle.findItemIndex(element.scrollTop);
    while (entries[index]?.kind === "day") index++;
    const entry = entries[index];
    if (entry && entry.kind !== "day") readingAnchor.current = {
      id: entry.message.id, offset: handle.getItemOffset(index) - element.scrollTop,
    };
  };
  useLayoutEffect(() => {
    if (!jumpTarget || jumpIndex < 0) return;
    // keepMounted registers even an offscreen target before this effect. MessageScroller releases follow-output;
    // virtua owns final index alignment and corrects its measurements while moving through unmounted rows.
    if (scrollToMessage(jumpTarget.id, { align: "center", behavior: reducedMotion ? "auto" : "smooth" })) {
      virtual.current?.scrollToIndex(jumpIndex, { align: "center", smooth: !reducedMotion });
    }
  }, [jumpTarget, jumpIndex, scrollToMessage, reducedMotion]);
  useLayoutEffect(() => {
    if (!jumpTarget) return;
    const surface = viewport.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(jumpTarget.id)}"] :is([data-slot=bubble-content], [data-slot=message-attachments])`);
    if (!surface) return;
    const color = getComputedStyle(surface).getPropertyValue("--ring").trim() || "currentColor";
    const animation = surface.animate([{ boxShadow: `0 0 0 2px ${color}` }, { boxShadow: `0 0 0 ${reducedMotion ? 2 : 8}px transparent` }],
      { duration: 1200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    return () => animation.cancel();
  }, [jumpTarget, reducedMotion]);
  const jump = (id: string) => { if (byId.has(id)) setJumpTarget({ id, follow }); };
  const clearJump = () => setJumpTarget(null);
  const handledExternal = useRef(0);
  useEffect(() => {
    if (!externalJump || externalJump.token === handledExternal.current) return;
    handledExternal.current = externalJump.token;
    if (byId.has(externalJump.id)) {
      setJumpTarget({ id: externalJump.id, follow });
      return;
    }
    if (truncated) {
      if (entries.length > 0) virtual.current?.scrollToIndex(0, { align: "start", smooth: !reducedMotion });
      toast.info(i18n.text(messages.jumpTruncated));
    } else {
      toast.info(i18n.text(messages.jumpNotFound));
    }
  }, [externalJump, byId, follow, truncated, entries.length, reducedMotion, i18n]);
  return <MessageScroller className="absolute inset-0"
    onWheelCapture={clearJump} onTouchStartCapture={clearJump} onPointerDownCapture={clearJump} onKeyDownCapture={clearJump}>
    <VirtualMessageList ref={virtual} viewportRef={viewport} data={entries}
      viewportProps={{ "aria-label": i18n.text(messages.chat), className: "select-text overflow-x-hidden", onScroll: captureReadingPosition }}
      contentClassName={cn("px-3 pb-3", !entries.length && "pt-1")}
      keepMounted={[jumpIndex, focusedIndex].filter(index => index >= 0)}
      empty={<MessageScrollerItem className="flex flex-1 items-center justify-center">
        <p className="type-caption">{i18n.text(messages.noMessages)}</p>
      </MessageScrollerItem>}>
      {(entry, index) => {
        const key = chatEntryKey(entry);
        if (entry.kind === "day") return <MessageScrollerItem key={key} className={index === 0 ? "pt-4" : "pt-3"}>
          <Marker variant="separator" className="text-xs tabular-nums"><MarkerContent>{i18n.formatDate(Date.parse(entry.sentAt), { dateStyle: "medium" })}</MarkerContent></Marker>
        </MessageScrollerItem>;
        const { message } = entry;
        if (entry.kind === "system") return <MessageScrollerItem key={key} messageId={message.id} className="pt-2">
          <Marker className="justify-center text-xs"><MarkerContent className="text-center">{messagingText(message)}</MarkerContent></Marker>
        </MessageScrollerItem>;
        return <MessageScrollerItem key={key} messageId={message.id} className={entry.first ? "pt-3" : "pt-1"}
          onFocusCapture={() => setFocusedId(message.id)}>
          <ChatRow message={message} first={entry.first} fresh={!known.has(message.id)} usable={usable} nameOf={nameOf}
            quoted={message.replyTo ? byId.get(message.replyTo) : undefined} onReply={onReply} onJump={jump} />
        </MessageScrollerItem>;
      }}
    </VirtualMessageList>
    <MessageScrollerButton className="bottom-3" />
  </MessageScroller>;
}

/**
 * One message: attachments above its text bubble, both on the sender's side. Time and reply sit in a rail beside the body,
 * outside its width, and appear on hover or focus.
*/
function ChatRow({ message, first, fresh, usable, quoted, nameOf, onReply, onJump }: {
  message: ChatMessage; first: boolean; fresh: boolean; usable: boolean; quoted: ChatMessage | undefined;
  nameOf(message: MessagingMessage): string; onReply(message: MessagingMessage): void; onJump(id: string): void;
}) {
  const i18n = useI18n(), object = useRendererObject(), reducedMotion = useReducedMotion();
  const self = message.sender.role === "self", align = self ? "end" : "start";
  const texts = chatTexts(message), sentAt = Date.parse(message.sentAt);
  return <motion.div initial={fresh && !reducedMotion ? { opacity: 0, y: 8, scale: 0.98 } : false} animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={entrance} style={{ transformOrigin: self ? "bottom right" : "bottom left" }}>
    <Message align={align}>
      <MessageContent className="gap-1">
        {first && <MessageHeader className="px-1"><span className="truncate">{nameOf(message)}</span></MessageHeader>}
        <div data-slot="chat-body" className="group/row relative flex w-fit max-w-[80%] min-w-0 flex-col gap-1">
          <MessageAttachments parts={chatFiles(message)} content={object.content} align={align} className="rounded-xl" />
          {(texts.length > 0 || message.replyTo || message.quote) && <Bubble variant={self ? "default" : "muted"} align={align} className="max-w-full">
            <BubbleContent className="flex flex-col gap-1.5 px-2.5 py-1.5 wrap-anywhere">
              {(message.replyTo || message.quote) && <Quote id={message.replyTo} quote={message.quote} quoted={quoted} self={self} nameOf={nameOf} onJump={onJump} />}
              {texts.map((text, index) => <p key={index} className="whitespace-pre-wrap">{text}</p>)}
            </BubbleContent>
          </Bubble>}
          <div className={cn("absolute bottom-0 flex items-center gap-0.5 whitespace-nowrap opacity-0 transition-opacity duration-150",
            "group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100", self ? "right-full mr-1 flex-row-reverse" : "left-full ml-1")}>
            <TooltipHint content={i18n.formatDate(sentAt, { dateStyle: "full", timeStyle: "medium" })}><time dateTime={message.sentAt}
              className="type-caption px-0.5 tabular-nums">{i18n.formatDate(sentAt, { hour: "2-digit", minute: "2-digit" })}</time></TooltipHint>
            {usable && <IconButton size="icon-xs" label={i18n.text(messages.reply)} onClick={() => onReply(message)}><CornerUpLeft /></IconButton>}
            <IconButton size="icon-xs" label={i18n.text(editorMessages.copyReference)} onClick={() => {
              const snippet = messagingText(message).replace(/\s+/gu, " ").trim();
              const label = snippet ? `${nameOf(message)}: ${snippet.length > 36 ? `${snippet.slice(0, 36)}…` : snippet}` : nameOf(message);
              const markdown = referenceMarkdown(label, resourceUrl(object.ref.id, chatMessageLocation(message.id)));
              void navigator.clipboard.writeText(markdown).then(
                () => { toast.success(i18n.text(editorMessages.referenceCopied)); },
                () => { toast.error(i18n.text(editorMessages.referenceCopyFailed)); },
              );
            }}><Link2 /></IconButton>
          </div>
        </div>
      </MessageContent>
    </Message>
  </motion.div>;
}

/** The quoted message inside a bubble; a loaded quote jumps to its message. Text wraps within the bubble instead of widening it. */
function Quote({ id, quote, quoted, self, nameOf, onJump }: {
  id: string | undefined; quote: ChatMessage["quote"]; quoted: ChatMessage | undefined;
  self: boolean; nameOf(message: MessagingMessage): string; onJump(id: string): void;
}) {
  const i18n = useI18n(), object = useRendererObject(), snapshot = quote ?? quoted;
  const name = quoted ? nameOf(quoted) : id ?? i18n.text(messages.reply), label = i18n.formatMessage(messages.inReplyTo, { name });
  const className = cn("flex min-w-0 flex-col rounded-md border-l-2 px-2 py-1 text-left text-xs leading-snug wrap-anywhere",
    self ? "border-primary-foreground/60 bg-primary-foreground/15" : "border-primary/60 bg-foreground/5");
  const body = <>
    <span className="line-clamp-1 font-medium">{name}</span>
    {snapshot && <span className="line-clamp-2 opacity-80">{messagingText(snapshot)}</span>}
  </>;
  return <div className="flex min-w-0 flex-col gap-1">
    {quoted
      ? <TooltipHint content={label}><button type="button" aria-label={label} onClick={() => onJump(quoted.id)} className={cn(className,
        "transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring", self ? "hover:bg-primary-foreground/25" : "hover:bg-foreground/10")}>{body}</button></TooltipHint>
      : <TooltipHint content={label}><div className={className}>{body}</div></TooltipHint>}
    {quote && <MessageAttachments parts={chatFiles(quote)} content={object.content} />}
  </div>;
}

/* ---------- Chat creation: pick an observed conversation or enter its address ---------- */

const manualChoice = "__manual";
function ChatInput({ initialInput, busy, resolve, cancel }: CreationInputProps<z.input<typeof chatCreateSchema>>) {
  const calls = useRendererCalls(), i18n = useI18n();
  const [connections, setConnections] = useState<MessagingConnectionInfo[]>([]);
  const [dialogs, setDialogs] = useState<MessagingConversation[]>([]);
  const [connectionId, setConnectionId] = useState(initialInput?.connectionId ?? "");
  const [choice, setChoice] = useState<string | null>(initialInput ? manualChoice : null);
  const [conversationId, setConversationId] = useState(initialInput?.conversationId ?? "");
  const [threadId, setThreadId] = useState(initialInput?.threadId ?? "");
  const [title, setTitle] = useState(initialInput?.title ?? "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void calls.invoke(BrowseConversations, null, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted || result.kind !== "connections") return;
      setConnections(result.connections);
      setConnectionId(current => current || (result.connections.find(connection => connection.enabled)?.id ?? ""));
    }, error => { if (!controller.signal.aborted) setError(String(error)); });
    return () => controller.abort();
  }, [calls]);
  useEffect(() => {
    if (!connectionId) return;
    const controller = new AbortController();
    setDialogs([]);
    void calls.invoke(BrowseConversations, { connectionId }, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && result.kind === "conversations") setDialogs(result.conversations);
    }, () => { /* Listing is optional; the address can be entered manually. */ });
    return () => controller.abort();
  }, [calls, connectionId]);
  const key = (dialog: MessagingConversation) => JSON.stringify([dialog.conversationId, dialog.threadId ?? null]);
  const manual = choice === manualChoice || !dialogs.length;
  return <CreationForm busy={busy} disabled={!connectionId || !conversationId.trim() || !title.trim()} onCancel={cancel}
    onSubmit={() => resolve({ connectionId, conversationId: conversationId.trim(), title, ...(threadId.trim() ? { threadId: threadId.trim() } : {}) })}>
    <ChoiceField label={i18n.text(messages.connection)} value={connectionId || null}
      options={connections.map(connection => ({ value: connection.id, label: connection.identity ? `${connection.name} · ${connection.identity}` : connection.name }))}
      onChange={value => { setConnectionId(value ?? ""); setChoice(null); }} />
    {dialogs.length > 0 && <ChoiceField label={i18n.text(messages.observed)} value={choice}
      options={[...dialogs.map(dialog => ({ value: key(dialog), label: dialog.title })), { value: manualChoice, label: i18n.text(messages.manual) }]}
      onChange={value => {
        setChoice(value);
        const dialog = dialogs.find(item => key(item) === value);
        if (!dialog) return;
        setConversationId(dialog.conversationId); setThreadId(dialog.threadId ?? ""); setTitle(dialog.title);
      }} />}
    <TextField label={i18n.text(messages.title)} value={title} onChange={setTitle} required />
    {manual && <>
      <TextField label={i18n.text(messages.conversation)} value={conversationId} onChange={setConversationId} required />
      <TextField label={i18n.text(messages.thread)} value={threadId} onChange={setThreadId} />
    </>}
    {error && <p role="alert" className="type-caption text-destructive">{error}</p>}
  </CreationForm>;
}

export default {
  resources: [
    { kind: Conversations.kind, label: messages.conversations, icon: <List className="size-4" />, card: conversationsCard },
    {
      kind: Chat.kind, label: messages.chat, icon: <MessageSquare className="size-4" />, card: chatCard,
      async open(location, { resource, locate, focus }) {
        const messageId = parseChatMessageLocation(location);
        if (!messageId) return false;
        const token = requestResourceJump(resource, messageId);
        const ok = await locate({ focus });
        if (!ok) clearResourceJump(resource, token);
        return ok;
      },
    },
  ],
  cards: [
    cardRenderer(ConversationsView, { ...conversationsCard, Body: ConversationsCard }),
    cardRenderer(ChatView, { ...chatCard, Body: ChatCard, Header: ChatHeader }),
  ],
  creations: [
    creationEntry(CreateConversations, { id: CreateConversations.id, label: messages.conversations, icon: <List className="size-4" />,
      group: "resources", triggers: { menu: { initialInput: {} } } }),
    creationEntry(CreateChat, { id: CreateChat.id, label: messages.chat, icon: <MessageSquare className="size-4" />,
      group: "resources", triggers: { menu: {} }, InputView: ChatInput }),
  ],
  records: [recordRenderer(ChatMessageSent, {
    icon: <Send className="size-4" />,
    title: () => messages.sentRecord,
    detail: data => messagingText(data),
    copyText: data => data.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n").trim() || undefined,
  }), recordRenderer(SubscriptionChanged, {
    icon: data => data.enabled ? <Bell className="size-4" /> : <BellOff className="size-4" />,
    title: data => data.enabled ? messages.notificationOn : messages.notificationOff,
    detail: data => data.title ?? data.target.conversationId ?? data.target.connectionId,
  })],
  tools: messagingToolRenderers,
} satisfies RendererModule;
