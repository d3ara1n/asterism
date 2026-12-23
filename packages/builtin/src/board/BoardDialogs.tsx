import { useId, useState } from "react";
import { Check, ChevronDown, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import {
  commonMessages, Button, Dialog, DialogContent, EmptyState, FormDialog, DialogHeader, DialogTitle, Field, FieldGroup, FieldLabel,
  IconButton, Input, ItemGroup, PopoverDescription, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatefulButton, StatefulIconButton, Textarea, cn,
} from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { ConfirmButton } from "../shared/confirm-button";
import shared from "../shared/shared.module.css";
import { boardStatuses, type BoardGroup, type BoardStatus, type BoardTask, type BoardViewAgent } from "./model";
import { ActorSelect, BoardError, DependencyPicker, statusLabels, useBoardMutation, valueToActorSelector } from "./ui";
import styles from "./board.module.css";

export function NewTaskDialog({
  groups,
  tasks,
  agents,
  defaultGroupId,
  defaultStatus = "todo",
  onClose,
}: {
  groups: readonly BoardGroup[];
  tasks: readonly BoardTask[];
  agents: readonly BoardViewAgent[];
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
  const { run, error } = useBoardMutation();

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

      <div className={styles.metaGrid}>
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
          <FieldLabel htmlFor={`${id}-owner`}>{i18n.text(messages.fieldOwner)}</FieldLabel>
          <ActorSelect id={`${id}-owner`} size="default" value={owner} agents={agents} emptyLabel={messages.unassigned} disabled={pending} onChange={setOwner} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-reviewer`}>{i18n.text(messages.fieldReviewer)}</FieldLabel>
          <ActorSelect id={`${id}-reviewer`} size="default" value={reviewer} agents={agents} emptyLabel={messages.none} disabled={pending} onChange={setReviewer} />
        </Field>
      </div>

      {tasks.length > 0 && (
        <Field>
          <FieldLabel htmlFor={`${id}-deps`}>{i18n.text(messages.fieldBlockedBy)}</FieldLabel>
          <DependencyPicker tasks={tasks} selected={blockedBy} disabled={pending} onToggle={toggleDep}>
            <Button id={`${id}-deps`} type="button" variant="outline" className={styles.pickerTrigger}>
              <span className={cn(styles.pickerTriggerLabel, !blockedBy.length && shared.muted)}>
                {blockedBy.length ? blockedBy.join(", ") : i18n.text(messages.none)}
              </span>
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DependencyPicker>
        </Field>
      )}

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
    </FieldGroup>}
  </FormDialog>;
}

function GroupRow({ group, taskCount, editing, pending, onEdit, onCancelEdit, onSave, onDelete }: {
  group: BoardGroup;
  taskCount: number;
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
          onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); onCancelEdit(); } }} />
        <Input value={description} placeholder={i18n.text(messages.groupDescription)} disabled={pending} aria-label={i18n.text(messages.groupDescription)}
          onChange={event => setDescription(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); onCancelEdit(); } }} />
      </div>
      <div className={styles.groupActions}>
        <StatefulIconButton type="submit" label={i18n.text(messages.save)} busy={pending} disabled={!title.trim()}><Check /></StatefulIconButton>
        <IconButton type="button" label={i18n.text(commonMessages.cancel)} disabled={pending} onClick={onCancelEdit}><X /></IconButton>
      </div>
    </form>;
  }

  return <div className={styles.groupRow}>
    <div className={shared.grow}>
      <div className={shared.rowSm}>
        <span className={styles.itemCode}>{group.id}</span>
        <span className={styles.groupTitle}>{group.title}</span>
        <span className={cn("type-caption", styles.count)}>{i18n.formatMessage(messages.taskCount, { count: taskCount })}</span>
      </div>
      {group.description && <p className={cn("type-caption", styles.groupDescription)}>{group.description}</p>}
    </div>
    <div className={styles.groupActions}>
      <IconButton label={i18n.text(messages.editField)} disabled={pending} onClick={onEdit}><Pencil /></IconButton>
      <ConfirmButton label={i18n.text(messages.deleteGroup)} icon={<Trash2 />} open={confirming}
        onOpenChange={open => { if (open || !pending) setConfirming(open); }}>
        <PopoverDescription>{i18n.formatMessage(messages.deleteGroupConfirm, { count: taskCount })}</PopoverDescription>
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const { run, pending, error } = useBoardMutation();

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || pending) return;
    const ok = await run({
      action: "upsert_group",
      title: title.trim(),
      description: description.trim() || null,
    });
    if (ok) {
      setTitle("");
      setDescription("");
    }
  };

  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent size="form" showCloseButton={!pending} aria-describedby={undefined}>
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.manageGroups)}</DialogTitle>
      </DialogHeader>

      <div className={styles.groupsBody}>
        <form className={styles.groupCreateForm} onSubmit={event => { void create(event); }}>
          <div className={shared.row}>
            <Input maxLength={160} value={title} onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
              aria-label={i18n.text(messages.groupTitle)} placeholder={i18n.text(messages.groupTitle)} disabled={pending} />
            <StatefulButton type="submit" variant="outline" busy={pending && editingId === null} disabled={!title.trim() || pending}>
              <Plus />{i18n.text(messages.newGroup)}
            </StatefulButton>
          </div>
          <Input value={description} onChange={event => setDescription(event.target.value)}
            aria-label={i18n.text(messages.groupDescription)} placeholder={i18n.text(messages.groupDescription)} disabled={pending} />
        </form>

        <BoardError error={error} />

        {groups.length === 0 ? (
          <EmptyState className={cn("surface-group", styles.emptyGroups)} icon={<Layers />} label={i18n.text(messages.noGroups)} />
        ) : (
          <ScrollArea className={cn("surface-group", styles.groupsScroll)}>
            <ItemGroup className={styles.groupList}>
              {groups.map(group => (
                <GroupRow key={group.id} group={group}
                  taskCount={tasks.filter(task => task.groupId === group.id).length}
                  editing={editingId === group.id} pending={pending}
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
