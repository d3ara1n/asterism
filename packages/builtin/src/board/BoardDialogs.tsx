import { useId, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldGroup, FieldLabel, IconButton, Input, Popover, PopoverContent, PopoverDescription, PopoverTrigger, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatefulButton, Textarea, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import shared from "../shared/shared.module.css";
import { boardStatuses, type BoardGroup, type BoardStatus, type BoardTask, type BoardViewAgent } from "./model";
import { ActorSelect, statusLabels, useBoardMutation, valueToActorSelector } from "./ui";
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
  const { run, pending, error } = useBoardMutation();

  const toggleDep = (taskId: string) => {
    setBlockedBy(current => current.includes(taskId) ? current.filter(item => item !== taskId) : [...current, taskId]);
  };

  const valid = title.trim().length > 0;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || pending) return;
    const ok = await run({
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
    if (ok) onClose();
  };

  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent className={styles.newTaskDialog}>
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.newTask)}</DialogTitle>
        <DialogDescription className={shared.srOnly}>{i18n.text(messages.newTask)}</DialogDescription>
      </DialogHeader>
      <form className={styles.taskForm} onSubmit={event => { void submit(event); }}>
        <FieldGroup className={styles.taskFieldGroup}>
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>{i18n.text(messages.title)}</FieldLabel>
            <Input id={`${id}-title`} autoFocus required maxLength={160} disabled={pending} value={title}
              onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))} />
          </Field>

          <div className={styles.metaGrid}>
            <Field>
              <FieldLabel>{i18n.text(messages.fieldStatus)}</FieldLabel>
              <Select value={status} onValueChange={value => setStatus(value as BoardStatus)} disabled={pending}>
                <SelectTrigger size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {boardStatuses.map(item => (
                    <SelectItem key={item} value={item}>{i18n.text(statusLabels[item])}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>{i18n.text(messages.fieldGroup)}</FieldLabel>
              <Select value={groupId} onValueChange={setGroupId} disabled={pending}>
                <SelectTrigger size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{i18n.text(messages.ungrouped)}</SelectItem>
                  {groups.map(group => (
                    <SelectItem key={group.id} value={group.id}>{group.id} · {group.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>{i18n.text(messages.fieldOwner)}</FieldLabel>
              <ActorSelect value={owner} agents={agents} emptyLabel={messages.unassigned} disabled={pending} onChange={setOwner} />
            </Field>
            <Field>
              <FieldLabel>{i18n.text(messages.fieldReviewer)}</FieldLabel>
              <ActorSelect value={reviewer} agents={agents} emptyLabel={messages.none} disabled={pending} onChange={setReviewer} />
            </Field>
          </div>

          {tasks.length > 0 && (
            <Field>
              <FieldLabel>{i18n.text(messages.fieldBlockedBy)}</FieldLabel>
              <ScrollArea className={styles.depScrollArea}>
                <div className={shared.stackSm}>
                  {tasks.map(task => (
                    <label key={task.id} className={styles.depOption}>
                      <Checkbox checked={blockedBy.includes(task.id)} onCheckedChange={() => toggleDep(task.id)} disabled={pending} />
                      <span className={styles.itemCode}>{task.id}</span>
                      <span className={shared.truncateGrow}>{task.title}</span>
                    </label>
                  ))}
                </div>
              </ScrollArea>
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
        </FieldGroup>

        {error && <p className={cn("type-caption", shared.destructive)}>{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{i18n.text(commonMessages.cancel)}</Button>
          <StatefulButton type="submit" busy={pending} disabled={!valid}>
            {i18n.text(commonMessages.create)}
          </StatefulButton>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function GroupsDialog({
  groups,
  onClose,
}: {
  groups: readonly BoardGroup[];
  onClose(): void;
}) {
  const i18n = useI18n();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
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

  const saveEdit = async () => {
    if (!editingId || !editTitle.trim() || pending) return;
    const ok = await run({
      action: "upsert_group",
      id: editingId,
      title: editTitle.trim(),
      description: editDesc.trim() || null,
    });
    if (ok) setEditingId(null);
  };

  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.manageGroups)}</DialogTitle>
        <DialogDescription className={shared.srOnly}>{i18n.text(messages.manageGroups)}</DialogDescription>
      </DialogHeader>

      <div className={styles.groupsBody}>
        <form className={styles.groupCreateForm} onSubmit={event => { void create(event); }}>
          <div className={shared.row}>
            <Input maxLength={160} value={title} onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
              placeholder={i18n.text(messages.groupTitle)} disabled={pending} className={styles.groupInputInline} />
            <StatefulButton type="submit" size="sm" busy={pending} disabled={!title.trim()}>
              <Plus />{i18n.text(messages.newGroup)}
            </StatefulButton>
          </div>
          <Input value={description} onChange={event => setDescription(event.target.value)}
            placeholder={i18n.text(messages.groupDescription)} disabled={pending} className={styles.groupInput} />
        </form>

        {groups.length === 0 ? (
          <p className={cn("type-caption", styles.emptyColumnHint)}>{i18n.text(messages.noGroups)}</p>
        ) : (
          <ScrollArea className={styles.groupsScroll}>
            <ul className={styles.groupList}>
              {groups.map(group => (
                <li key={group.id} className={styles.groupRow}>
                  {editingId === group.id ? (
                    <div className={styles.groupEditFields}>
                      <Input maxLength={160} value={editTitle} onChange={event => setEditTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
                        autoFocus disabled={pending} className={styles.compactInput} />
                      <Input value={editDesc} onChange={event => setEditDesc(event.target.value)}
                        placeholder={i18n.text(messages.groupDescription)} disabled={pending} className={styles.compactInput} />
                    </div>
                  ) : (
                    <div className={shared.grow}>
                      <div className={shared.rowSm}>
                        <span className={styles.itemCode}>{group.id}</span>
                        <span className={styles.groupTitle}>{group.title}</span>
                      </div>
                      {group.description && <p className={cn("type-caption", styles.groupDescription)}>{group.description}</p>}
                    </div>
                  )}
                  <div className={styles.groupActions}>
                    {editingId === group.id ? (
                      <>
                        <IconButton size="icon-xs" label={i18n.text(messages.save)} disabled={pending || !editTitle.trim()} onClick={() => { void saveEdit(); }}>
                          <Check />
                        </IconButton>
                        <IconButton size="icon-xs" label={i18n.text(commonMessages.cancel)} disabled={pending} onClick={() => setEditingId(null)}>
                          <X />
                        </IconButton>
                      </>
                    ) : (
                      <>
                        <IconButton size="icon-xs" label={i18n.text(messages.editField)} disabled={pending}
                          onClick={() => { setEditingId(group.id); setEditTitle(group.title); setEditDesc(group.description ?? ""); }}>
                          <Pencil />
                        </IconButton>
                        <Popover>
                          <PopoverTrigger asChild>
                            <IconButton size="icon-xs" className={styles.deleteTrigger} label={i18n.text(messages.deleteGroup)} disabled={pending}>
                              <Trash2 />
                            </IconButton>
                          </PopoverTrigger>
                          <PopoverContent align="end" className={styles.deleteGroupPopover}>
                            <PopoverDescription className={styles.popoverDescription}>{i18n.text(messages.deleteGroupConfirm)}</PopoverDescription>
                            <div className={shared.dialogFooterEnd}>
                              <Button size="xs" variant="destructive" disabled={pending}
                                onClick={() => { void run({ action: "delete_group", id: group.id, moveTasksTo: null }); }}>
                                {i18n.text(messages.deleteGroup)}
                              </Button>
                            </div>
                          </PopoverContent>
                        </Popover>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </ScrollArea>
        )}

        {error && <p className={cn("type-caption", shared.destructive)}>{error}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
