import type { z } from "zod";
import { AtSign, MessageSquareText, PenLine, Send, Users } from "lucide-react";
import { agentUrl } from "@asterism-app/sdk/contracts";
import { toolRenderer, useI18n, useRendererObject, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { Markdown } from "@asterism-app/ui/markdown";
import { ReferenceChip } from "@asterism-app/ui/reference-chip";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ToolScrollArea, useToolResourceSubject } from "@asterism-app/ui/tool-content";
import { Badge } from "@asterism-app/ui/ui/badge";
import { SkillReferences } from "../skills/references";
import { partsOf } from "../shared/send-view";
import { inputText } from "../shared/tool-preview";
import { roomMessages as messages } from "../messages/room";
import { RoomList, RoomRead, RoomSend, RoomSetTopic } from "./contract";
import { roomMessageText } from "./timeline";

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
  const object = useRendererObject();
  const data = result?.data;
  if (!data) return null;
  return <SkillReferences><div className="space-y-2.5 select-text">
    {data.topic && <p className="type-caption text-muted-foreground">{data.topic}</p>}
    {data.members.length
      ? <div className="flex flex-wrap gap-1.5">
        {data.members.map((member, index) => (
          <ReferenceChip key={`${member.title}:${member.type}:${index}`} href={agentUrl(member.title)} sessionId={object.ref.sessionId} openable>
            {member.title}
          </ReferenceChip>
        ))}
      </div>
      : <p className="type-caption text-muted-foreground">{i18n.text(messages.noMembers)}</p>}
  </div></SkillReferences>;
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
  const object = useRendererObject();
  const data = result?.data;
  if (!data) return null;
  if (!data.messages.length) return <p className="type-caption text-muted-foreground">{i18n.text(messages.noMessages)}</p>;
  return <SkillReferences><ToolScrollArea className="max-h-72">
    <ul className="space-y-2 select-text">
      {data.messages.map(entry => {
        const text = roomMessageText(entry.parts);
        return <li key={entry.id} className="rounded-md bg-card px-2.5 py-2 text-xs">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="font-medium">
              {entry.sender.kind === "user"
                ? i18n.text(messages.you)
                : <ReferenceChip href={agentUrl(entry.sender.title)} sessionId={object.ref.sessionId} appearance="link" openable>{entry.sender.title}</ReferenceChip>}
            </span>
            <time dateTime={entry.sentAt} className="type-caption tabular-nums text-muted-foreground">
              {i18n.formatDate(Date.parse(entry.sentAt), { hour: "2-digit", minute: "2-digit" })}
            </time>
          </div>
          {text && <div className="prose-sm"><Markdown>{text}</Markdown></div>}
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
  const object = useRendererObject();
  const text = partsOf(args).flatMap(part =>
    part && typeof part === "object" && !Array.isArray(part) && part.kind === "text" && typeof part.text === "string"
      ? [part.text] : []).join("\n").trim();
  const notified = result?.data?.notified ?? [];
  if (!text && !notified.length) return null;
  return <SkillReferences><div className="space-y-2.5 select-text">
    {text && <ToolScrollArea className="max-h-64"><Markdown>{text}</Markdown></ToolScrollArea>}
    {notified.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
        <AtSign className="size-3" aria-hidden />{i18n.text(messages.notifiedLabel)}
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
    label: messages.listTool, icon: <Users className="size-3.5" />,
    input: { headerRenderer: ListHeader }, execution: listView, result: listView,
  }),
  toolRenderer(RoomRead, {
    label: messages.readTool, icon: <MessageSquareText className="size-3.5" />,
    input: { headerRenderer: ReadHeader }, execution: readView, result: readView,
  }),
  toolRenderer(RoomSend, {
    label: messages.sendTool, icon: <Send className="size-3.5" />,
    input: { headerRenderer: SendHeader }, execution: sendView, result: sendView,
  }),
  toolRenderer(RoomSetTopic, {
    label: messages.setTopicTool, icon: <PenLine className="size-3.5" />,
    input: topicView, execution: topicView, result: topicView,
  }),
];
