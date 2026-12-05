import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import type { ReactNode } from "react";
import type { z } from "zod";
import { ListPlus, ScanSearch, CirclePlus, CircleMinus, Users, Bot, MessageSquareText, PenLine, Link } from "lucide-react";
import { toolRenderer, useI18n, useRendererResources, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { ToolScrollArea, useToolResourceTypeSubject } from "@asterism-app/ui/tool-content";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ItemGroup, Item, ItemContent, ItemTitle, ItemMedia } from "@asterism-app/ui/ui/item";
import { StatusText } from "@asterism-app/ui/ui/status";
import { Separator } from "@asterism-app/ui/ui/separator";
import { Badge } from "@asterism-app/ui/ui/badge";
import { resourceMessages as messages } from "../messages/resources";
import { agentsMessages } from "../messages/agents";
import { inputField, inputText } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { AgentListResult, CreationListResult, CreationInspectResult, ResourceCreateResult, ResourceRemoveResult, ResourceRenameResult, ResourceLinkResult } from "./contract";
import { useCreationDirectory, prepareCreationDirectory } from "./directory";

function ResourceType({ kind }: { kind: string }) {
  return <Badge variant="secondary" className="max-w-full py-0 type-caption font-normal">
    {useToolResourceTypeSubject(kind)}
  </Badge>;
}

/** Results retain the type from that call; the current entry-point catalog only supplements calls that have not finished. */
function CreationHeader({ label, creationId, kind, title }: {
  label: string; creationId?: string; kind?: string; title?: string;
}) {
  const directory = useCreationDirectory();
  const i18n = useI18n();
  const resourceKind = kind ?? (creationId ? directory.kinds.get(creationId) : undefined);
  return <ToolHeader label={label} subject={useToolResourceTypeSubject(resourceKind)}
    summary={title} meta={creationId && !resourceKind && directory.failed ? i18n.text(messages.directoryUnavailable) : undefined} />;
}

function Field({ label, children, monospace = true }: { label: string; children: ReactNode; monospace?: boolean }) {
  return <div className="space-y-1">
    <dt className="type-caption text-muted-foreground">{label}</dt>
    <dd className={monospace ? "type-caption break-all font-mono" : "type-caption"}>{children}</dd>
  </div>;
}

