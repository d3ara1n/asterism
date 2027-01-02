import { useId, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import {
  commonMessages, Button, Dialog, DialogContent, FormDialog, DialogHeader, DialogTitle, Field, FieldGroup, FieldLabel,
  IconButton, Input, ItemGroup, PopoverDescription, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatefulButton, StatefulIconButton, Textarea, cn,
} from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { ConfirmButton } from "../shared/confirm-button";
import shared from "../shared/shared.module.css";
import { boardStatuses, buildTaskMap, type BoardGroup, type BoardStatus, type BoardTask, type BoardRecipient } from "./model";
import { ActorSelect, BoardError, DependencyPicker, statusLabels, useBoardMutation, valueToActorSelector } from "./ui";
import styles from "./board.module.css";

export function NewTaskDialog({
  groups,
  tasks,
  recipients,
  defaultGroupId,
  defaultStatus = "todo",
  onClose,
}: {
  groups: readonly BoardGroup[];
  tasks: readonly BoardTask[];
  recipients: readonly BoardRecipient[];
  defaultGroupId?: string | null;
  defaultStatus?: BoardStatus;
  onClose(): void;
}) {
  const i18n = useI18n();
  const id = useId();
  const [title, setTitle] = useState("");
  const [groupId, setGroupId] = useState<string>(defaultGroupId ?? "__none__");
  const [status, setStatus] = useState<BoardStatus>(defaultStatus);
  const [owner, setOwner] = useState("__none__");
  const [reviewer, setReviewer] = useState("__none__");
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [acceptance, setAcceptance] = useState("");
  const { run, error } = useBoardMutation(useRendererResource().invoke);

  const taskMap = buildTaskMap(tasks);
  const toggleDep = (taskId: string) => {
    setBlockedBy(current => current.includes(taskId) ? current.filter(item => item !== taskId) : [...current, taskId]);
  };

  const valid = title.trim().length > 0;
  const submit = () => run({
    action: "create_task",
    title: title.trim(),
    groupId: groupId === "__none__" ? null : groupId,
    status,
    owner: valueToActorSelector(owner),
    reviewer: valueToActorSelector(reviewer),
    blockedBy,
    description,
    acceptance: acceptance.trim() || null,
  });
  return <FormDialog size="form" title={messages.newTask} action={commonMessages.create}
    disabled={!valid} error={error} onClose={onClose} onSubmit={submit}>
    {pending => <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`${id}-title`}>{i18n.text(messages.title)}</FieldLabel>
        <Input id={`${id}-title`} autoFocus required maxLength={160} disabled={pending} value={title}
          onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))} />
      </Field>

      <Field>
        <FieldLabel htmlFor={`${id}-desc`}>{i18n.text(messages.fieldDescription)}</FieldLabel>
        <Textarea id={`${id}-desc`} rows={4} className={styles.fixedTextarea} disabled={pending} value={description}
          placeholder={i18n.text(messages.descriptionPlaceholder)}
          onChange={event => setDescription(event.target.value)} />
      </Field>

      <Field>
        <FieldLabel htmlFor={`${id}-acc`}>{i18n.text(messages.fieldAcceptance)}</FieldLabel>
        <Textarea id={`${id}-acc`} rows={2} className={styles.fixedTextarea} disabled={pending} value={acceptance}
          placeholder={i18n.text(messages.acceptancePlaceholder)}
          onChange={event => setAcceptance(event.target.value)} />
      </Field>

      <div className={styles.metaGrid}>
        <Field>
          <FieldLabel htmlFor={`${id}-owner`}>{i18n.text(messages.fieldOwner)}</FieldLabel>
          <ActorSelect id={`${id}-owner`} size="default" value={owner} recipients={recipients} emptyLabel={messages.unassigned} disabled={pending} onChange={setOwner} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-reviewer`}>{i18n.text(messages.fieldReviewer)}</FieldLabel>
          <ActorSelect id={`${id}-reviewer`} size="default" value={reviewer} recipients={recipients} emptyLabel={messages.none} disabled={pending} onChange={setReviewer} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-group`}>{i18n.text(messages.fieldGroup)}</FieldLabel>
          <Select value={groupId} onValueChange={setGroupId} disabled={pending}>
            <SelectTrigger id={`${id}-group`} className={styles.selectTrigger}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{i18n.text(messages.ungrouped)}</SelectItem>
              {groups.map(group => (
                <SelectItem key={group.id} value={group.id}>{group.id} · {group.title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-status`}>{i18n.text(messages.fieldStatus)}</FieldLabel>
          <Select value={status} onValueChange={value => setStatus(value as BoardStatus)} disabled={pending}>
            <SelectTrigger id={`${id}-status`} className={styles.selectTrigger}><SelectValue /></SelectTrigger>
            <SelectContent>
              {boardStatuses.map(item => (
                <SelectItem key={item} value={item}>{i18n.text(statusLabels[item])}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      {tasks.length > 0 && (
        <Field>
          <FieldLabel htmlFor={`${id}-deps`}>{i18n.text(messages.fieldBlockedBy)}</FieldLabel>
          <div className={styles.dependencyList}>
            {blockedBy.map(taskId => {
              const title = taskMap.get(taskId)?.title;
              return <Button key={taskId} type="button" size="xs" variant="secondary" className={styles.dependencyTag}
                aria-label={i18n.formatMessage(messages.removeDependency, { task: title ? `${taskId} · ${title}` : taskId })}
                disabled={pending} onClick={() => toggleDep(taskId)}>
                <span className={styles.itemCode}>{taskId}</span>
                <span className={shared.truncate}>{title}</span>
                <X className={cn(shared.iconSm, shared.muted, shared.shrink)} aria-hidden />
              </Button>;
            })}
            <DependencyPicker tasks={tasks} selected={blockedBy} disabled={pending} onToggle={toggleDep}>
              <Button id={`${id}-deps`} type="button" variant="ghost" size="sm" className={shared.muted}>
                <Plus />{i18n.text(messages.addDependency)}
              </Button>
            </DependencyPicker>
          </div>
        </Field>
      )}
    </FieldGroup>}
  </FormDialog>;
}

function GroupRow({ group, tasks, editing, pending, onEdit, onCancelEdit, onSave, onDelete }: {
  group: BoardGroup;
  tasks: readonly BoardTask[];
  editing: boolean;
  pending: boolean;
  onEdit(): void;
  onCancelEdit(): void;
  onSave(title: string, description: string): Promise<boolean>;
  onDelete(): Promise<boolean>;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState(group.title);
  const [description, setDescription] = useState(group.description ?? "");
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return <form className={styles.groupRow} onSubmit={event => { event.preventDefault(); if (title.trim()) void onSave(title, description); }}>
      <div className={styles.groupEditFields}>
        <Input maxLength={160} value={title} autoFocus disabled={pending} aria-label={i18n.text(messages.groupTitle)}
          onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))} />
        <Input value={description} placeholder={i18n.text(messages.groupDescription)} disabled={pending} aria-label={i18n.text(messages.groupDescription)}
          onChange={event => setDescription(event.target.value)} />
      </div>
      <div className={styles.groupActions}>
        <StatefulIconButton type="submit" label={i18n.text(messages.save)} busy={pending} disabled={!title.trim()}><Check /></StatefulIconButton>
        <IconButton type="button" label={i18n.text(commonMessages.cancel)} disabled={pending} onClick={onCancelEdit}><X /></IconButton>
      </div>
    </form>;
  }

  const total = tasks.filter(task => task.status !== "cancelled").length;
  const done = tasks.filter(task => task.status === "done").length;
  return <div className={styles.groupRow}>
    <div className={shared.grow}>
      <div className={shared.rowSm}>
        <span className={styles.itemCode}>{group.id}</span>
        <span className={styles.groupTitle}>{group.title}</span>
      </div>
      {group.description && <p className={cn("type-caption", styles.groupDescription)}>{group.description}</p>}
    </div>
    <div className={cn("type-caption", styles.groupProgress, total > 0 && done === total && shared.success)}>
      {total > 0 ? i18n.formatMessage(messages.doneRatio, { done, total })
        : i18n.formatMessage(messages.taskCount, { count: tasks.length })}
      {total > 0 && <div className={styles.pipelineTrack} aria-hidden>
        <div className={cn(styles.pipelineSegment, styles.pipelineDone)} style={{ width: `${done / total * 100}%` }} />
      </div>}
    </div>
    <div className={cn(styles.groupActions, !confirming && styles.revealActions)}>
      <IconButton label={i18n.text(messages.editField)} disabled={pending} onClick={onEdit}><Pencil /></IconButton>
      <ConfirmButton label={i18n.text(messages.deleteGroup)} icon={<Trash2 />} open={confirming} disabled={pending}
        onOpenChange={open => { if (open || !pending) setConfirming(open); }}>
        <PopoverDescription>{i18n.formatMessage(messages.deleteGroupConfirm, { count: tasks.length })}</PopoverDescription>
        <div className={shared.confirmActions}>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>{i18n.text(commonMessages.cancel)}</Button>
          <StatefulButton size="sm" variant="destructive" busy={pending} onClick={async () => {
            if (await onDelete()) setConfirming(false);
          }}>{i18n.text(messages.deleteGroup)}</StatefulButton>
        </div>
      </ConfirmButton>
    </div>
  </div>;
}

export function GroupsDialog({
  groups,
  tasks,
  onClose,
}: {
  groups: readonly BoardGroup[];
  tasks: readonly BoardTask[];
  onClose(): void;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const showCreate = creating || groups.length === 0;
  const [editingId, setEditingId] = useState<string | null>(null);
  const { run, pending, error } = useBoardMutation(useRendererResource().invoke);

  const closeCreate = () => {
    setTitle("");
    setDescription("");
    setCreating(false);
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || pending) return;
    const ok = await run({
      action: "upsert_group",
      title: title.trim(),
      description: description.trim() || null,
    });
    if (ok) closeCreate();
  };

  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent size="form" showCloseButton={!pending} aria-describedby={undefined}
      onEscapeKeyDown={event => {
        if (pending) return;
        if (editingId !== null) {
          event.preventDefault();
          setEditingId(null);
        } else if (creating && groups.length) {
          event.preventDefault();
          closeCreate();
        }
      }}>
      <DialogHeader>
        <div className={styles.groupHeader}>
          <DialogTitle>{i18n.text(messages.manageGroups)}</DialogTitle>
          <span className={cn("type-caption", styles.count)}>{groups.length}</span>
          {!showCreate && (
            <Button className={shared.pushEnd} variant="outline" size="sm" disabled={pending || editingId !== null}
              onClick={() => setCreating(true)}>
              <Plus />{i18n.text(messages.newGroup)}
            </Button>
          )}
        </div>
      </DialogHeader>

      <div className={styles.groupsBody}>
        {showCreate && (
          <form className={styles.groupCreateForm} onSubmit={event => { void create(event); }}>
            <Input maxLength={160} autoFocus value={title} onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
              aria-label={i18n.text(messages.groupTitle)} placeholder={i18n.text(messages.groupTitle)} disabled={pending} />
            <Input value={description} onChange={event => setDescription(event.target.value)}
              aria-label={i18n.text(messages.groupDescription)} placeholder={i18n.text(messages.groupDescription)} disabled={pending} />
            <div className={shared.confirmActions}>
              {groups.length > 0 && (
                <Button type="button" variant="outline" disabled={pending} onClick={closeCreate}>{i18n.text(commonMessages.cancel)}</Button>
              )}
              <StatefulButton type="submit" busy={pending} disabled={!title.trim()}>
                {i18n.text(commonMessages.create)}
              </StatefulButton>
            </div>
          </form>
        )}

        <BoardError error={error} />

        {groups.length > 0 && (
          <ScrollArea className={cn("surface-group", styles.groupsScroll)}>
            <ItemGroup className={styles.groupList}>
              {groups.map(group => (
                <GroupRow key={`${group.id}:${editingId === group.id}`} group={group}
                  tasks={tasks.filter(task => task.groupId === group.id)}
                  editing={editingId === group.id} pending={pending || showCreate || (editingId !== null && editingId !== group.id)}
                  onEdit={() => setEditingId(group.id)}
                  onCancelEdit={() => setEditingId(null)}
                  onSave={async (nextTitle, nextDescription) => {
                    const ok = await run({ action: "upsert_group", id: group.id, title: nextTitle.trim(), description: nextDescription.trim() || null });
                    if (ok) setEditingId(null);
                    return ok;
                  }}
                  onDelete={() => run({ action: "delete_group", id: group.id, moveTasksTo: null })} />
              ))}
            </ItemGroup>
          </ScrollArea>
        )}
      </div>
    </DialogContent>
  </Dialog>;
}
