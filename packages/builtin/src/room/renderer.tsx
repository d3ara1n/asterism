import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import type { VirtualizerHandle } from "virtua";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown, AtSign, Check, CornerUpLeft, Link2, MessagesSquare, Paperclip, PenLine, Send, Users, X } from "lucide-react";
import { toast } from "sonner";
import { agentUrl, referenceMarkdown, resourceUrl, type FileRef } from "@asterism-app/sdk/contracts";
import { CardHeader, cardRenderer, creationEntry, recordRenderer, useI18n, useRendererObject, useSessionRead,
  type CreationInputProps, type RendererModule } from "@asterism-app/sdk/renderer";
import { inputFileName, inputSummary } from "@asterism-app/builtin-api/contracts";
import { Markdown } from "@asterism-app/ui/markdown";
import { ReferenceChip } from "@asterism-app/ui/reference-chip";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Bubble, BubbleContent } from "@asterism-app/ui/ui/bubble";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Marker, MarkerContent } from "@asterism-app/ui/ui/marker";
import { Message, MessageContent, MessageHeader } from "@asterism-app/ui/ui/message";
import { MessageScroller, MessageScrollerButton, MessageScrollerItem, MessageScrollerProvider,
  useMessageScroller, useMessageScrollerScrollable } from "@asterism-app/ui/ui/message-scroller";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { VirtualMessageList } from "@asterism-app/ui/ui/virtual-message-list";
import { TextField } from "@asterism-app/ui/configuration-forms";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { cn } from "@asterism-app/ui/utils";
import { CreationForm } from "../shared/creation-form";
import { createJumpOpener, usePendingResourceJump } from "../shared/resource-jump";
import {
  RecordResidencyWindow, isStartShifted, windowEvictionMarginPx, windowPrefetchMarginPx,
  type EvictionSide, type RecordEvictOptions,
} from "../shared/record-window";
import { sliceSnippet } from "../shared/reference-location";
import { roomCard as appearance } from "../shared/card-appearance";
import { SkillReferences } from "../skills/references";
import { editorMessages } from "../messages/editor";
import { roomMessages as messages } from "../messages/room";
import {
  CreateRoom, Room, RoomMessage, RoomTopicChanged, RoomView, SendRoomMessage, SetRoomTopic,
  parseRoomMessageLocation, roomCreateSchema, roomMessageLocation,
  type RoomCardData, type RoomRecordEntry, type RoomRecordSender, type RoomViewMember,
} from "./contract";
import { readRoomWindow } from "./read-window";
import { roomMessageText } from "./timeline";
import { roomToolRenderers } from "./tool-views";

const liveEdgeThreshold = 24;
const roomWindowKey = "asterism.builtin/room.timeline-window";
const entrance = { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] } as const;
const emptyItems: readonly RoomRecordEntry[] = [];
const noSuppress = Symbol("no-suppress");

interface TimelineRow {
  readonly key: string;
  readonly entry: RoomRecordEntry;
  readonly first: boolean;
  readonly showDay: boolean;
}

function dayKey(sentAt: string): string {
  const date = new Date(sentAt);
  if (Number.isNaN(date.getTime())) return sentAt.slice(0, 10);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function senderKey(sender: RoomRecordSender): string {
  return sender.kind === "user" ? "user" : `agent:${sender.resourceId}`;
}

function buildRows(items: readonly RoomRecordEntry[]): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let lastDay = "";
  let lastSender = "";
  for (const entry of items) {
    const day = dayKey(entry.sentAt);
    const showDay = day !== lastDay;
    if (showDay) {
      lastDay = day;
      lastSender = "";
    }
    const sender = senderKey(entry.sender);
    rows.push({ key: entry.id, entry, first: sender !== lastSender, showDay });
    lastSender = sender;
  }
  return rows;
}

function RoomHeader({ data }: { data: RoomCardData }) {
  const i18n = useI18n();
  const count = i18n.formatMessage(messages.memberCount, { count: data.members.length });
  const summary = data.topic ? `${data.topic} · ${count}` : count;
  return <CardHeader summary={summary} />;
}