type ListProps = ToolRenderProps<z.infer<typeof CreationListResult.schema>>;
type AgentListProps = ToolRenderProps<z.infer<typeof AgentListResult.schema>>;
function AgentListHeader({ result }: AgentListProps) {
  const i18n = useI18n();
  return <ToolHeader label={i18n.text(messages.agents)}
    meta={result?.data && i18n.formatMessage(messages.agentCount, { count: result.data.length })} />;
}
function AgentListBody({ result }: AgentListProps) {
  const i18n = useI18n();
  const entries = result?.data;
  if (!entries) return null;
  if (!entries.length) return <p className="type-caption">{i18n.text(messages.noAgents)}</p>;
  return <div className="@container/agents flex flex-col gap-3">
    <ToolScrollArea className="max-h-80"><ItemGroup className="grid grid-cols-1 items-stretch gap-3 @min-[36rem]/agents:grid-cols-2">
      {entries.slice(0, TOOL_BODY_LINE_LIMIT).map(entry => <Item key={entry.id} role="listitem"
        size="sm" className="min-w-0 flex-col items-stretch gap-3 bg-card">
        <div className="flex min-w-0 items-center gap-3">
          <ItemMedia variant="icon" className="text-muted-foreground"><Bot aria-hidden="true" /></ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="w-full break-words">{entry.id}</ItemTitle>
          </ItemContent>
        </div>
        {entry.description && <p className="type-caption whitespace-pre-wrap break-words text-pretty text-muted-foreground">
          {entry.description}
        </p>}
        <dl><Field label={i18n.formatMessage(agentsMessages.delegateTargets)} monospace={false}>
          {entry.delegates === null ? i18n.formatMessage(agentsMessages.resourcesAll)
            : entry.delegates.length ? entry.delegates.join(", ") : i18n.formatMessage(agentsMessages.none)}
        </Field></dl>
        {!!entry.examples.length && <div className="mt-auto space-y-2">
          <Separator />
          <p className="flex items-center gap-1.5 type-label text-muted-foreground">
            <MessageSquareText className="size-3.5 shrink-0" aria-hidden="true" />
            {i18n.text(messages.examples)}
          </p>
          <ul className="space-y-2 pl-4 type-caption list-disc marker:text-muted-foreground">
            {entry.examples.map((example, index) => <li key={index}
              className="whitespace-pre-wrap break-words text-pretty">{example}</li>)}
          </ul>
        </div>}
      </Item>)}
    </ItemGroup></ToolScrollArea>
    {entries.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption text-muted-foreground">
      {i18n.formatMessage(messages.omitted, { count: entries.length - TOOL_BODY_LINE_LIMIT })}
    </p>}
  </div>;
}
function ListHeader({ result }: ListProps) {
  const i18n = useI18n();
  return <ToolHeader label={i18n.text(messages.list)}
    meta={result?.data && i18n.formatMessage(messages.count, { count: result.data.length })} />;
}
/** Entries carry only a type and a description, so cards keep the icon beside the text instead of stacking sections. */
function CreationCard({ entry }: { entry: z.infer<typeof CreationListResult.schema>[number] }) {
  const i18n = useI18n();
  const resource = useRendererResources().get(entry.resourceKind);
  return <Item role="listitem" size="sm" className="min-w-0 flex-nowrap items-start gap-3 bg-card px-3 py-2.5">
    <ItemMedia variant="icon" className="text-muted-foreground">{resource.icon}</ItemMedia>
    <ItemContent className="min-w-0 gap-0.5">
      <ItemTitle className="w-full break-words">{i18n.text(resource.label)}</ItemTitle>
      <p className="type-caption whitespace-pre-wrap break-words text-pretty text-muted-foreground">{entry.description}</p>
      {entry.notice && <TooltipHint content={entry.notice}><div className="mt-1">
        <StatusText tone="warning">{i18n.text(messages.restricted)}</StatusText>
      </div></TooltipHint>}
    </ItemContent>
  </Item>;
}
function ListBody({ result }: ListProps) {
  const i18n = useI18n();
  const entries = result?.data;
  if (!entries) return null;
  if (!entries.length) return <p className="type-caption">{i18n.text(messages.empty)}</p>;
  return <div className="@container/creations flex flex-col gap-2">
    <ToolScrollArea className="max-h-80"><ItemGroup className="grid grid-cols-1 items-stretch gap-2 @min-[36rem]/creations:grid-cols-2">
      {entries.slice(0, TOOL_BODY_LINE_LIMIT).map(entry => <CreationCard key={entry.id} entry={entry} />)}
    </ItemGroup></ToolScrollArea>
    {entries.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption text-muted-foreground">
      {i18n.formatMessage(messages.omitted, { count: entries.length - TOOL_BODY_LINE_LIMIT })}
    </p>}
  </div>;
}

type InspectProps = ToolRenderProps<z.infer<typeof CreationInspectResult.schema>>;
function InspectHeader({ args, phase, result }: InspectProps) {
  const i18n = useI18n();
  return <CreationHeader label={i18n.text(messages.inspect)}
    creationId={phase === "settled" ? undefined : inputText(args, "creation_id")} kind={result?.data?.resourceKind} />;
}
function InspectBody({ result }: InspectProps) {
  const i18n = useI18n();
  const entry = result?.data;
  if (!entry) return null;
  return <ToolScrollArea contentClassName="flex flex-col gap-3">
    <p className="type-caption whitespace-pre-wrap break-words">{entry.description}</p>
    {!!entry.guidelines.length && <section className="space-y-2">
      <p className="type-label">{i18n.text(messages.guidelines)}</p>
      <ul className="list-disc space-y-1 pl-4 type-caption whitespace-pre-wrap break-words">
        {entry.guidelines.map((line, index) => <li key={index}>{line}</li>)}
      </ul>
    </section>}
  </ToolScrollArea>;
}

type CreateProps = ToolRenderProps<z.infer<typeof ResourceCreateResult.schema>>;
function CreateHeader({ args, phase, result }: CreateProps) {
  const i18n = useI18n();
  const created = phase === "settled" && result.kind === "succeeded" && result.data && "title" in result.data
    ? result.data : null;
  return <CreationHeader label={i18n.text(messages.create)} creationId={phase === "settled" ? undefined : inputText(args, "creation_id")}
    kind={result?.data?.type} title={created?.title} />;
}
function CreateBody({ result }: CreateProps) {
  const i18n = useI18n();
  const resource = result?.data;
  if (!resource) return null;
  return <dl className="space-y-2">
    {"resource_id" in resource && <Field label={i18n.text(messages.resourceId)}>{resource.resource_id}</Field>}
    <Field label={i18n.text(messages.kind)} monospace={false}><ResourceType kind={resource.type} /></Field>
  </dl>;
}

