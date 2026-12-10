import { TooltipHint, ToolScrollArea, useToolResourceTypeSubject, ToolHeader, ItemGroup, Item, ItemContent, ItemTitle, ItemMedia, StatusText, Separator, Badge, cn } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import type { z } from "zod";
import { ListPlus, ScanSearch, CirclePlus, CircleMinus, Users, Bot, MessageSquareText, PenLine, Link } from "lucide-react";
import { toolRenderer, useI18n, useRendererResources, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { resourceMessages as messages } from "../messages/resources";
import { agentsMessages } from "../messages/agents";
import { inputField, inputText } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { AgentListResult, CreationListResult, CreationInspectResult, ResourceCreateResult, ResourceRemoveResult, ResourceRenameResult, ResourceLinkResult } from "./contract";
import { useCreationDirectory, prepareCreationDirectory } from "./directory";
import shared from "../shared/shared.module.css";
import styles from "./resources.module.css";

function ResourceType({ kind }: { kind: string }) {
  return <Badge variant="secondary" className={cn("type-caption", styles.resourceTypeBadge)}>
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
  return <div className={shared.stackXs}>
    <dt className="type-caption">{label}</dt>
    <dd className={cn("type-caption", monospace && styles.fieldCode)}>{children}</dd>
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
  return <div className={styles.agentsContainer}>
    <ToolScrollArea className={shared.toolScrollTall}><ItemGroup className={styles.agentsGrid}>
      {entries.slice(0, TOOL_BODY_LINE_LIMIT).map(entry => <Item key={entry.id} role="listitem"
        size="sm" className={styles.agentCard}>
        <div className={styles.agentHeader}>
          <ItemMedia variant="icon" className={shared.muted}><Bot aria-hidden="true" /></ItemMedia>
          <ItemContent className={shared.minW0}>
            <ItemTitle className={styles.cardTitle}>{entry.id}</ItemTitle>
          </ItemContent>
        </div>
        {entry.description && <p className={cn("type-caption", styles.cardDescription)}>
          {entry.description}
        </p>}
        <dl><Field label={i18n.formatMessage(agentsMessages.delegateTargets)} monospace={false}>
          {entry.delegates === null ? i18n.formatMessage(agentsMessages.resourcesAll)
            : entry.delegates.length ? entry.delegates.join(", ") : i18n.formatMessage(agentsMessages.none)}
        </Field></dl>
        {!!entry.examples.length && <div className={styles.examplesSection}>
          <Separator />
          <p className={cn("type-label", shared.rowSm)}>
            <MessageSquareText size={14} className={shared.shrink} aria-hidden="true" />
            {i18n.text(messages.examples)}
          </p>
          <ul className={cn("type-caption", styles.examplesList)}>
            {entry.examples.map((example, index) => <li key={index}
              className={styles.exampleItem}>{example}</li>)}
          </ul>
        </div>}
      </Item>)}
    </ItemGroup></ToolScrollArea>
    {entries.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption">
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
  return <Item role="listitem" size="sm" className={styles.creationCard}>
    <ItemMedia variant="icon" className={shared.muted}>{resource.icon}</ItemMedia>
    <ItemContent className={styles.creationContent}>
      <ItemTitle className={styles.cardTitle}>{i18n.text(resource.label)}</ItemTitle>
      <p className={cn("type-caption", styles.cardDescription)}>{entry.description}</p>
      {entry.notice && <TooltipHint content={entry.notice}><div className={styles.notice}>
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
  return <div className={styles.creationsContainer}>
    <ToolScrollArea className={shared.toolScrollTall}><ItemGroup className={styles.creationsGrid}>
      {entries.slice(0, TOOL_BODY_LINE_LIMIT).map(entry => <CreationCard key={entry.id} entry={entry} />)}
    </ItemGroup></ToolScrollArea>
    {entries.length > TOOL_BODY_LINE_LIMIT && <p className="type-caption">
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
  return <ToolScrollArea contentClassName={shared.toolStackSpacious}>
    <p className={cn("type-caption", shared.preWrap)}>{entry.description}</p>
    {!!entry.guidelines.length && <section className={shared.toolStack}>
      <p className="type-label">{i18n.text(messages.guidelines)}</p>
      <ul className={cn("type-caption", styles.guidelinesList)}>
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
  return <dl className={shared.toolStack}>
    {"resource_id" in resource && <Field label={i18n.text(messages.resourceId)}>{resource.resource_id}</Field>}
    <Field label={i18n.text(messages.kind)} monospace={false}><ResourceType kind={resource.type} /></Field>
  </dl>;
}

type RemoveProps = ToolRenderProps<z.infer<typeof ResourceRemoveResult.schema>>;
function RemoveHeader({ args, result }: RemoveProps) {
  const i18n = useI18n();
  const id = result?.data?.resource_id ?? inputText(args, "resource_id");
  return <ToolHeader label={i18n.text(messages.remove)}
    subject={id && <TooltipHint content={id}><span className={shared.mono}>{id}</span></TooltipHint>} />;
}
function RemoveBody({ result }: RemoveProps) {
  const i18n = useI18n();
  const resource = result?.data;
  if (!resource) return null;
  return <div className={shared.toolStackSpacious}>
    {result.kind === "succeeded" && <p className="type-caption">{i18n.text(messages.removed)}</p>}
    <dl><Field label={i18n.text(messages.resourceId)}>{resource.resource_id}</Field></dl>
  </div>;
}

function RenameHeader({ args, result }: ToolRenderProps<z.infer<typeof ResourceRenameResult.schema>>) {
  const id = result?.data?.resource_id ?? inputText(args, "resource_id");
  return <ToolHeader label={useI18n().text(messages.rename)}
    subject={id && <TooltipHint content={id}><span className={shared.mono}>{id}</span></TooltipHint>}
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
    subject={subjectText && <TooltipHint content={subjectText}><span className={shared.mono}>{subjectText}</span></TooltipHint>} />;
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
      label: messages.agents, icon: <Users size={14} />,
      input: { headerRenderer: AgentListHeader }, execution: agentListView, result: agentListView,
    }),
    toolRenderer(CreationListResult, {
      label: messages.list, icon: <ListPlus size={14} />,
      input: { headerRenderer: ListHeader }, execution: listView, result: listView,
    }),
    toolRenderer(CreationInspectResult, {
      label: messages.inspect, icon: <ScanSearch size={14} />,
      input: { headerRenderer: InspectHeader }, execution: inspectView, result: inspectView,
    }),
    toolRenderer(ResourceCreateResult, {
      label: messages.create, icon: <CirclePlus size={14} />,
      input: { headerRenderer: CreateHeader }, execution: createView, result: createView,
    }),
    toolRenderer(ResourceRemoveResult, {
      label: messages.remove, icon: <CircleMinus size={14} />,
      input: { headerRenderer: RemoveHeader }, execution: removeView, result: removeView,
    }),
    toolRenderer(ResourceRenameResult, {
      label: messages.rename, icon: <PenLine size={14} />,
      input: renameView, execution: renameView, result: renameView,
    }),
    toolRenderer(ResourceLinkResult, {
      label: messages.link, icon: <Link size={14} />,
      input: linkView, execution: linkView, result: linkView,
    }),
  ],
} satisfies RendererModule;