function RoomCard({ data }: { data: RoomCardData }) {
  const i18n = useI18n();
  const object = useRendererObject();
  const roomId = object.ref.id;
  const snapshot = object.session.snapshot();
  const historyWindow = object.retained.get(roomWindowKey, () => new RecordResidencyWindow());
  const read = useSessionRead(snapshot,
    useCallback((snap, signal) => readRoomWindow(snap, roomId, historyWindow, signal), [roomId, historyWindow]),
    { keepPrevious: true });
  const { data: readData, status: readStatus, error: readError, retry: readRetry } = read;
  const items = readData?.messages ?? emptyItems;
  const earlier = readData?.earlier ?? false;
  const later = readData?.later ?? false;
  const loading = readStatus === "loading" && readData === null;
  const fetching = readStatus === "loading";
  const [actionError, setActionError] = useState<string | null>(null);
  const error = actionError ?? (readStatus === "error"
    ? (readError instanceof Error ? readError.message : i18n.text(messages.failed))
    : null);
  const [follow, setFollow] = useState(0);

  const [editingTopic, setEditingTopic] = useState(false);
  const [topicDraft, setTopicDraft] = useState(data.topic ?? "");
  const [savingTopic, setSavingTopic] = useState(false);

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<RoomRecordEntry | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [externalJump, setExternalJump] = useState<{ id: string; token: number; immediate?: boolean } | null>(null);
  const [suppressAfter, setSuppressAfter] = useState<unknown>(noSuppress);
  const [locating, setLocating] = useState(false);
  const pendingLocate = useRef<{ id: string; afterData: unknown } | null>(null);
  const pendingLatest = useRef<{ afterData: unknown } | null>(null);
  const jumpToken = useRef(0);
  const composer = useRef<HTMLTextAreaElement>(null);

  const suppressFresh = suppressAfter !== noSuppress && readData !== null && readData !== suppressAfter;
  useLayoutEffect(() => {
    if (suppressAfter !== noSuppress && readData !== null && readData !== suppressAfter) {
      setSuppressAfter(noSuppress);
    }
  }, [suppressAfter, readData]);

  const loadEarlier = useCallback(() => {
    if (!readData?.earlier || readStatus === "loading") return false;
    if (!historyWindow.loadEarlier(readData.index)) return false;
    setSuppressAfter(readData);
    readRetry();
    return true;
  }, [readData, readStatus, readRetry, historyWindow]);

  const loadLater = useCallback(() => {
    if (!readData?.later || readStatus === "loading") return false;
    if (!historyWindow.loadLater(readData.index)) return false;
    setSuppressAfter(readData);
    readRetry();
    return true;
  }, [readData, readStatus, readRetry, historyWindow]);

  const evict = useCallback((options: RecordEvictOptions): EvictionSide => {
    if (!readData || readStatus === "loading") return null;
    const side = historyWindow.evict(readData.index, options);
    if (side) {
      setSuppressAfter(readData);
      readRetry();
    }
    return side;
  }, [readData, readStatus, readRetry, historyWindow]);

  const jumpToLatest = useCallback(() => {
    pendingLocate.current = null;
    setLocating(false);
    if (!readData) { setFollow(count => count + 1); return; }
    if (readData.later && historyWindow.jumpToLatest(readData.index)) {
      setSuppressAfter(readData);
      pendingLatest.current = { afterData: readData };
      readRetry();
    } else {
      setFollow(count => count + 1);
    }
  }, [readData, readRetry, historyWindow]);

  const locateMessage = useCallback((id: string) => {
    if (!readData) {
      toast.info(i18n.text(messages.jumpNotFound));
      return;
    }
    const outcome = historyWindow.locate(readData.index, id);
    if (outcome === "inside") {
      setExternalJump({ id, token: ++jumpToken.current });
    } else if (outcome === "teleported") {
      setSuppressAfter(readData);
      setLocating(true);
      pendingLocate.current = { id, afterData: readData };
      readRetry();
    } else {
      toast.info(i18n.text(messages.jumpNotFound));
    }
  }, [readData, readRetry, historyWindow, i18n]);

  useEffect(() => {
    if (readStatus === "error") {
      pendingLocate.current = null;
      pendingLatest.current = null;
      setLocating(false);
      return;
    }
    if (readStatus !== "ready" || !readData) return;
    if (pendingLatest.current && readData !== pendingLatest.current.afterData && !readData.later) {
      pendingLatest.current = null;
      setFollow(count => count + 1);
      return;
    }
    if (pendingLocate.current && readData !== pendingLocate.current.afterData) {
      const targetId = pendingLocate.current.id;
      pendingLocate.current = null;
      setLocating(false);
      setExternalJump({ id: targetId, token: ++jumpToken.current, immediate: true });
    }
  }, [readStatus, readData]);

  usePendingResourceJump(object.ref, readStatus === "ready" && readData !== null, locateMessage);

  useEffect(() => {
    if (!editingTopic) setTopicDraft(data.topic ?? "");
  }, [data.topic, editingTopic]);

  const nameOf = (sender: RoomRecordSender) => sender.kind === "user" ? i18n.text(messages.you) : sender.title;

  const saveTopic = async () => {
    if (savingTopic) return;
    setSavingTopic(true);
    setActionError(null);
    try {
      const receipt = await object.invoke(SetRoomTopic, { topic: topicDraft.trim() || null });
      if (!receipt.ok) {
        setActionError(receipt.error.display ? i18n.text(receipt.error.display) : receipt.error.message);
        return;
      }
      setEditingTopic(false);
    } finally {
      setSavingTopic(false);
    }
  };

  const insertMention = (member: RoomViewMember) => {
    const token = `${referenceMarkdown(member.title, agentUrl(member.title))} `;
    const element = composer.current;
    if (element) {
      const start = element.selectionStart ?? text.length;
      const end = element.selectionEnd ?? text.length;
      const before = text.slice(0, start);
      const replaceAt = before.endsWith("@") ? start - 1 : start;
      const next = `${text.slice(0, replaceAt)}${token}${text.slice(end)}`;
      setText(next);
      const caret = replaceAt + token.length;
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(caret, caret);
      });
    } else {
      setText(current => `${current}${token}`);
    }
    setMentionOpen(false);
  };

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setActionError(null);
    try {
      const receipt = await object.invoke(SendRoomMessage, {
        text: trimmed,
        ...(replyTo ? { replyTo: replyTo.id } : {}),
      });
      if (!receipt.ok) {
        setActionError(receipt.error.display ? i18n.text(receipt.error.display) : receipt.error.message);
        return;
      }
      setText("");
      setReplyTo(null);
      jumpToLatest();
    } finally {
      setSending(false);
    }
  };

  return <SkillReferences>
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        {editingTopic ? (
          <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => { event.preventDefault(); void saveTopic(); }}>
            <Input value={topicDraft} onChange={event => setTopicDraft(event.target.value)}
              placeholder={i18n.text(messages.topicPlaceholder)} autoFocus disabled={savingTopic}
              className="h-7 flex-1 text-xs"
              onKeyDown={event => { if (event.key === "Escape") { setEditingTopic(false); setTopicDraft(data.topic ?? ""); } }} />
            <StatefulIconButton type="submit" size="icon-xs" label={i18n.text(messages.saveTopic)} busy={savingTopic}>
              <Check />
            </StatefulIconButton>
            <IconButton type="button" size="icon-xs" label={i18n.text(messages.cancelTopic)} disabled={savingTopic}
              onClick={() => { setEditingTopic(false); setTopicDraft(data.topic ?? ""); }}>
              <X />
            </IconButton>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <p className={cn("type-caption min-w-0 flex-1 truncate", data.topic ? "text-foreground" : "text-muted-foreground")}>
              {data.topic ?? i18n.text(messages.topicEmpty)}
            </p>
            <IconButton size="icon-xs" label={i18n.text(messages.editTopic)} onClick={() => setEditingTopic(true)}>
              <PenLine />
            </IconButton>
          </div>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="type-caption inline-flex shrink-0 items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Users className="size-3" aria-hidden />
              <span className="tabular-nums">{data.members.length}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-60 space-y-2 p-2.5">
            <p className="type-label">{i18n.text(messages.members)}</p>
            {data.members.length ? (
              <ul className="space-y-1">
                {data.members.map(member => (
                  <li key={member.resourceId} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-muted/60">
                    <div className="min-w-0 flex-1">
                      <ReferenceChip href={agentUrl(member.title)} sessionId={object.ref.sessionId} appearance="link" openable>
                        {member.title}
                      </ReferenceChip>
                    </div>
                    <IconButton size="icon-xs" label={i18n.text(messages.mentionMember)} onClick={() => insertMention(member)}>
                      <AtSign />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-caption text-muted-foreground">{i18n.text(messages.noMembers)}</p>
            )}
          </PopoverContent>
        </Popover>
      </div>

      <div className="relative min-h-0 flex-1">
        {loading ? (
          <div className="flex h-full items-center justify-center"><Spinner /></div>
        ) : (
          <MessageScrollerProvider autoScroll={!later} defaultScrollPosition="end">
            <RoomTimeline items={items} earlier={earlier} later={later} fetching={fetching}
              suppressFresh={suppressFresh} locating={locating} externalJump={externalJump} follow={follow} nameOf={nameOf}
              onLoadEarlier={loadEarlier} onLoadLater={loadLater} onEvict={evict}
              onLocate={locateMessage} onJumpToLatest={jumpToLatest}
              onReply={entry => { setReplyTo(entry); composer.current?.focus(); }} />
          </MessageScrollerProvider>
        )}
      </div>

      {error && <p role="alert" className="type-caption px-3 pt-1 text-destructive">{error}</p>}

      <form className="flex flex-col gap-1.5 border-t px-3 py-2" onSubmit={event => { event.preventDefault(); void send(); }}>
        <AnimatePresence initial={false}>
          {replyTo && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden">
              <div className="flex items-center gap-1.5">
                <div className="flex min-w-0 flex-1 flex-col rounded-md border-l-2 border-primary/60 bg-muted px-2 py-1 text-xs leading-snug">
                  <span className="truncate font-medium">{i18n.formatMessage(messages.replyingTo, { name: nameOf(replyTo.sender) })}</span>
                  <span className="truncate text-muted-foreground">{roomMessageText(replyTo.parts)}</span>
                </div>
                <IconButton size="icon-xs" label={i18n.text(messages.cancelReply)} onClick={() => setReplyTo(null)}><X /></IconButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex items-end gap-1.5">
          {data.members.length > 0 && (
            <Popover open={mentionOpen} onOpenChange={setMentionOpen}>
              <PopoverTrigger asChild>
                <IconButton type="button" size="icon" variant="ghost" label={i18n.text(messages.mentionMember)}>
                  <AtSign />
                </IconButton>
              </PopoverTrigger>
              <PopoverContent side="top" align="start" className="w-56 p-1.5">
                <ul className="space-y-0.5">
                  {data.members.map(member => (
                    <li key={member.resourceId}>
                      <button type="button" onClick={() => insertMention(member)}
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground">
                        <AtSign className="size-3.5 shrink-0 text-folder-amber" aria-hidden />
                        <span className="min-w-0 flex-1 truncate font-medium" translate="no">{member.title}</span>
                        <span className="truncate text-[11px] text-muted-foreground" translate="no">{member.type}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          )}
          <Textarea ref={composer} rows={1} value={text} readOnly={sending} aria-label={i18n.text(messages.composerLabel)}
            placeholder={i18n.text(messages.composerHint)} className="max-h-32 min-h-9 flex-1 resize-none"
            onChange={event => {
              const next = event.target.value;
              setText(next);
              if (data.members.length > 0 && next.endsWith("@") && !text.endsWith("@")) setMentionOpen(true);
            }}
            onKeyDown={event => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send();
            }} />
          <StatefulIconButton type="submit" variant="default" size="icon" label={i18n.text(messages.send)}
            busy={sending} disabled={!text.trim()}>
            <Send />
          </StatefulIconButton>
        </div>
      </form>
    </div>
  </SkillReferences>;
}

function RoomTimeline({ items, earlier, later, fetching, suppressFresh, locating, externalJump, follow, nameOf,
  onLoadEarlier, onLoadLater, onEvict, onLocate, onJumpToLatest, onReply }: {
  items: readonly RoomRecordEntry[]; earlier: boolean; later: boolean; fetching: boolean;
  suppressFresh: boolean; locating: boolean; externalJump: { id: string; token: number; immediate?: boolean } | null;
  follow: number; nameOf(sender: RoomRecordSender): string;
  onLoadEarlier(): boolean; onLoadLater(): boolean;
  onEvict(options: RecordEvictOptions): EvictionSide;
  onLocate(id: string): void; onJumpToLatest(): void; onReply(entry: RoomRecordEntry): void;
}) {
  const i18n = useI18n();
  const { scrollToEnd, scrollToMessage } = useMessageScroller();
  const reducedMotion = useReducedMotion();
  const viewport = useRef<HTMLDivElement>(null);
  const virtual = useRef<VirtualizerHandle>(null);
  const rows = useMemo(() => buildRows(items), [items]);
  const [previous, setPrevious] = useState(() => ({ rows, shift: false }));
  let current = previous;
  if (previous.rows !== rows) {
    current = { rows, shift: isStartShifted(previous.rows, rows, row => row.key) };
    setPrevious(current);
  }
  const byId = useMemo(() => new Map(items.map(entry => [entry.id, entry])), [items]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [requestedJump, setJumpTarget] = useState<{ id: string; follow: number; immediate?: boolean } | null>(null);
  const [handledExternalToken, setHandledExternalToken] = useState(0);
  const settlingLocate = locating || (externalJump !== null && externalJump.token !== handledExternalToken);
  const jumpTarget = requestedJump?.follow === follow ? requestedJump : null;
  const { end: reading } = useMessageScrollerScrollable();
  const readingAnchor = useRef<{ id: string; offset: number } | null>(null);
  const jumpIndex = jumpTarget ? rows.findIndex(row => row.entry.id === jumpTarget.id) : -1;
  const focusedIndex = focusedId ? rows.findIndex(row => row.entry.id === focusedId) : -1;
  const seen = useRef<Set<string> | null>(null);
  seen.current ??= new Set(items.map(entry => entry.id));
  const known = seen.current;
  // Historical chunk loads, evictions, and teleports must not replay entrance animations on existing messages.
  if (suppressFresh || later) {
    for (const id of byId.keys()) known.add(id);
  }

  useLayoutEffect(() => {
    if (settlingLocate) readingAnchor.current = null;
  }, [settlingLocate]);

  useLayoutEffect(() => {
    for (const id of known) if (!byId.has(id)) known.delete(id);
    for (const id of byId.keys()) known.add(id);
  }, [byId, known]);

  useEffect(() => {
    if (follow && !later) scrollToEnd({ behavior: reducedMotion ? "auto" : "smooth" });
  }, [follow, later, scrollToEnd, reducedMotion]);

  useLayoutEffect(() => {
    const saved = readingAnchor.current;
    if (!saved || !reading || jumpTarget || current.shift || settlingLocate) return;
    const index = rows.findIndex(row => row.entry.id === saved.id);
    if (index >= 0) virtual.current?.scrollToIndex(index, { align: "start", offset: -saved.offset });
  }, [rows, reading, jumpTarget, current.shift, settlingLocate]);

  const evictFromViewport = useCallback((atBottom: boolean) => {
    const element = viewport.current, handle = virtual.current;
    if (!element || !handle || !rows.length) return null;
    const topIndex = Math.max(0, Math.min(rows.length - 1, handle.findItemIndex(element.scrollTop)));
    const bottomIndex = Math.max(0, Math.min(rows.length - 1, handle.findItemIndex(element.scrollTop + element.clientHeight)));
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    return onEvict({
      anchorId: rows[topIndex]?.entry.id ?? null,
      endAnchorId: rows[bottomIndex]?.entry.id ?? null,
      atBottom,
      allowHead: element.scrollTop > windowEvictionMarginPx,
      allowTail: distanceBottom > windowEvictionMarginPx,
    });
  }, [rows, onEvict]);

  const checkEdgePrefetch = useCallback(() => {
    if (fetching || settlingLocate) return;
    const element = viewport.current;
    if (!element) return;
    if (earlier && element.scrollTop <= windowPrefetchMarginPx) {
      onLoadEarlier();
      return;
    }
    const distanceBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (later && distanceBottom <= windowPrefetchMarginPx) {
      onLoadLater();
    }
  }, [fetching, settlingLocate, earlier, later, onLoadEarlier, onLoadLater]);

  // Evict distant head chunks once resident count exceeds the high watermark while following the live tip.
  useEffect(() => {
    if (fetching || settlingLocate) return;
    if (!reading && !later) {
      evictFromViewport(true);
    }
  }, [items, fetching, settlingLocate, reading, later, evictFromViewport]);

  const captureReadingPosition = () => {
    if (settlingLocate) return;
    const element = viewport.current, handle = virtual.current;
    if (!element || !handle) return;
    if (!later && element.scrollHeight - element.scrollTop - element.clientHeight <= liveEdgeThreshold) {
      readingAnchor.current = null;
    } else {
      const index = handle.findItemIndex(element.scrollTop);
      const row = rows[index];
      if (row) {
        readingAnchor.current = { id: row.entry.id, offset: handle.getItemOffset(index) - element.scrollTop };
      }
    }
    checkEdgePrefetch();
  };

  const handleScrollEnd = () => {
    if (fetching || settlingLocate) return;
    const element = viewport.current, handle = virtual.current;
    if (!element || !handle) return;
    const atBottom = !later && element.scrollHeight - element.scrollTop - element.clientHeight <= liveEdgeThreshold;
    if (!evictFromViewport(atBottom)) checkEdgePrefetch();
  };

  useLayoutEffect(() => {
    if (!jumpTarget || jumpIndex < 0) return;
    const instant = Boolean(jumpTarget.immediate || reducedMotion);
    if (scrollToMessage(jumpTarget.id, { align: "center", behavior: instant ? "auto" : "smooth" })) {
      virtual.current?.scrollToIndex(jumpIndex, { align: "center", smooth: !instant });
    }
  }, [jumpTarget, jumpIndex, scrollToMessage, reducedMotion]);

  useLayoutEffect(() => {
    if (!jumpTarget) return;
    const surface = viewport.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(jumpTarget.id)}"] [data-slot=bubble-content]`);
    if (!surface) return;
    const color = getComputedStyle(surface).getPropertyValue("--ring").trim() || "currentColor";
    const animation = surface.animate(
      [{ boxShadow: `0 0 0 2px ${color}` }, { boxShadow: `0 0 0 ${reducedMotion ? 2 : 8}px transparent` }],
      { duration: 1200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    return () => animation.cancel();
  }, [jumpTarget, reducedMotion]);

  const jump = (id: string) => {
    if (byId.has(id)) setJumpTarget({ id, follow });
    else onLocate(id);
  };
  const clearJump = () => setJumpTarget(null);

  useEffect(() => {
    if (!externalJump || externalJump.token === handledExternalToken) return;
    setHandledExternalToken(externalJump.token);
    if (byId.has(externalJump.id)) {
      setJumpTarget({ id: externalJump.id, follow, immediate: externalJump.immediate });
    } else {
      toast.info(i18n.text(messages.jumpNotFound));
    }
  }, [externalJump, handledExternalToken, byId, follow, i18n]);

  return <MessageScroller className="absolute inset-0"
    onWheelCapture={clearJump} onTouchStartCapture={clearJump} onPointerDownCapture={clearJump} onKeyDownCapture={clearJump}>
    <VirtualMessageList ref={virtual} viewportRef={viewport} data={rows} shift={current.shift}
      onScrollEnd={handleScrollEnd}
      viewportProps={{ "aria-label": i18n.text(messages.room), className: "select-text overflow-x-hidden", onScroll: captureReadingPosition }}
      contentClassName={cn("px-3 pb-3", !rows.length && "pt-1")}
      keepMounted={[jumpIndex, focusedIndex].filter(index => index >= 0)}
      empty={<MessageScrollerItem className="flex flex-1 items-center justify-center">
        <p className="type-caption text-muted-foreground">{i18n.text(messages.noMessages)}</p>
      </MessageScrollerItem>}>
      {(row, index) => (
        <MessageScrollerItem key={row.key} messageId={row.entry.id}
          className={row.showDay ? (index === 0 ? "pt-4" : "pt-3") : (row.first ? "pt-3" : "pt-1")}
          onFocusCapture={() => setFocusedId(row.entry.id)}>
          {row.showDay && (
            <div className="pb-3">
              <Marker variant="separator" className="text-xs tabular-nums">
                <MarkerContent>{i18n.formatDate(Date.parse(row.entry.sentAt), { dateStyle: "medium" })}</MarkerContent>
              </Marker>
            </div>
          )}
          <RoomRow entry={row.entry} first={row.first} fresh={!known.has(row.entry.id)}
            quoted={row.entry.replyTo ? byId.get(row.entry.replyTo) : undefined}
            nameOf={nameOf} onReply={onReply} onJump={jump} />
        </MessageScrollerItem>
      )}
    </VirtualMessageList>
    {later
      ? <Button type="button" variant="secondary" size="icon-sm" onClick={onJumpToLatest}
        aria-label={i18n.text(commonMessages.scrollToEnd)}
        className="absolute bottom-3 inset-s-1/2 -translate-x-1/2 border border-border bg-background text-foreground hover:bg-muted">
        <ArrowDown />
      </Button>
      : <MessageScrollerButton className="bottom-3" />}
  </MessageScroller>;
}

function RoomRow({ entry, first, fresh, quoted, nameOf, onReply, onJump }: {
  entry: RoomRecordEntry; first: boolean; fresh: boolean; quoted: RoomRecordEntry | undefined;
  nameOf(sender: RoomRecordSender): string; onReply(entry: RoomRecordEntry): void; onJump(id: string): void;
}) {
  const i18n = useI18n();
  const object = useRendererObject();
  const reducedMotion = useReducedMotion();
  const self = entry.sender.kind === "user";
  const align = self ? "end" : "start";
  const text = roomMessageText(entry.parts);
  const files: { ref: FileRef; name: string }[] = entry.parts.flatMap(part =>
    part.kind === "file-reference" ? [{ ref: part.ref, name: inputFileName(part) }] : []);
  const sentAt = Date.parse(entry.sentAt);

  return <motion.div initial={fresh && !reducedMotion ? { opacity: 0, y: 8, scale: 0.98 } : false}
    animate={{ opacity: 1, y: 0, scale: 1 }} transition={entrance}
    style={{ transformOrigin: self ? "bottom right" : "bottom left" }}>
    <Message align={align}>
      <MessageContent className="gap-1">
        {first && (
          <MessageHeader className="px-1">
            {entry.sender.kind === "user"
              ? <span className="truncate">{i18n.text(messages.you)}</span>
              : <ReferenceChip href={agentUrl(entry.sender.title)} sessionId={object.ref.sessionId} appearance="link" openable>
                {entry.sender.title}
              </ReferenceChip>}
          </MessageHeader>
        )}
        <div className="group/row relative flex w-fit max-w-[85%] min-w-0 flex-col gap-1">
          <Bubble variant={self ? "default" : "muted"} align={align} className="max-w-full">
            <BubbleContent className="flex flex-col gap-1.5 px-2.5 py-1.5 wrap-anywhere">
              {entry.replyTo && (
                <RoomQuote id={entry.replyTo} quoted={quoted} self={self} nameOf={nameOf} onJump={onJump} />
              )}
              {text && (
                self
                  ? <div className="prose-sm text-primary-foreground [&_[data-reference-link]]:text-primary-foreground"><Markdown>{text}</Markdown></div>
                  : <div className="prose-sm"><Markdown>{text}</Markdown></div>
              )}
              {files.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {files.map((file, index) => (
                    <Badge key={index} variant={self ? "secondary" : "outline"} className="max-w-full gap-1 font-normal">
                      <Paperclip className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{file.name}</span>
                    </Badge>
                  ))}
                </div>
              )}
            </BubbleContent>
          </Bubble>
          <div className={cn(
            "absolute bottom-0 flex items-center gap-0.5 whitespace-nowrap opacity-0 transition-opacity duration-150",
            "group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100",
            self ? "right-full mr-1 flex-row-reverse" : "left-full ml-1",
          )}>
            <TooltipHint content={i18n.formatDate(sentAt, { dateStyle: "full", timeStyle: "medium" })}>
              <time dateTime={entry.sentAt} className="type-caption px-0.5 tabular-nums">
                {i18n.formatDate(sentAt, { hour: "2-digit", minute: "2-digit" })}
              </time>
            </TooltipHint>
            <IconButton size="icon-xs" label={i18n.text(messages.reply)} onClick={() => onReply(entry)}>
              <CornerUpLeft />
            </IconButton>
            <IconButton size="icon-xs" label={i18n.text(editorMessages.copyReference)} onClick={() => {
              const snippet = sliceSnippet(text);
              const label = snippet ? `${nameOf(entry.sender)}: ${snippet}` : nameOf(entry.sender);
              const markdown = referenceMarkdown(label, resourceUrl(object.ref.id, roomMessageLocation(entry.id)));
              void navigator.clipboard.writeText(markdown).then(
                () => { toast.success(i18n.text(editorMessages.referenceCopied)); },
                () => { toast.error(i18n.text(editorMessages.referenceCopyFailed)); },
              );
            }}>
              <Link2 />
            </IconButton>
          </div>
        </div>
      </MessageContent>
    </Message>
  </motion.div>;
}

function RoomQuote({ id, quoted, self, nameOf, onJump }: {
  id: string; quoted: RoomRecordEntry | undefined; self: boolean; nameOf(sender: RoomRecordSender): string; onJump(id: string): void;
}) {
  const i18n = useI18n();
  const name = quoted ? nameOf(quoted.sender) : id;
  const label = i18n.formatMessage(messages.inReplyTo, { name });
  const preview = quoted ? roomMessageText(quoted.parts) : undefined;
  const className = cn("flex min-w-0 flex-col rounded-md border-l-2 px-2 py-1 text-left text-xs leading-snug wrap-anywhere",
    self ? "border-primary-foreground/60 bg-primary-foreground/15" : "border-primary/60 bg-foreground/5");
  const body = <>
    <span className="line-clamp-1 font-medium">{name}</span>
    {preview && <span className="line-clamp-2 opacity-80">{preview}</span>}
  </>;
  return <TooltipHint content={label}><button type="button" aria-label={label} onClick={() => onJump(quoted?.id ?? id)}
    className={cn(className, "transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
      self ? "hover:bg-primary-foreground/25" : "hover:bg-foreground/10")}>{body}</button></TooltipHint>;
}

function RoomInput({ initialInput, busy, resolve, cancel }: CreationInputProps<z.input<typeof roomCreateSchema>>) {
  const i18n = useI18n();
  const [title, setTitle] = useState(initialInput?.title ?? "");
  const [topic, setTopic] = useState(initialInput?.topic ?? "");
  return <CreationForm busy={busy} disabled={false} onCancel={cancel}
    onSubmit={() => resolve({
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(topic.trim() ? { topic: topic.trim() } : {}),
    })}>
    <TextField label={i18n.text(messages.title)} value={title} onChange={setTitle} />
    <TextField label={i18n.text(messages.topic)} value={topic} onChange={setTopic} />
  </CreationForm>;
}

export default {
  resources: [{
    kind: Room.kind,
    label: messages.room,
    icon: <MessagesSquare className="size-4" />,
    card: appearance,
    open: createJumpOpener(parseRoomMessageLocation),
  }],
  cards: [cardRenderer(RoomView, { ...appearance, Body: RoomCard, Header: RoomHeader })],
  creations: [creationEntry(CreateRoom, {
    id: CreateRoom.id, label: messages.room, icon: <MessagesSquare className="size-4" />,
    group: "resources", triggers: { menu: {} }, InputView: RoomInput,
  })],
  records: [
    recordRenderer(RoomMessage, {
      icon: <MessagesSquare className="size-4" />,
      title: () => messages.messageRecord,
      detail: data => inputSummary(data.parts),
      copyText: data => roomMessageText(data.parts) || undefined,
    }),
    recordRenderer(RoomTopicChanged, {
      icon: <PenLine className="size-4" />,
      title: data => data.topic ? messages.topicSetRecord : messages.topicClearedRecord,
      detail: data => data.topic ?? undefined,
      copyText: data => data.topic ?? undefined,
    }),
  ],
  tools: roomToolRenderers,
} satisfies RendererModule;