type RemoveProps = ToolRenderProps<z.infer<typeof ResourceRemoveResult.schema>>;
function RemoveHeader({ args, result }: RemoveProps) {
  const i18n = useI18n();
  const id = result?.data?.resource_id ?? inputText(args, "resource_id");
  return <ToolHeader label={i18n.text(messages.remove)}
    subject={id && <TooltipHint content={id}><span className="font-mono">{id}</span></TooltipHint>} />;
}
function RemoveBody({ result }: RemoveProps) {
  const i18n = useI18n();
  const resource = result?.data;
  if (!resource) return null;
  return <div className="space-y-3">
    {result.kind === "succeeded" && <p className="type-caption">{i18n.text(messages.removed)}</p>}
    <dl><Field label={i18n.text(messages.resourceId)}>{resource.resource_id}</Field></dl>
  </div>;
}

function RenameHeader({ args, result }: ToolRenderProps<z.infer<typeof ResourceRenameResult.schema>>) {
  const id = result?.data?.resource_id ?? inputText(args, "resource_id");
  return <ToolHeader label={useI18n().text(messages.rename)}
    subject={id && <TooltipHint content={id}><span className="font-mono">{id}</span></TooltipHint>}
    summary={result?.data?.title ?? inputText(args, "title")} />;
}
const renameView = { headerRenderer: RenameHeader };
function LinkHeader({ args, result }: ToolRenderProps<z.infer<typeof ResourceLinkResult.schema>>) {
  const linked = result?.data?.linked ?? inputField(args, "linked");
  const receiverId = result?.data?.receiver_id ?? inputText(args, "receiver_id");
  const resourceId = result?.data?.resource_id ?? inputText(args, "resource_id") ?? "self";
  const isSelf = resourceId === "self";
  const label = isSelf
    ? (linked === true ? messages.expose : linked === false ? messages.unexpose : messages.link)
    : (linked === true ? messages.linkResource : linked === false ? messages.unlinkResource : messages.link);
  const subjectText = isSelf ? receiverId : receiverId ? `${resourceId} → ${receiverId}` : resourceId;
  return <ToolHeader label={useI18n().text(label)}
    subject={subjectText && <TooltipHint content={subjectText}><span className="font-mono">{subjectText}</span></TooltipHint>} />;
}
const linkView = { headerRenderer: LinkHeader };
const listView = { headerRenderer: ListHeader, bodyRenderer: ListBody };
const agentListView = { headerRenderer: AgentListHeader, bodyRenderer: AgentListBody };
const inspectView = { headerRenderer: InspectHeader, bodyRenderer: InspectBody };
const createView = { headerRenderer: CreateHeader, bodyRenderer: CreateBody };
const removeView = { headerRenderer: RemoveHeader, bodyRenderer: RemoveBody };

export default {
  prepare: prepareCreationDirectory,
  resources: [], cards: [],
  tools: [
    toolRenderer(AgentListResult, {
      label: messages.agents, icon: <Users className="size-3.5" />,
      input: { headerRenderer: AgentListHeader }, execution: agentListView, result: agentListView,
    }),
    toolRenderer(CreationListResult, {
      label: messages.list, icon: <ListPlus className="size-3.5" />,
      input: { headerRenderer: ListHeader }, execution: listView, result: listView,
    }),
    toolRenderer(CreationInspectResult, {
      label: messages.inspect, icon: <ScanSearch className="size-3.5" />,
      input: { headerRenderer: InspectHeader }, execution: inspectView, result: inspectView,
    }),
    toolRenderer(ResourceCreateResult, {
      label: messages.create, icon: <CirclePlus className="size-3.5" />,
      input: { headerRenderer: CreateHeader }, execution: createView, result: createView,
    }),
    toolRenderer(ResourceRemoveResult, {
      label: messages.remove, icon: <CircleMinus className="size-3.5" />,
      input: { headerRenderer: RemoveHeader }, execution: removeView, result: removeView,
    }),
    toolRenderer(ResourceRenameResult, {
      label: messages.rename, icon: <PenLine className="size-3.5" />,
      input: renameView, execution: renameView, result: renameView,
    }),
    toolRenderer(ResourceLinkResult, {
      label: messages.link, icon: <Link className="size-3.5" />,
      input: linkView, execution: linkView, result: linkView,
    }),
  ],
} satisfies RendererModule;
