import { useId, useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Button } from "@asterism-app/ui/ui/button";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@asterism-app/ui/ui/select";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { boardMessages as messages } from "../messages/board";
import { boardStatuses, type BoardGroup, type BoardStatus, type BoardTask, type BoardViewAgent } from "./model";
import { ActorSelect, statusLabels, useBoardMutation, valueToActorSelector } from "./ui";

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
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.newTask)}</DialogTitle>
        <DialogDescription className="sr-only">{i18n.text(messages.newTask)}</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-3.5" onSubmit={event => { void submit(event); }}>
        <FieldGroup className="gap-3">
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>{i18n.text(messages.title)}</FieldLabel>
            <Input id={`${id}-title`} autoFocus required maxLength={160} disabled={pending} value={title}
              onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))} />
          </Field>

          <div className="grid grid-cols-2 gap-2.5">
            <Field>
              <FieldLabel>{i18n.text(messages.fieldStatus)}</FieldLabel>
              <Select value={status} onValueChange={value => setStatus(value as BoardStatus)} disabled={pending}>
                <SelectTrigger size="sm" className="w-full text-xs"><SelectValue /></SelectTrigger>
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
                <SelectTrigger size="sm" className="w-full text-xs"><SelectValue /></SelectTrigger>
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
              <ScrollArea className="max-h-28 rounded-md border bg-muted/25 p-2">
                <div className="space-y-1.5">
                  {tasks.map(task => (
                    <label key={task.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox checked={blockedBy.includes(task.id)} onCheckedChange={() => toggleDep(task.id)} disabled={pending} />
                      <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
                      <span className="min-w-0 flex-1 truncate">{task.title}</span>
                    </label>
                  ))}
                </div>
              </ScrollArea>
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor={`${id}-desc`}>{i18n.text(messages.fieldDescription)}</FieldLabel>
            <Textarea id={`${id}-desc`} rows={4} className="field-sizing-fixed text-xs" disabled={pending} value={description}
              placeholder={i18n.text(messages.descriptionPlaceholder)}
              onChange={event => setDescription(event.target.value)} />
          </Field>

          <Field>
            <FieldLabel htmlFor={`${id}-acc`}>{i18n.text(messages.fieldAcceptance)}</FieldLabel>
            <Textarea id={`${id}-acc`} rows={2} className="field-sizing-fixed text-xs" disabled={pending} value={acceptance}
              placeholder={i18n.text(messages.acceptancePlaceholder)}
              onChange={event => setAcceptance(event.target.value)} />
          </Field>
        </FieldGroup>

        {error && <p className="type-caption text-destructive">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>{i18n.text(commonMessages.cancel)}</Button>
          <Button type="submit" disabled={pending || !valid} aria-busy={pending}>
            {pending && <Spinner />}{i18n.text(commonMessages.create)}
          </Button>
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
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{i18n.text(messages.manageGroups)}</DialogTitle>
        <DialogDescription className="sr-only">{i18n.text(messages.manageGroups)}</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <form className="flex flex-col gap-2 rounded-md border bg-muted/25 p-2.5" onSubmit={event => { void create(event); }}>
          <div className="flex items-center gap-2">
            <Input maxLength={160} value={title} onChange={event => setTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
              placeholder={i18n.text(messages.groupTitle)} disabled={pending} className="h-8 flex-1 text-xs" />
            <Button type="submit" size="sm" disabled={pending || !title.trim()}>
              {pending ? <Spinner /> : <Plus />}{i18n.text(messages.newGroup)}
            </Button>
          </div>
          <Input value={description} onChange={event => setDescription(event.target.value)}
            placeholder={i18n.text(messages.groupDescription)} disabled={pending} className="h-8 text-xs" />
        </form>

        {groups.length === 0 ? (
          <p className="type-caption py-4 text-center text-muted-foreground">{i18n.text(messages.noGroups)}</p>
        ) : (
          <ScrollArea className="max-h-60">
            <ul className="divide-y rounded-md border">
              {groups.map(group => (
                <li key={group.id} className="flex items-center gap-2 px-3 py-2">
                  {editingId === group.id ? (
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Input maxLength={160} value={editTitle} onChange={event => setEditTitle(event.target.value.replace(/[\r\n]+/gu, " "))}
                        autoFocus disabled={pending} className="h-7 text-xs" />
                      <Input value={editDesc} onChange={event => setEditDesc(event.target.value)}
                        placeholder={i18n.text(messages.groupDescription)} disabled={pending} className="h-7 text-xs" />
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] text-muted-foreground">{group.id}</span>
                        <span className="truncate text-xs font-medium">{group.title}</span>
                      </div>
                      {group.description && <p className="type-caption truncate text-muted-foreground">{group.description}</p>}
                    </div>
                  )}
                  <div className="flex shrink-0 items-center gap-1">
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
                            <IconButton size="icon-xs" className="text-destructive hover:text-destructive" label={i18n.text(messages.deleteGroup)} disabled={pending}>
                              <Trash2 />
                            </IconButton>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-60 space-y-2 p-3">
                            <PopoverDescription className="text-xs">{i18n.text(messages.deleteGroupConfirm)}</PopoverDescription>
                            <div className="flex justify-end">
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

        {error && <p className="type-caption text-destructive">{error}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
