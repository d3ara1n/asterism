import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowDownRight, ArrowUpLeft, Ban, Check, CheckCircle2, Eye, Pencil, Play,
  Plus, RotateCcw, Trash2, X,
} from "lucide-react";
import { agentUrl, referenceMarkdown, resourceUrl, type ResourceRef } from "@asterism-app/sdk/contracts";
import { CardHeader, IslandPanel, useI18n, useOptionalRendererObject, useRendererResourceNavigation, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { Markdown, ReferenceChip, ResourceSource, commonMessages, Badge, Button, Checkbox, EmptyState, IconButton, Input, Popover, PopoverContent, PopoverDescription, PopoverTrigger, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatefulButton, Textarea, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import shared from "../shared/shared.module.css";
import { SkillReferences } from "../skills/references";
import type { BoardUpdateArgs } from "./contract";
import {
  boardItemLocation, buildBlocksMap, buildTaskMap, deriveTaskState, formatBoardTaskMarkdown,
  type BoardGroup, type BoardState, type BoardStatus, type BoardTask, type BoardViewAgent,
} from "./model";
import {
  ActorSelect, actorToValue, BoardStatusIcon, statusHeaderTones, statusLabels, useBoardMutation, valueToActorSelector,
} from "./ui";
import styles from "./task-detail.module.css";

type EditableSection = "description" | "acceptance" | "outcome" | "reviewNote" | "blocker";
type ComposerMode = null | "submit_review" | "request_refine" | "complete";

function MarkdownSection({
  label,
  value,
  placeholder,
  badge,
  tone,
  editing,
  busy,
  onEdit,
  onCancel,
  onSave,
}: {
  label: string;
  value: string | null;
  placeholder: string;
  badge?: string;
  tone?: "default" | "warning" | "success";
  editing: boolean;
  busy: boolean;
  onEdit(): void;
  onCancel(): void;
  onSave(next: string): Promise<void>;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState(value ?? "");
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing && !wasEditing.current) setDraft(value ?? "");
    wasEditing.current = editing;
  }, [editing, value]);

  return <section className={cn(
    styles.sectionCard,
    tone === "warning" && styles.sectionWarning,
    tone === "success" && styles.sectionSuccess,
  )}>
    <div className={styles.sectionHeader}>
      <div className={shared.rowSm}>
        <h3 className={cn("type-label", shared.foreground)}>{label}</h3>
        {badge && <Badge variant="outline" className={styles.sectionBadge}>{badge}</Badge>}
      </div>
      {!editing && (
        <IconButton size="icon-xs" label={i18n.text(messages.editField)} disabled={busy} onClick={onEdit}>
          <Pencil />
        </IconButton>
      )}
    </div>
    {editing ? (
      <div className={shared.toolStack}>
        <Textarea autoFocus rows={4} value={draft} onChange={event => setDraft(event.target.value)}
          placeholder={placeholder} disabled={busy} className={styles.fixedTextarea}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") { event.preventDefault(); onCancel(); }
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void onSave(draft); }
          }} />
        <div className={styles.inlineActions}>
          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={onCancel}>
            {i18n.text(commonMessages.cancel)}
          </Button>
          <StatefulButton type="button" size="xs" busy={busy} onClick={() => { void onSave(draft); }}>
            <Check />{i18n.text(messages.save)}
          </StatefulButton>
        </div>
      </div>
    ) : value && value.trim() ? (
      <div className={styles.markdownBody}><Markdown>{value}</Markdown></div>
    ) : (
      <p className={cn("type-caption", shared.muted)}>{placeholder}</p>
    )}
  </section>;
}

