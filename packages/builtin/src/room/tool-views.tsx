import type { z } from "zod";
import { AtSign, MessageSquareText, PenLine, Send, Users } from "lucide-react";
import { agentUrl } from "@asterism-app/sdk/contracts";
import { toolRenderer, useI18n, useRendererResource, type I18n, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { Markdown, ReferenceChip, ToolHeader, ToolScrollArea, useToolResourceSubject, Badge, cn } from "@asterism-app/sdk/ui";
import { SkillReferences } from "../skills/references";
import { partsOf } from "../shared/send-view";
import { inputText } from "../shared/tool-preview";
import { roomMessages as messages } from "../messages/room";
import { reactorMessages } from "../messages/reactor";
import { RoomList, RoomRead, RoomSend, RoomSetTopic, type RoomSender } from "./contract";
import { roomMessageText } from "./timeline";
import shared from "../shared/shared.module.css";
import styles from "./room.module.css";

type ListProps = ToolRenderProps<z.infer<typeof RoomList.schema>>;
function ListHeader({ invocation, result }: ListProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader label={i18n.text(messages.listTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data?.topic ?? undefined}
    meta={data && i18n.formatMessage(messages.memberCount, { count: data.members.length })} />;
}
function ListBody({ result }: ListProps) {
  const i18n = useI18n();
  const object = useRendererResource();
  const data = result?.data;
  if (!data) return null;
  return <SkillReferences><div className={styles.toolSection}>
    {data.topic && <p className="type-caption">{data.topic}</p>}
    {data.members.length
      ? <div className={styles.chipGroup}>
        {data.members.map((member, index) => (
          <ReferenceChip key={`${member.title}:${member.type}:${index}`} href={agentUrl(member.title)} sessionId={object.ref.sessionId} openable>
            {member.title}
          </ReferenceChip>
        ))}
      </div>
      : <p className="type-caption">{i18n.text(messages.noMembers)}</p>}
  </div></SkillReferences>;
}

export function roomSenderName(sender: RoomSender, i18n: I18n): string {
  if (sender.kind === "user") return i18n.text(messages.you);
  if (sender.kind === "reactor") return `${sender.title} · ${i18n.text(reactorMessages.title)}`;
  return sender.title;
}

type ReadProps = ToolRenderProps<z.infer<typeof RoomRead.schema>>;
function ReadHeader({ invocation, result }: ReadProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader label={i18n.text(messages.readTool)}
    subject={useToolResourceSubject(invocation.resource)}
    meta={data && i18n.formatMessage(messages.messageCount, { count: data.messages.length })} />;
}
function ReadBody({ result }: ReadProps) {
  const i18n = useI18n();
  const object = useRendererResource();
  const data = result?.data;
  if (!data) return null;
  if (!data.messages.length) return <p className="type-caption">{i18n.text(messages.noMessages)}</p>;
  return <SkillReferences><ToolScrollArea className={styles.readScroll}>
    <ul className={styles.readList}>
      {data.messages.map(entry => {
        const text = roomMessageText(entry.parts);
        return <li key={entry.id} className={styles.readMessage}>
          <div className={styles.readMessageHeader}>
            <span className={styles.readMessageSender}>
              {entry.sender.kind !== "agent"
                ? roomSenderName(entry.sender, i18n)
                : <ReferenceChip href={agentUrl(entry.sender.title)} sessionId={object.ref.sessionId} appearance="link" openable>{entry.sender.title}</ReferenceChip>}
            </span>
            <time dateTime={entry.sentAt} className={cn("type-caption", shared.tabular)}>
              {i18n.formatDate(Date.parse(entry.sentAt), { hour: "2-digit", minute: "2-digit" })}
            </time>
          </div>
          {text && <Markdown>{text}</Markdown>}
        </li>;
      })}
    </ul>
  </ToolScrollArea></SkillReferences>;
}

type SendProps = ToolRenderProps<z.infer<typeof RoomSend.schema>>;
function SendHeader({ invocation, result }: SendProps) {
  const i18n = useI18n();
  const data = result?.data;
  const meta = data
    ? data.notified.length
      ? i18n.formatMessage(messages.notifiedCount, { count: data.notified.length })
      : i18n.text(messages.noNotified)
    : undefined;
  return <ToolHeader label={i18n.text(messages.sendTool)}
    subject={useToolResourceSubject(invocation.resource)} meta={meta} />;
}
function SendBody({ args, result }: SendProps) {
  const i18n = useI18n();
  const object = useRendererResource();
  const text = partsOf(args).flatMap(part =>
    part && typeof part === "object" && !Array.isArray(part) && part.kind === "text" && typeof part.text === "string"
      ? [part.text] : []).join("\n").trim();
  const notified = result?.data?.notified ?? [];
  if (!text && !notified.length) return null;
  return <SkillReferences><div className={styles.toolSection}>
    {text && <ToolScrollArea className={styles.sendScroll}><Markdown>{text}</Markdown></ToolScrollArea>}
    {notified.length > 0 && <div className={styles.notifiedRow}>
      <Badge variant="outline" className={styles.notifiedBadge}>
        <AtSign size={12} aria-hidden />{i18n.text(messages.notifiedLabel)}
      </Badge>
      {notified.map((agent, index) => (
        <ReferenceChip key={`${agent.title}:${agent.type}:${index}`} href={agentUrl(agent.title)} sessionId={object.ref.sessionId} openable>
          {agent.title}
        </ReferenceChip>
      ))}
    </div>}
  </div></SkillReferences>;
}

type TopicProps = ToolRenderProps<z.infer<typeof RoomSetTopic.schema>>;
function TopicHeader({ args, invocation, result }: TopicProps) {
  const i18n = useI18n();
  const topic = result?.data ? result.data.topic : inputText(args, "topic") ?? null;
  const label = topic ? messages.setTopicTool : messages.clearTopicTool;
  return <ToolHeader label={i18n.text(label)}
    subject={useToolResourceSubject(invocation.resource)} summary={topic ?? undefined} />;
}

const listView = { headerRenderer: ListHeader, bodyRenderer: ListBody };
const readView = { headerRenderer: ReadHeader, bodyRenderer: ReadBody };
const sendView = { headerRenderer: SendHeader, bodyRenderer: SendBody };
const topicView = { headerRenderer: TopicHeader };

export const roomToolRenderers = [
  toolRenderer(RoomList, {
    label: messages.listTool, icon: <Users size={14} />,
    input: { headerRenderer: ListHeader }, execution: listView, result: listView,
  }),
  toolRenderer(RoomRead, {
    label: messages.readTool, icon: <MessageSquareText size={14} />,
    input: { headerRenderer: ReadHeader }, execution: readView, result: readView,
  }),
  toolRenderer(RoomSend, {
    label: messages.sendTool, icon: <Send size={14} />,
    input: { headerRenderer: SendHeader }, execution: sendView, result: sendView,
  }),
  toolRenderer(RoomSetTopic, {
    label: messages.setTopicTool, icon: <PenLine size={14} />,
    input: topicView, execution: topicView, result: topicView,
  }),
];
