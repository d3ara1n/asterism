import { TooltipHint, formatFileSize, ToolHeader, ToolScrollArea, useToolResourceSubject, StreamingPreview, Badge, Marker, MarkerContent, StatusIcon, cn } from "@asterism-app/sdk/ui";
import { Fragment } from "react";
import type { z } from "zod";
import { Bell, BellOff, Eye, Hash, List, MessageSquare, Paperclip, Send } from "lucide-react";
import { toolRenderer, useI18n, useRendererResource, type ContentReader, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { fileReferencePartSchema, messagingText, type Json, type MessagingConnectionInfo, type MessagingConversation,
  type MessagingMessage } from "@asterism-app/sdk/contracts";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { FilePreview, MessageAttachments } from "../shared/attachments";
import { partsOf } from "../shared/send-view";
import { inputField, inputText, toolTextTail } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { mediaMessages } from "../messages/media";
import { messagingMessages as messages } from "../messages/messaging";
import { ConversationsList, ConversationsSubscribe, ChatRead, ChatSend, ChatSee, type ChatMessage } from "./contract";
import { chatFiles, chatTexts, kindIcon, relativeTime, statusLabel, statusTone } from "./presentation";
import { groupTimeline } from "./timeline";
import shared from "../shared/shared.module.css";
import styles from "./messaging.module.css";

/** Passed as a component so a bodiless phase does not fall back to the default JSON body. */

function Note({ children }: { children: string }) {
  return <p className="type-caption">{children}</p>;
}
function Omitted({ count }: { count: number }) {
  const i18n = useI18n();
  return count > 0 ? <Note>{i18n.formatMessage(messages.omitted, { count })}</Note> : null;
}

/* ---------- list: connections, or one connection's conversations ---------- */

type ListProps = ToolRenderProps<z.infer<typeof ConversationsList.schema>>;
function ListHeader({ target, invocation, result }: ListProps) {
  const i18n = useI18n(), data = result?.data;
  const connectionId = inputText(target, "connectionId"), since = inputText(target, "since") !== undefined;
  return <ToolHeader label={i18n.text(messages.conversations)}
    subject={useToolResourceSubject(invocation.resource)} summary={connectionId}
    meta={data && [since && i18n.text(messages.changes), data.kind === "connections"
      ? i18n.formatMessage(messages.connectionCount, { count: data.connections.length, truncated: data.truncated })
      : i18n.formatMessage(messages.conversationCount, { count: data.conversations.length, truncated: data.truncated })].filter(Boolean).join(" · ")} />;
}
function ListBody({ target, result }: ListProps) {
  const i18n = useI18n(), data = result?.data;
  if (!data) return null;
  const rows = data.kind === "connections"
    ? data.connections.map(connection => <ConnectionLine key={connection.id} connection={connection} />)
    : data.conversations.map(conversation => <ConversationLine key={JSON.stringify([conversation.conversationId, conversation.threadId ?? null])}
      conversation={conversation} />);
  if (!rows.length) return <Note>{i18n.text(data.kind === "connections" ? messages.noConnections
    : inputText(target, "since") === undefined ? messages.noConversations : messages.noChanges)}</Note>;
  return <div className={shared.toolStack}>
    <ToolScrollArea className={shared.toolScrollTall}><ul className={styles.toolList}>{rows.slice(0, TOOL_BODY_LINE_LIMIT)}</ul></ToolScrollArea>
    <Omitted count={rows.length - TOOL_BODY_LINE_LIMIT} />
    {data.truncated && <Note>{i18n.text(messages.truncated)}</Note>}
  </div>;
}
/** Status is an icon for every row; its label is visible only when the connection is not connected. */
function ConnectionLine({ connection }: { connection: MessagingConnectionInfo }) {
  const i18n = useI18n(), connected = connection.status === "connected";
  return <li className={styles.connectionLine}>
    <div className={shared.row}>
      <StatusIcon tone={statusTone[connection.status]} className={shared.iconSm} />
      <TooltipHint content={`${connection.name} · ${connection.id}`}><span className={cn(shared.truncate, !connection.enabled && shared.muted)}>
        {connection.name}</span></TooltipHint>
      {connection.identity && <TooltipHint content={connection.identity}><span className={cn("type-caption", shared.truncate)}>{connection.identity}</span></TooltipHint>}
      <span className={connected ? shared.srOnly : cn("type-caption", styles.trailingMeta)}>{i18n.text(statusLabel[connection.status])}</span>
    </div>
    {connection.error && <TooltipHint content={connection.error}><p className={cn("type-caption", styles.connectionError)}>{connection.error}</p></TooltipHint>}
  </li>;
}
function ConversationLine({ conversation }: { conversation: MessagingConversation }) {
  const i18n = useI18n();
  const Icon = conversation.threadId ? Hash : kindIcon[conversation.kind] ?? MessageSquare;
  return <li className={styles.conversationLine}>
    <Icon aria-hidden="true" size={14} className={shared.shrink} />
    <TooltipHint content={[conversation.title, conversation.conversationId, conversation.threadId].filter(Boolean).join(" · ")}><span className={shared.truncate}>
      {conversation.title}</span></TooltipHint>
    {conversation.change && <Badge variant="secondary" className={styles.changeBadge}>
      {i18n.text(conversation.change === "discovered" ? messages.newConversation : messages.newMessages)}</Badge>}
    {conversation.activity && <TooltipHint content={i18n.formatDate(Date.parse(conversation.activity), { dateStyle: "full", timeStyle: "medium" })}><time dateTime={conversation.activity} className={cn("type-caption", styles.trailingMeta, shared.tabular)}>
      {relativeTime(i18n, conversation.activity)}</time></TooltipHint>}
  </li>;
}

/* ---------- subscribe: the header states the target and the requested state ---------- */

type SubscribeProps = ToolRenderProps<z.infer<typeof ConversationsSubscribe.schema>>;
function SubscribeHeader({ target, args, invocation, result }: SubscribeProps) {
  const i18n = useI18n(), data = result?.data;
  const requested = inputField(args, "enabled"), enabled = data?.enabled ?? (typeof requested === "boolean" ? requested : undefined);
  const StateIcon = enabled ? Bell : BellOff;
  return <ToolHeader label={i18n.text(messages.notification)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data?.title ?? inputText(target, "conversationId") ?? inputText(target, "connectionId")}
    meta={enabled !== undefined && <span className={styles.subscribeMeta}>
      <StateIcon aria-hidden="true" size={12} />{i18n.text(enabled ? messages.on : messages.off)}</span>} />;
}

/* ---------- read: a compact transcript grouped by day and sender ---------- */

type ReadProps = ToolRenderProps<z.infer<typeof ChatRead.schema>>;
function ReadHeader({ invocation, result }: ReadProps) {
  const i18n = useI18n(), data = result?.data;
  return <ToolHeader label={i18n.text(messages.read)} subject={useToolResourceSubject(invocation.resource)}
    meta={data && i18n.formatMessage(messages.messageCount, { count: data.messages.length, truncated: data.truncated })} />;
}
function ReadBody({ target, result }: ReadProps) {
  const i18n = useI18n(), object = useRendererResource(), data = result?.data;
  if (!data) return null;
  if (!data.messages.length) return <Note>{i18n.text(inputText(target, "since") === undefined ? messages.noMessages : messages.noNewMessages)}</Note>;
  return <div className={shared.toolStackSpacious}>
    <ToolScrollArea><Transcript items={data.messages} content={object.content} /></ToolScrollArea>
    {data.truncated && <Note>{i18n.text(messages.truncated)}</Note>}
  </div>;
}
/** A day marker opens each local day; consecutive messages of one sender share a name and time line; platform messages are centered captions. */
function Transcript({ items, content }: { items: readonly ChatMessage[]; content: ContentReader }) {
  const i18n = useI18n();
  const byId = new Map(items.map(message => [message.id, message]));
  const nameOf = (message: MessagingMessage) => message.sender.role === "self" ? i18n.text(messages.you) : message.sender.name;
  const groups = groupTimeline(items);
  return <div className={shared.toolStackSpacious}>{groups.map((group, index) => {
    const first = group.messages[0]!, sentAt = Date.parse(first.sentAt);
    return <Fragment key={first.id}>
      {groups[index - 1]?.day !== group.day && <Marker variant="separator" className={styles.dayMarker}>
        <MarkerContent>{i18n.formatDate(sentAt, { dateStyle: "medium" })}</MarkerContent></Marker>}
      {group.sender.role === "system"
        ? group.messages.map(message => <p key={message.id} className={cn("type-caption", styles.systemCaption)}>{messagingText(message)}</p>)
        : <section className={shared.stackSm}>
          <header className={styles.transcriptHeader}>
            <span className={cn(styles.transcriptSender, group.sender.role === "self" && shared.primaryText)}>{nameOf(first)}</span>
            <TooltipHint content={i18n.formatDate(sentAt, { dateStyle: "full", timeStyle: "medium" })}><time dateTime={first.sentAt} className={cn("type-caption", shared.shrink, shared.tabular)}>
              {i18n.formatDate(sentAt, { hour: "2-digit", minute: "2-digit" })}</time></TooltipHint>
          </header>
          {group.messages.map(message => <div key={message.id} className={shared.stackXs}>
            {(message.replyTo || message.quote) && <QuoteLine id={message.replyTo} quote={message.quote}
              quoted={message.replyTo ? byId.get(message.replyTo) : undefined} nameOf={nameOf} />}
            <MessageBody message={message} content={content} />
          </div>)}
        </section>}
    </Fragment>;
  })}</div>;
}
/** An embedded quote remains readable when the original message is outside this result. */
function QuoteLine({ id, quote, quoted, nameOf }: {
  id: string | undefined; quote: ChatMessage["quote"]; quoted: ChatMessage | undefined; nameOf(message: MessagingMessage): string;
}) {
  const i18n = useI18n(), object = useRendererResource(), snapshot = quote ?? quoted;
  return <div className={shared.stackXs}>
    <p className={cn("type-caption", styles.transcriptQuote)}>
      {quoted ? <>
        <span className={shared.srOnly}>{i18n.formatMessage(messages.inReplyTo, { name: nameOf(quoted) })}: </span>
        <span aria-hidden="true" className={styles.transcriptQuoteAuthor}>{nameOf(quoted)} </span>
      </> : id ? i18n.formatMessage(messages.replyToId, { id }) : null}
      {snapshot && <> {messagingText(snapshot)}</>}
    </p>
    {quote && <MessageAttachments parts={chatFiles(quote)} content={object.content} />}
  </div>;
}
/** A message without a bubble: attachments first, then its text. */
function MessageBody({ message, content }: { message: ChatMessage; content: ContentReader }) {
  return <div className={shared.stackSm}>
    <MessageAttachments parts={chatFiles(message)} content={content} />
    {chatTexts(message).map((text, index) => <p key={index} className={cn("type-body", shared.preWrapAnywhere)}>{text}</p>)}
  </div>;
}

/* ---------- send: the draft streams in; the accepted message replaces it ---------- */

type SendProps = ToolRenderProps<z.infer<typeof ChatSend.schema>>;
function SendHeader({ phase, target, invocation, result }: SendProps) {
  const i18n = useI18n(), replyTo = inputText(target, "replyTo");
  return <ToolHeader label={i18n.text(messages.send)} subject={useToolResourceSubject(invocation.resource)}
    summary={replyTo && i18n.formatMessage(messages.replyToId, { id: replyTo })}
    meta={phase === "settled" && result.kind === "succeeded" ? i18n.text(messages.sent) : undefined} />;
}
function SendBody({ args, result, phase }: SendProps) {
  const object = useRendererResource(), data = result?.data;
  if (data) return <ToolScrollArea><MessageBody message={data} content={object.content} /></ToolScrollArea>;
  const draft = <DraftParts args={args} />;
  return phase === "input" ? <StreamingPreview>{draft}</StreamingPreview> : <ToolScrollArea>{draft}</ToolScrollArea>;
}
function DraftParts({ args }: { args: Json }) {
  return <div className={shared.stackSm}>{partsOf(args).map((part, index) => {
    if (inputText(part, "kind") === "text") {
      const text = inputText(part, "text");
      return text ? <p key={index} className={cn("type-body", shared.preWrapAnywhere)}>{toolTextTail(text)}</p> : null;
    }
    const file = fileReferencePartSchema.safeParse(part);
    return file.success ? <p key={index} className={cn("type-caption", shared.rowSm)}>
      <Paperclip aria-hidden="true" size={12} className={shared.shrink} /><span className={shared.truncate}>{inputFileName(file.data)}</span>
    </p> : null;
  })}</div>;
}

/* ---------- see: the attachment's name and size, then its preview ---------- */

type SeeProps = ToolRenderProps<z.infer<typeof ChatSee.schema>>;
function SeeHeader({ target, invocation, result }: SeeProps) {
  const i18n = useI18n(), data = result?.data;
  return <ToolHeader label={i18n.text(mediaMessages.preview)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data?.filename ?? inputText(target, "fileId")}
    meta={data && formatFileSize(i18n, data.size)} />;
}
function SeeBody({ result }: SeeProps) {
  const object = useRendererResource(), image = result?.data;
  return image ? <FilePreview content={object.content} part={{ kind: "file", file: image.file, ref: image.ref,
    mediaType: image.mediaType, size: image.size, ...(image.filename ? { filename: image.filename } : {}) }} /> : null;
}

export const messagingToolRenderers = [
  toolRenderer(ConversationsList, {
    label: messages.conversations, icon: <List size={14} />,
    input: { headerRenderer: ListHeader },
    execution: { headerRenderer: ListHeader, bodyRenderer: null },
    result: { headerRenderer: ListHeader, bodyRenderer: ListBody },
  }),
  toolRenderer(ConversationsSubscribe, {
    label: messages.notification, icon: <Bell size={14} />,
    input: { headerRenderer: SubscribeHeader },
    execution: { headerRenderer: SubscribeHeader, bodyRenderer: null },
    result: { headerRenderer: SubscribeHeader, bodyRenderer: null },
  }),
  toolRenderer(ChatRead, {
    label: messages.read, icon: <MessageSquare size={14} />,
    input: { headerRenderer: ReadHeader },
    execution: { headerRenderer: ReadHeader, bodyRenderer: null },
    result: { headerRenderer: ReadHeader, bodyRenderer: ReadBody },
  }),
  toolRenderer(ChatSee, {
    label: mediaMessages.preview, icon: <Eye size={14} />,
    input: { headerRenderer: SeeHeader },
    execution: { headerRenderer: SeeHeader, bodyRenderer: null },
    result: { headerRenderer: SeeHeader, bodyRenderer: SeeBody },
  }),
  toolRenderer(ChatSend, {
    label: messages.send, icon: <Send size={14} />,
    input: { headerRenderer: SendHeader, bodyRenderer: SendBody, streaming: ({ args }) => partsOf(args).length > 0 },
    execution: { headerRenderer: SendHeader, bodyRenderer: SendBody },
    result: { headerRenderer: SendHeader, bodyRenderer: SendBody },
  }),
];
