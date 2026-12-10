import type { z } from "zod";
import { AtSign, FileText, FolderKanban, ListChecks, Pencil, Trash2, UserRoundCheck } from "lucide-react";
import { agentUrl } from "@asterism-app/sdk/contracts";
import { toolRenderer, useI18n, useRendererObject, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { Markdown, ReferenceChip, ToolHeader, ToolScrollArea, useToolResourceSubject, Badge, cn } from "@asterism-app/sdk/ui";
import { SkillReferences } from "../skills/references";
import { boardMessages as messages } from "../messages/board";
import { BoardClaim, BoardDelete, BoardList, BoardPlan, BoardRead, BoardUpdate } from "./contract";
import { BoardStatusIcon, statusLabels } from "./ui";
import styles from "./board.module.css";

import shared from "../shared/shared.module.css";
function NotifiedChips({ notified }: { notified: readonly { title: string; events: readonly string[] }[] }) {
  const i18n = useI18n();
  const object = useRendererObject();
  if (!notified.length) return null;
  return <div className={styles.notifiedRow}>
    <Badge variant="outline" className={styles.notifiedBadge}>
      <AtSign size={12} aria-hidden />{i18n.text(messages.notifiedLabel)}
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
  if (!data.tasks.length) return <p className={cn("type-caption", shared.muted)}>{i18n.text(messages.emptyColumn)}</p>;
  return <ToolScrollArea className={styles.toolScrollList}>
    <ul className={styles.toolTaskList}>
      {data.tasks.map(task => (
        <li key={task.id} className={styles.toolTaskRow}>
          <BoardStatusIcon status={task.status} blocked={task.isBlocked} size={12} />
          <span className={styles.itemCode}>{task.id}</span>
          <span className={shared.truncateGrow}>{task.title}</span>
          <span className={cn("type-caption", shared.muted)}>{i18n.text(statusLabels[task.status])}</span>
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
  return <SkillReferences><ToolScrollArea className={styles.toolScrollList}>
    <div className={styles.toolReadStack}>
      {data.tasks.map(task => (
        <div key={task.id} className={styles.toolReadCard}>
          <div className={styles.toolReadHeader}>
            <BoardStatusIcon status={task.status} blocked={task.isBlocked} size={12} />
            <span className={styles.itemCode}>{task.id}</span>
            <span>{task.title}</span>
          </div>
          {task.description && <Markdown>{task.description}</Markdown>}
          {task.outcome && <div className={styles.toolReadDivider}><Markdown>{task.outcome}</Markdown></div>}
          {task.reviewNote && <div className={cn(styles.toolReadDivider, shared.warning)}><Markdown>{task.reviewNote}</Markdown></div>}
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
  return <SkillReferences><div className={styles.toolPlanStack}>
    {data.createdTasks.length > 0 && (
      <ToolScrollArea className={styles.toolScrollCompact}>
        <ul className={styles.toolTaskList}>
          {data.createdTasks.map(task => (
            <li key={task.id} className={styles.toolTaskRow}>
              <span className={styles.itemCode}>{task.id}</span>
              <span className={shared.truncateGrow}>{task.title}</span>
              {task.isReady && <Badge variant="secondary" className={styles.toolReadyBadge}>{i18n.text(messages.readySection)}</Badge>}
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
  return <SkillReferences><div className={styles.toolUpdateStack}>
    {data.task.blocker && <div className={styles.toolUpdateBlocker}>{data.task.blocker}</div>}
    {data.task.reviewNote && <div className={styles.toolUpdateReview}><Markdown>{data.task.reviewNote}</Markdown></div>}
    {data.task.outcome && <div className={styles.toolUpdateOutcome}><Markdown>{data.task.outcome}</Markdown></div>}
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
    label: messages.listTool, icon: <ListChecks size={14} />,
    input: { headerRenderer: ListHeader }, execution: listView, result: listView,
  }),
  toolRenderer(BoardRead, {
    label: messages.readTool, icon: <FileText size={14} />,
    input: { headerRenderer: ReadHeader }, execution: readView, result: readView,
  }),
  toolRenderer(BoardPlan, {
    label: messages.planTool, icon: <FolderKanban size={14} />,
    input: { headerRenderer: PlanHeader }, execution: planView, result: planView,
  }),
  toolRenderer(BoardUpdate, {
    label: messages.updateTool, icon: <Pencil size={14} />,
    input: { headerRenderer: UpdateHeader }, execution: updateView, result: updateView,
  }),
  toolRenderer(BoardClaim, {
    label: messages.claimTool, icon: <UserRoundCheck size={14} />,
    input: claimView, execution: claimView, result: claimView,
  }),
  toolRenderer(BoardDelete, {
    label: messages.deleteTool, icon: <Trash2 size={14} />,
    input: deleteView, execution: deleteView, result: deleteView,
  }),
];