export function TaskDetail({
  taskId,
  state,
  agents,
  focus,
  back,
  onSelectTask,
  resource,
  invoke,
  onMutated,
}: {
  taskId: string;
  state: BoardState;
  agents: readonly BoardViewAgent[];
  focus: boolean;
  back(): void;
  onSelectTask(id: string): void;
  /** When supplied outside a BoardCard (e.g. a resource island), renders inside IslandPanel and mutates via open-context invoke. */
  resource?: ResourceRef;
  invoke?: RendererResourceOpenContext["invoke"];
  onMutated?: () => void;
}) {
  const i18n = useI18n();
  const object = useOptionalRendererObject();
  const navigation = useRendererResourceNavigation();
  const sessionId = resource?.sessionId ?? object?.ref.sessionId ?? "";
  const isIsland = !object && resource !== undefined;
  const { run, pending, error } = useBoardMutation(undefined, { invoke, onSuccess: onMutated });

  const taskMap = useMemo(() => buildTaskMap(state.tasks), [state.tasks]);
  const blocksMap = useMemo(() => buildBlocksMap(state.tasks), [state.tasks]);
  const task: BoardTask | undefined = taskMap.get(taskId);
  const derived = task ? deriveTaskState(task, taskMap, blocksMap) : null;

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task?.title ?? "");
  const [editingSection, setEditingSection] = useState<EditableSection | null>(null);
  const [composer, setComposer] = useState<ComposerMode>(null);
  const [composerText, setComposerText] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    setEditingTitle(false);
    setEditingSection(null);
    setComposer(null);
    setComposerText("");
    setTitleDraft(task?.title ?? "");
  }, [taskId]);

  useEffect(() => {
    if (!editingTitle && task) setTitleDraft(task.title);
  }, [task, editingTitle]);

  if (!task || !derived) {
    if (isIsland && resource) {
      return <IslandPanel title={taskId} source={<ResourceSource resource={resource} />} layout="fill">
        <EmptyState className={styles.goneState} icon={<AlertTriangle />} label={i18n.text(messages.taskGone)} />
      </IslandPanel>;
    }
    return <div className={cn("nodrag nopan", shared.fillColumn)}>
      <CardHeader page={{ title: taskId, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }} />
      <EmptyState className={styles.goneState} icon={<AlertTriangle />} label={i18n.text(messages.taskGone)} />
    </div>;
  }

  const update = (patch: BoardUpdateArgs) => run({ action: "update_task", id: task.id, patch });

  const saveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) return;
    if (trimmed === task.title) { setEditingTitle(false); return; }
    if (await update({ title: trimmed })) setEditingTitle(false);
  };

  const openComposer = (mode: Exclude<ComposerMode, null>) => {
    setComposer(mode);
    if (mode === "request_refine") setComposerText(task.reviewNote ?? "");
    else setComposerText(task.outcome ?? "");
  };

  const submitComposer = async () => {
    if (!composer || pending) return;
    const text = composerText.trim() || null;
    let ok = false;
    if (composer === "submit_review") {
      ok = await update({ status: "review", ...(text !== null ? { outcome: text } : {}) });
    } else if (composer === "request_refine") {
      ok = await update({ status: "in_progress", reviewNote: text });
    } else if (composer === "complete") {
      ok = await update({ status: "done", ...(text !== null ? { outcome: text } : {}) });
    }
    if (ok) {
      setComposer(null);
      setComposerText("");
    }
  };

  const toggleDependency = (depId: string) => {
    const next = task.blockedBy.includes(depId)
      ? task.blockedBy.filter(id => id !== depId)
      : [...task.blockedBy, depId];
    void update({ blockedBy: next });
  };

  const otherTasks = state.tasks.filter(item => item.id !== task.id);
  const groupById = new Map<string, BoardGroup>(state.groups.map(group => [group.id, group]));
  const currentGroup = task.groupId ? groupById.get(task.groupId) : null;

  const deleteButton = (
    <Popover open={deleteOpen} onOpenChange={setDeleteOpen}>
      <PopoverTrigger asChild>
        <IconButton className={styles.deleteTrigger} label={i18n.text(messages.deleteTask)} disabled={pending}>
          <Trash2 />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" className={styles.deletePopover}>
        <PopoverDescription className={styles.popoverText}>{i18n.text(messages.deleteTaskConfirm)}</PopoverDescription>
        <div className={styles.inlineActions}>
          <Button size="xs" variant="outline" disabled={pending} onClick={() => setDeleteOpen(false)}>
            {i18n.text(commonMessages.cancel)}
          </Button>
          <StatefulButton size="xs" variant="destructive" busy={pending} onClick={async () => {
            if (await run({ action: "delete_task", id: task.id })) {
              setDeleteOpen(false);
              back();
            }
          }}>
            {i18n.text(messages.deleteTask)}
          </StatefulButton>
        </div>
      </PopoverContent>
    </Popover>
  );

  const targetResource = resource ?? object?.ref;
  const headerActions = (
    <div className={styles.headerActions}>
      <DetailActionsMenu
        onCopyReference={targetResource
          ? () => referenceMarkdown(`${task.id} · ${task.title}`, resourceUrl(targetResource.id, boardItemLocation(task.id)))
          : undefined}
        onCopyAll={() => formatBoardTaskMarkdown(task, { groupTitle: currentGroup?.title ?? null, blocks: derived.blocks })}
        copyId={task.id}
        onOpenInIsland={!isIsland && targetResource
          ? () => { void navigation.open(targetResource, boardItemLocation(task.id)); }
          : undefined}
      />
      {deleteButton}
    </div>
  );

  const body = (
    <ScrollArea className={shared.fillY}>
        <div className={styles.bodyContent}>
          {error && <p className={cn("type-caption", styles.errorBanner)}>{error}</p>}

          {/* Title & primary status transitions */}
          <div className={styles.heroCard}>
            {editingTitle ? (
              <form className={shared.rowSm} onSubmit={event => { event.preventDefault(); void saveTitle(); }}>
                <Input autoFocus maxLength={160} value={titleDraft} disabled={pending} className={styles.titleInput}
                  onChange={event => setTitleDraft(event.target.value.replace(/[\r\n]+/gu, " "))}
                  onKeyDown={event => { if (event.key === "Escape") { setEditingTitle(false); setTitleDraft(task.title); } }} />
                <IconButton type="submit" size="icon-xs" label={i18n.text(messages.save)} disabled={pending || !titleDraft.trim()}>
                  <Check />
                </IconButton>
                <IconButton type="button" size="icon-xs" label={i18n.text(commonMessages.cancel)} disabled={pending}
                  onClick={() => { setEditingTitle(false); setTitleDraft(task.title); }}>
                  <X />
                </IconButton>
              </form>
            ) : (
              <div className={styles.titleHeader}>
                <div className={styles.titleGroup}>
                  <BoardStatusIcon status={task.status} blocked={derived.isBlocked} />
                  <span className={styles.taskId}>{task.id}</span>
                  <h2 className={styles.taskTitle}>{task.title}</h2>
                  {task.revision > 0 && (
                    <Badge variant="outline" className={styles.refineBadge}>
                      {i18n.formatMessage(messages.refineBadge, { revision: task.revision })}
                    </Badge>
                  )}
                  {currentGroup && (
                    <Badge variant="secondary" className={styles.groupBadge}>
                      {currentGroup.title}
                    </Badge>
                  )}
                </div>
                <IconButton size="icon-xs" label={i18n.text(messages.editField)} disabled={pending} onClick={() => setEditingTitle(true)}>
                  <Pencil />
                </IconButton>
              </div>
            )}

            {/* Pipeline transition buttons */}
            <div className={styles.transitionBar}>
              {task.status === "todo" && (
                <>
                  <Button size="xs" disabled={pending} onClick={() => { void update({ status: "in_progress" }); }}>
                    <Play size={12} />{i18n.text(messages.startTask)}
                  </Button>
                  <Button size="xs" variant="outline" disabled={pending} onClick={() => openComposer("complete")}>
                    <CheckCircle2 size={12} />{i18n.text(messages.markDone)}
                  </Button>
                </>
              )}
              {task.status === "in_progress" && (
                <>
                  <Button size="xs" disabled={pending} onClick={() => openComposer("submit_review")}>
                    <Eye size={12} />{i18n.text(messages.submitReview)}
                  </Button>
                  <Button size="xs" variant="outline" disabled={pending} onClick={() => openComposer("complete")}>
                    <CheckCircle2 size={12} />{i18n.text(messages.markDone)}
                  </Button>
                  <Button size="xs" variant="ghost" disabled={pending} onClick={() => { void update({ status: "todo" }); }}>
                    <RotateCcw size={12} />{i18n.text(messages.reopenTodo)}
                  </Button>
                </>
              )}
              {task.status === "review" && (
                <>
                  <Button size="xs" disabled={pending} onClick={() => openComposer("complete")}>
                    <CheckCircle2 size={12} />{i18n.text(messages.approveDone)}
                  </Button>
                  <Button size="xs" variant="outline" disabled={pending} onClick={() => openComposer("request_refine")}>
                    <RotateCcw size={12} />{i18n.text(messages.requestRefine)}
                  </Button>
                </>
              )}
              {(task.status === "done" || task.status === "cancelled") && (
                <Button size="xs" variant="outline" disabled={pending} onClick={() => { void update({ status: "todo" }); }}>
                  <RotateCcw size={12} />{i18n.text(messages.reopenTodo)}
                </Button>
              )}
              {task.status !== "cancelled" && task.status !== "done" && (
                <Button size="xs" variant="ghost" className={styles.cancelTaskButton} disabled={pending}
                  onClick={() => { void update({ status: "cancelled" }); }}>
                  <Ban size={12} />{i18n.text(messages.cancelTask)}
                </Button>
              )}
            </div>

            {composer && (
              <div className={styles.composerBox}>
                <p className="type-label">
                  {composer === "request_refine"
                    ? i18n.text(messages.fieldReviewNote)
                    : i18n.text(messages.fieldOutcome)}
                </p>
                <Textarea autoFocus rows={3} value={composerText} onChange={event => setComposerText(event.target.value)}
                  disabled={pending} className={styles.composerTextarea}
                  placeholder={composer === "request_refine"
                    ? i18n.text(messages.reviewNotePlaceholder)
                    : i18n.text(messages.outcomePlaceholder)}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Escape") { event.preventDefault(); setComposer(null); }
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submitComposer(); }
                  }} />
                <div className={styles.inlineActions}>
                  <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => setComposer(null)}>
                    {i18n.text(commonMessages.cancel)}
                  </Button>
                  <StatefulButton type="button" size="xs" busy={pending} onClick={() => { void submitComposer(); }}>
                    {composer === "request_refine" ? i18n.text(messages.requestRefine)
                      : composer === "submit_review" ? i18n.text(messages.submitReview)
                        : task.status === "review" ? i18n.text(messages.approveDone) : i18n.text(messages.markDone)}
                  </StatefulButton>
                </div>
              </div>
            )}
          </div>

          {/* Structured metadata & roles */}
          <div className={styles.metaCard}>
            <div className={shared.stackXs}>
              <span className={cn("type-caption", shared.muted)}>{i18n.text(messages.fieldOwner)}</span>
              <ActorSelect value={actorToValue(task.owner)} agents={agents} emptyLabel={messages.unassigned}
                fallbackLabel={task.owner?.kind === "agent" ? task.owner.title : null}
                disabled={pending} onChange={val => { void update({ owner: valueToActorSelector(val) }); }} />
              {task.owner?.kind === "agent" && (
                <div className={styles.agentChipWrap}>
                  <ReferenceChip href={agentUrl(task.owner.title)} sessionId={sessionId} appearance="link" openable>
                    {task.owner.title}
                  </ReferenceChip>
                </div>
              )}
            </div>

            <div className={shared.stackXs}>
              <span className={cn("type-caption", shared.muted)}>{i18n.text(messages.fieldReviewer)}</span>
              <ActorSelect value={actorToValue(task.reviewer)} agents={agents} emptyLabel={messages.none}
                fallbackLabel={task.reviewer?.kind === "agent" ? task.reviewer.title : null}
                disabled={pending} onChange={val => { void update({ reviewer: valueToActorSelector(val) }); }} />
              {task.reviewer?.kind === "agent" && (
                <div className={styles.agentChipWrap}>
                  <ReferenceChip href={agentUrl(task.reviewer.title)} sessionId={sessionId} appearance="link" openable>
                    {task.reviewer.title}
                  </ReferenceChip>
                </div>
              )}
            </div>

            <div className={shared.stackXs}>
              <span className={cn("type-caption", shared.muted)}>{i18n.text(messages.fieldGroup)}</span>
              <Select value={task.groupId ?? "__none__"} disabled={pending}
                onValueChange={val => { void update({ groupId: val === "__none__" ? null : val }); }}>
                <SelectTrigger size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{i18n.text(messages.ungrouped)}</SelectItem>
                  {state.groups.map(group => (
                    <SelectItem key={group.id} value={group.id}>{group.id} · {group.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className={shared.stackXs}>
              <span className={cn("type-caption", shared.muted)}>{i18n.text(messages.fieldStatus)}</span>
              <Select value={task.status} disabled={pending}
                onValueChange={val => { void update({ status: val as BoardStatus }); }}>
                <SelectTrigger size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(["todo", "in_progress", "review", "done", "cancelled"] as const).map(status => (
                    <SelectItem key={status} value={status}>{i18n.text(statusLabels[status])}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Dependencies (Time Topology) */}
          <div className={styles.dependenciesCard}>
            <div className={styles.dependenciesHeader}>
              <div className={shared.rowSm}>
                <ArrowUpLeft size={14} className={shared.shrinkMuted} aria-hidden />
                <span className="type-label">{i18n.text(messages.fieldBlockedBy)}</span>
              </div>
              {otherTasks.length > 0 && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button type="button" size="xs" variant="ghost" disabled={pending}>
                      <Plus size={12} />{i18n.text(messages.addDependency)}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className={styles.depPickerPopover}>
                    <ScrollArea className={styles.depPickerScroll}>
                      <div className={shared.stackXs}>
                        {otherTasks.map(candidate => (
                          <label key={candidate.id} className={styles.depPickerRow}>
                            <Checkbox checked={task.blockedBy.includes(candidate.id)}
                              onCheckedChange={() => toggleDependency(candidate.id)} disabled={pending} />
                            <span className={styles.depCode}>{candidate.id}</span>
                            <span className={shared.truncateGrow}>{candidate.title}</span>
                          </label>
                        ))}
                      </div>
                    </ScrollArea>
                  </PopoverContent>
                </Popover>
              )}
            </div>
            {task.blockedBy.length ? (
              <div className={styles.depChipList}>
                {task.blockedBy.map(depId => {
                  const dep = taskMap.get(depId);
                  return (
                    <button key={depId} type="button" onClick={() => onSelectTask(depId)}
                      className={cn(
                        styles.depChip,
                        dep?.status === "done" ? styles.depChipDone : styles.depChipPending,
                      )}>
                      {dep && <BoardStatusIcon status={dep.status} size={12} />}
                      <span className={styles.depChipId}>{depId}</span>
                      {dep && <span className={styles.depChipTitle}>{dep.title}</span>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className={cn("type-caption", shared.muted)}>{i18n.text(messages.noDependencies)}</p>
            )}

            {derived.blocks.length > 0 && (
              <div className={styles.blocksSubsection}>
                <div className={shared.rowSm}>
                  <ArrowDownRight size={14} className={shared.shrinkMuted} aria-hidden />
                  <span className="type-label">{i18n.text(messages.fieldBlocks)}</span>
                </div>
                <div className={styles.depChipList}>
                  {derived.blocks.map(downId => {
                    const down = taskMap.get(downId);
                    return (
                      <button key={downId} type="button" onClick={() => onSelectTask(downId)}
                        className={cn(styles.depChip, styles.depChipDownstream)}>
                        {down && <BoardStatusIcon status={down.status} size={12} />}
                        <span className={styles.depChipId}>{downId}</span>
                        {down && <span className={styles.depChipTitle}>{down.title}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Blocker, Review feedback, Outcome, Description, Acceptance */}
          {(task.blocker || editingSection === "blocker") && (
            <MarkdownSection
              label={i18n.text(messages.fieldBlocker)}
              value={task.blocker}
              placeholder={i18n.text(messages.blockerPlaceholder)}
              tone="warning"
              editing={editingSection === "blocker"}
              busy={pending}
              onEdit={() => setEditingSection("blocker")}
              onCancel={() => setEditingSection(null)}
              onSave={async text => {
                if (await update({ blocker: text.trim() || null })) setEditingSection(null);
              }}
            />
          )}

          {(task.reviewNote || task.revision > 0 || editingSection === "reviewNote") && (
            <MarkdownSection
              label={i18n.text(messages.fieldReviewNote)}
              value={task.reviewNote}
              placeholder={i18n.text(messages.reviewNotePlaceholder)}
              badge={task.revision > 0 ? i18n.formatMessage(messages.refineBadge, { revision: task.revision }) : undefined}
              tone="warning"
              editing={editingSection === "reviewNote"}
              busy={pending}
              onEdit={() => setEditingSection("reviewNote")}
              onCancel={() => setEditingSection(null)}
              onSave={async text => {
                if (await update({ reviewNote: text.trim() || null })) setEditingSection(null);
              }}
            />
          )}

          <MarkdownSection
            label={i18n.text(messages.fieldOutcome)}
            value={task.outcome}
            placeholder={i18n.text(messages.outcomePlaceholder)}
            tone={task.status === "done" || task.status === "review" ? "success" : "default"}
            editing={editingSection === "outcome"}
            busy={pending}
            onEdit={() => setEditingSection("outcome")}
            onCancel={() => setEditingSection(null)}
            onSave={async text => {
              if (await update({ outcome: text.trim() || null })) setEditingSection(null);
            }}
          />

          <MarkdownSection
            label={i18n.text(messages.fieldDescription)}
            value={task.description || null}
            placeholder={i18n.text(messages.descriptionPlaceholder)}
            editing={editingSection === "description"}
            busy={pending}
            onEdit={() => setEditingSection("description")}
            onCancel={() => setEditingSection(null)}
            onSave={async text => {
              if (await update({ description: text })) setEditingSection(null);
            }}
          />

          <MarkdownSection
            label={i18n.text(messages.fieldAcceptance)}
            value={task.acceptance}
            placeholder={i18n.text(messages.acceptancePlaceholder)}
            editing={editingSection === "acceptance"}
            busy={pending}
            onEdit={() => setEditingSection("acceptance")}
            onCancel={() => setEditingSection(null)}
            onSave={async text => {
              if (await update({ acceptance: text.trim() || null })) setEditingSection(null);
            }}
          />

          {!task.blocker && editingSection !== "blocker" && task.status !== "done" && task.status !== "cancelled" && (
            <div className={shared.dialogFooterEnd}>
              <Button type="button" size="xs" variant="ghost" className={styles.mutedAction}
                onClick={() => setEditingSection("blocker")}>
                <AlertTriangle size={12} />{i18n.text(messages.fieldBlocker)}
              </Button>
            </div>
          )}
        </div>
      </ScrollArea>
  );

  if (isIsland && resource) {
    return <SkillReferences>
      <IslandPanel title={`${task.id} · ${task.title}`} source={<ResourceSource resource={resource} />}
        action={headerActions} layout="fill">
        {body}
      </IslandPanel>
    </SkillReferences>;
  }

  return <SkillReferences>
    <div className={cn("nodrag nopan", shared.fillColumn)}>
      <CardHeader
        page={{ title: `${task.id} · ${task.title}`, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
        status={{ tone: statusHeaderTones[task.status], label: i18n.text(statusLabels[task.status]), still: true }}
        actions={headerActions}
      />
      {body}
    </div>
  </SkillReferences>;
}
