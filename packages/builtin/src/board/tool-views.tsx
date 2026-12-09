import type { z } from "zod";
import { AtSign, FileText, FolderKanban, ListChecks, Pencil, Trash2, UserRoundCheck } from "lucide-react";
import { agentUrl } from "@asterism-app/sdk/contracts";
import { toolRenderer, useI18n, useRendererObject, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { Markdown } from "@asterism-app/ui/markdown";
import { ReferenceChip } from "@asterism-app/ui/reference-chip";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ToolScrollArea, useToolResourceSubject } from "@asterism-app/ui/tool-content";
import { Badge } from "@asterism-app/ui/ui/badge";
import { SkillReferences } from "../skills/references";
import { boardMessages as messages } from "../messages/board";
import { BoardClaim, BoardDelete, BoardList, BoardPlan, BoardRead, BoardUpdate } from "./contract";
import { BoardStatusIcon, statusLabels } from "./ui";

function NotifiedChips({ notified }: { notified: readonly { title: string; events: readonly string[] }[] }) {
  const i18n = useI18n();
  const object = useRendererObject();
  if (!notified.length) return null;
  return <div className="flex flex-wrap items-center gap-1.5">
    <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
      <AtSign className="size-3" aria-hidden />{i18n.text(messages.notifiedLabel)}
    </Badge>
    {notified.map((entry, index) => (
      <ReferenceChip key={`${entry.title}:${index}`} href={agentUrl(entry.title)} sessionId={object.ref.sessionId} openable>
        {entry.title}
      </ReferenceChip>
    ))}
  </div>;
}

type ListProps = ToolRenderProps<z.infer<typeof BoardList.schema>>;
function ListHeader({ invocation, result }: ListProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader
    label={i18n.text(messages.listTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data?.goal ?? undefined}
    meta={data && i18n.formatMessage(messages.taskCount, { count: data.tasks.length })}
  />;
}
function ListBody({ result }: ListProps) {
  const i18n = useI18n();
  const data = result?.data;
  if (!data) return null;
  if (!data.tasks.length) return <p className="type-caption text-muted-foreground">{i18n.text(messages.emptyColumn)}</p>;
  return <ToolScrollArea className="max-h-72">
    <ul className="space-y-1 select-text">
      {data.tasks.map(task => (
        <li key={task.id} className="flex items-center gap-2 rounded-md bg-card px-2 py-1 text-xs">
          <BoardStatusIcon status={task.status} blocked={task.isBlocked} className="size-3" />
          <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
          <span className="min-w-0 flex-1 truncate">{task.title}</span>
          <span className="type-caption text-muted-foreground">{i18n.text(statusLabels[task.status])}</span>
        </li>
      ))}
    </ul>
  </ToolScrollArea>;
}

type ReadProps = ToolRenderProps<z.infer<typeof BoardRead.schema>>;
function ReadHeader({ invocation, result }: ReadProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader
    label={i18n.text(messages.readTool)}
    subject={useToolResourceSubject(invocation.resource)}
    meta={data && i18n.formatMessage(messages.taskCount, { count: data.tasks.length })}
  />;
}
function ReadBody({ result }: ReadProps) {
  const data = result?.data;
  if (!data || !data.tasks.length) return null;
  return <SkillReferences><ToolScrollArea className="max-h-72">
    <div className="space-y-2.5 select-text">
      {data.tasks.map(task => (
        <div key={task.id} className="space-y-1 rounded-md bg-card p-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-medium">
            <BoardStatusIcon status={task.status} blocked={task.isBlocked} className="size-3" />
            <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
            <span>{task.title}</span>
          </div>
          {task.description && <div className="prose-sm"><Markdown>{task.description}</Markdown></div>}
          {task.outcome && <div className="prose-sm border-t pt-1.5"><Markdown>{task.outcome}</Markdown></div>}
          {task.reviewNote && <div className="prose-sm border-t pt-1.5 text-warning"><Markdown>{task.reviewNote}</Markdown></div>}
        </div>
      ))}
    </div>
  </ToolScrollArea></SkillReferences>;
}

type PlanProps = ToolRenderProps<z.infer<typeof BoardPlan.schema>>;
function PlanHeader({ invocation, result }: PlanProps) {
  const i18n = useI18n();
  const data = result?.data;
  const meta = data
    ? [
        data.createdTasks.length ? i18n.formatMessage(messages.plannedCount, { count: data.createdTasks.length }) : null,
        data.notified.length ? i18n.formatMessage(messages.notifiedCount, { count: data.notified.length }) : null,
      ].filter(Boolean).join(" · ") || undefined
    : undefined;
  return <ToolHeader
    label={i18n.text(messages.planTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data?.goal ?? undefined}
    meta={meta}
  />;
}
function PlanBody({ result }: PlanProps) {
  const i18n = useI18n();
  const data = result?.data;
  if (!data) return null;
  if (!data.createdTasks.length && !data.notified.length) return null;
  return <SkillReferences><div className="space-y-2 select-text">
    {data.createdTasks.length > 0 && (
      <ToolScrollArea className="max-h-60">
        <ul className="space-y-1">
          {data.createdTasks.map(task => (
            <li key={task.id} className="flex items-center gap-2 rounded-md bg-card px-2 py-1 text-xs">
              <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
              {task.isReady && <Badge variant="secondary" className="h-4 px-1 text-[10px]">{i18n.text(messages.readySection)}</Badge>}
            </li>
          ))}
        </ul>
      </ToolScrollArea>
    )}
    <NotifiedChips notified={data.notified} />
  </div></SkillReferences>;
}

type UpdateProps = ToolRenderProps<z.infer<typeof BoardUpdate.schema>>;
function UpdateHeader({ invocation, result }: UpdateProps) {
  const i18n = useI18n();
  const data = result?.data;
  const meta = data
    ? [
        i18n.text(statusLabels[data.task.status]),
        data.unblockedTaskIds.length ? i18n.formatMessage(messages.unblockedSummary, { ids: data.unblockedTaskIds.join(", ") }) : null,
        data.notified.length ? i18n.formatMessage(messages.notifiedCount, { count: data.notified.length }) : null,
      ].filter(Boolean).join(" · ")
    : undefined;
  return <ToolHeader
    label={i18n.text(messages.updateTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data ? `${data.task.id} · ${data.task.title}` : undefined}
    meta={meta}
  />;
}
function UpdateBody({ result }: UpdateProps) {
  const data = result?.data;
  if (!data) return null;
  const hasContent = Boolean(data.task.reviewNote || data.task.outcome || data.task.blocker || data.notified.length);
  if (!hasContent) return null;
  return <SkillReferences><div className="space-y-2 select-text text-xs">
    {data.task.blocker && <div className="rounded bg-destructive/10 px-2 py-1 text-destructive">{data.task.blocker}</div>}
    {data.task.reviewNote && <div className="prose-sm rounded bg-warning/10 px-2 py-1"><Markdown>{data.task.reviewNote}</Markdown></div>}
    {data.task.outcome && <div className="prose-sm rounded bg-card px-2 py-1"><Markdown>{data.task.outcome}</Markdown></div>}
    <NotifiedChips notified={data.notified} />
  </div></SkillReferences>;
}

type ClaimProps = ToolRenderProps<z.infer<typeof BoardClaim.schema>>;
function ClaimHeader({ invocation, result }: ClaimProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader
    label={i18n.text(messages.claimTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data ? `${data.task.id} · ${data.task.title}` : undefined}
  />;
}

type DeleteProps = ToolRenderProps<z.infer<typeof BoardDelete.schema>>;
function DeleteHeader({ invocation, result }: DeleteProps) {
  const i18n = useI18n();
  const data = result?.data;
  return <ToolHeader
    label={i18n.text(messages.deleteTool)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={data ? `${i18n.text(data.kind === "task" ? messages.entityTask : messages.entityGroup)} ${data.deletedId}` : undefined}
  />;
}

const listView = { headerRenderer: ListHeader, bodyRenderer: ListBody };
const readView = { headerRenderer: ReadHeader, bodyRenderer: ReadBody };
const planView = { headerRenderer: PlanHeader, bodyRenderer: PlanBody };
const updateView = { headerRenderer: UpdateHeader, bodyRenderer: UpdateBody };
const claimView = { headerRenderer: ClaimHeader };
const deleteView = { headerRenderer: DeleteHeader };

export const boardToolRenderers = [
  toolRenderer(BoardList, {
    label: messages.listTool, icon: <ListChecks className="size-3.5" />,
    input: { headerRenderer: ListHeader }, execution: listView, result: listView,
  }),
  toolRenderer(BoardRead, {
    label: messages.readTool, icon: <FileText className="size-3.5" />,
    input: { headerRenderer: ReadHeader }, execution: readView, result: readView,
  }),
  toolRenderer(BoardPlan, {
    label: messages.planTool, icon: <FolderKanban className="size-3.5" />,
    input: { headerRenderer: PlanHeader }, execution: planView, result: planView,
  }),
  toolRenderer(BoardUpdate, {
    label: messages.updateTool, icon: <Pencil className="size-3.5" />,
    input: { headerRenderer: UpdateHeader }, execution: updateView, result: updateView,
  }),
  toolRenderer(BoardClaim, {
    label: messages.claimTool, icon: <UserRoundCheck className="size-3.5" />,
    input: claimView, execution: claimView, result: claimView,
  }),
  toolRenderer(BoardDelete, {
    label: messages.deleteTool, icon: <Trash2 className="size-3.5" />,
    input: deleteView, execution: deleteView, result: deleteView,
  }),
];
