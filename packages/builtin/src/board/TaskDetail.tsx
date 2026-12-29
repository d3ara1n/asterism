import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Ban, Check, CheckCircle2, ChevronRight, Eye, Pencil, Play, Plus, RotateCcw, Trash2, TriangleAlert, X } from "lucide-react";
import { agentUrl, referenceMarkdown, resourceUrl, type ResourceRef } from "@asterism-app/sdk/contracts";
import {
  CardHeader, IslandPanel, useI18n, useOptionalRendererObject, useRendererIsland, useRendererResourceNavigation,
  type RendererResourceOpenContext,
} from "@asterism-app/sdk/renderer";
import {
  Button, EmptyState, IconButton, Input, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, Markdown, PopoverDescription,
  ReferenceChip, ResourceSource, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Spinner, StatefulButton,
  commonMessages, cn, failureDisplay,
} from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { ConfirmButton } from "../shared/confirm-button";
import { DetailActionsMenu } from "../shared/detail-actions-menu";
import shared from "../shared/shared.module.css";
import { SkillReferences } from "../skills/references";
import { MutateBoard, type BoardUpdateArgs } from "./contract";
import type { ComposerMode } from "./BoardTaskCard";
import {
  boardItemLocation, boardStatuses, buildBlocksMap, buildTaskMap, deriveTaskState, formatBoardTaskMarkdown,
  type BoardActor, type BoardGroup, type BoardState, type BoardTask, type BoardRecipient, type BoardStatus,
} from "./model";
import {
  ActorSelect, actorDisplayName, actorToValue, BoardError, BoardStatusIcon, DependencyPicker, statusHeaderTones, statusLabels, useBoardMutation, valueToActorSelector, waitingDependencies,
} from "./ui";
import styles from "./task-detail.module.css";

const EditorIsland = lazy(() => import("../editor/EditorIsland").then(module => ({ default: module.EditorIsland })));

type EditableSection = "description" | "acceptance" | "outcome" | "reviewNote" | "blocker";

const sectionLabels = {
  blocker: messages.fieldBlocker,
  reviewNote: messages.fieldReviewNote,
  description: messages.fieldDescription,
  acceptance: messages.fieldAcceptance,
  outcome: messages.fieldOutcome,
} as const;

function sectionValue(task: BoardTask, section: EditableSection): string | null {
  const value = section === "description" ? task.description : task[section];
  return value && value.trim() ? value : null;
}

/** Which sections the task can take: a blocker only while open, review feedback once the task has been or is in review. */
function sectionApplies(task: BoardTask, section: EditableSection): boolean {
  if (section === "blocker") return task.status !== "done" && task.status !== "cancelled";
  if (section === "reviewNote") return task.status === "review" || task.revision > 0;
  return true;
}

/** Prioritize the decision at hand without hiding earlier feedback or deliverables. */
function readingOrder(status: BoardStatus): EditableSection[] {
  switch (status) {
    case "review": return ["blocker", "outcome", "acceptance", "description", "reviewNote"];
    case "done": return ["outcome", "description", "acceptance", "reviewNote", "blocker"];
    case "cancelled": return ["description", "acceptance", "outcome", "reviewNote", "blocker"];
    default: return ["blocker", "reviewNote", "description", "acceptance", "outcome"];
  }
}

function PropertyRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return <div className={styles.propertyRow}>
    {htmlFor ? <label htmlFor={htmlFor} className={cn("type-caption", styles.propertyLabel)}>{label}</label>
      : <span className={cn("type-caption", styles.propertyLabel)}>{label}</span>}
    <div className={styles.propertyValue}>{children}</div>
  </div>;
}

function ActorName({ actor, sessionId }: { actor: BoardActor; sessionId: string }) {
  const i18n = useI18n();
  const label = actorDisplayName(i18n, actor);
  if (actor.kind === "user") return <span>{label}</span>;
  const href = actor.kind === "reactor" ? resourceUrl(actor.resourceId, "") : agentUrl(actor.title);
  return <ReferenceChip href={href} sessionId={sessionId} appearance="link" openable>{label}</ReferenceChip>;
}

function TaskChip({ id, task, onSelect }: { id: string; task: BoardTask | undefined; onSelect(id: string): void }) {
  return <Button type="button" size="xs" variant="secondary" onClick={() => onSelect(id)} className={styles.taskChip}>
    {task && <BoardStatusIcon status={task.status} />}
    <span className={styles.taskChipId}>{id}</span>
    {task && <span className={styles.taskChipTitle}>{task.title}</span>}
  </Button>;
}

/** A note that a transition records replaces nothing else in view; Cmd/Ctrl+Enter submits and Escape returns to the actions. */
function TransitionComposer({ mode, task, pending, onCancel, onSubmit }: {
  mode: ComposerMode;
  task: BoardTask;
  pending: boolean;
  onCancel(): void;
  onSubmit(text: string): void;
}) {
  const i18n = useI18n();
  const [text, setText] = useState(() => (mode === "request_refine" ? task.reviewNote : task.outcome) ?? "");
  const label = mode === "request_refine" ? i18n.text(messages.fieldReviewNote) : i18n.text(messages.fieldOutcome);
  const action = mode === "request_refine" ? messages.requestRefine
    : mode === "submit_review" ? messages.submitReview
      : task.status === "review" ? messages.approveDone : messages.markDone;
  return <form className={styles.composer} onSubmit={event => { event.preventDefault(); onSubmit(text); }}>
    <InputGroup>
      <InputGroupTextarea autoFocus rows={3} value={text} aria-label={label} disabled={pending} className={styles.composerInput}
        placeholder={i18n.text(mode === "request_refine" ? messages.reviewNotePlaceholder : messages.outcomePlaceholder)}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
          else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); onSubmit(text); }
        }} />
      <InputGroupAddon align="block-end" className={styles.composerActions}>
        <InputGroupButton size="xs" disabled={pending} onClick={onCancel}>{i18n.text(commonMessages.cancel)}</InputGroupButton>
        <InputGroupButton type="submit" size="xs" variant="default" disabled={pending} aria-busy={pending}>
          {pending ? <Spinner /> : <Check />}{i18n.text(action)}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  </form>;
}

export function TaskDetail({
  taskId,
  state,
  recipients,
  focus,
  initialComposer = null,
  back,
  onSelectTask,
  resource,
  invoke,
  onMutated,
}: {
  taskId: string;
  state: BoardState;
  recipients: readonly BoardRecipient[];
  focus: boolean;
  /** A transition note to open on arrival, when the user chose that transition from a task card. */
  initialComposer?: ComposerMode | null;
  back(): void;
  onSelectTask(id: string): void;
  /** When supplied outside a BoardCard (e.g. a resource island), renders inside IslandPanel and mutates via open-context invoke. */
  resource?: ResourceRef;
  invoke?: RendererResourceOpenContext["invoke"];
  onMutated?: () => void;
}) {
  const i18n = useI18n();
  const object = useOptionalRendererObject();
  const island = useRendererIsland();
  const navigation = useRendererResourceNavigation();
  const targetResource = resource ?? object?.ref;
  const sessionId = targetResource?.sessionId ?? "";
  const isIsland = !object && resource !== undefined;
  const { run, pending, error } = useBoardMutation(undefined, { invoke, onSuccess: onMutated });

  const taskMap = useMemo(() => buildTaskMap(state.tasks), [state.tasks]);
  const blocksMap = useMemo(() => buildBlocksMap(state.tasks), [state.tasks]);
  const task: BoardTask | undefined = taskMap.get(taskId);
  const derived = task ? deriveTaskState(task, taskMap, blocksMap) : null;

  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task?.title ?? "");
  const [composer, setComposer] = useState<ComposerMode | null>(initialComposer);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [opening, setOpening] = useState<EditableSection | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const shownTaskId = useRef(taskId);

  useEffect(() => {
    if (shownTaskId.current === taskId) return;
    shownTaskId.current = taskId;
    setEditingTitle(false);
    setPropertiesOpen(false);
    setComposer(null);
    setOpenError(null);
  }, [taskId]);

  useEffect(() => {
    if (!editingTitle && task) setTitleDraft(task.title);
  }, [task, editingTitle]);

  if (!task || !derived) {
    if (isIsland && resource) {
      return <IslandPanel title={taskId} source={<ResourceSource resource={resource} />} layout="fill">
        <EmptyState className={styles.goneState} icon={<TriangleAlert />} label={i18n.text(messages.taskGone)} />
      </IslandPanel>;
    }
    return <div className={cn("nodrag nopan", shared.fillColumn)}>
      <CardHeader page={{ title: taskId, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }} />
      <EmptyState className={styles.goneState} icon={<TriangleAlert />} label={i18n.text(messages.taskGone)} />
    </div>;
  }

  const update = (patch: BoardUpdateArgs) => run({ action: "update_task", id: task.id, patch });

  const saveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) return;
    if (trimmed === task.title) { setEditingTitle(false); return; }
    if (await update({ title: trimmed })) setEditingTitle(false);
  };
  const cancelTitle = () => { setEditingTitle(false); setTitleDraft(task.title); };

  const submitComposer = async (text: string) => {
    if (!composer || pending) return;
    const note = text.trim() || null;
    const ok = composer === "submit_review" ? await update({ status: "review", ...(note !== null ? { outcome: note } : {}) })
      : composer === "request_refine" ? await update({ status: "in_progress", reviewNote: note })
        : await update({ status: "done", ...(note !== null ? { outcome: note } : {}) });
    if (ok) setComposer(null);
  };

  const toggleDependency = (depId: string) => {
    void update(task.blockedBy.includes(depId) ? { removeBlockedBy: [depId] } : { addBlockedBy: [depId] });
  };

  /** Each Markdown field opens in the shared editor island and saves through its own patch; cleared optional fields become empty. */
  const openEditor = async (origin: HTMLElement, section: EditableSection) => {
    if (opening || !targetResource) return;
    setOpening(section);
    setOpenError(null);
    const title = `${task.id} · ${i18n.text(sectionLabels[section])}`;
    try {
      await island.open({
        key: `board-${section}:${targetResource.sessionId}:${targetResource.id}:${task.id}`, label: title, size: "content", origin,
        render: () => <Suspense fallback={<IslandPanel title={title}><Spinner /></IslandPanel>}>
          <EditorIsland title={title} filename={`${section}.md`} text={sectionValue(task, section) ?? ""} onSave={async text => {
            const execute = invoke ?? object?.invoke;
            if (!execute) throw new Error("Board editor requires a mounted object or open-context invoke.");
            const patch: BoardUpdateArgs = section === "description" ? { description: text } : { [section]: text.trim() || null };
            const receipt = await execute(MutateBoard, { action: "update_task", id: task.id, patch });
            if (!receipt.ok) throw receipt.error;
            onMutated?.();
          }} />
        </Suspense>,
      });
    } catch (failure) {
      setOpenError(i18n.text(failureDisplay(failure, messages.failed)));
    } finally {
      setOpening(null);
    }
  };

  const otherTasks = state.tasks.filter(item => item.id !== task.id);
  const groupById = new Map<string, BoardGroup>(state.groups.map(group => [group.id, group]));
  const currentGroup = task.groupId ? groupById.get(task.groupId) : null;
  const closed = task.status === "done" || task.status === "cancelled";
  const sectionOrder = readingOrder(task.status);
  const waitingOn = derived.isDependencyBlocked ? waitingDependencies(task, taskMap) : [];
  const filledSections = sectionOrder.filter(section => sectionValue(task, section) !== null);
  const emptySections = sectionOrder.filter(section => sectionValue(task, section) === null && sectionApplies(task, section));
  const idBase = `board-task-${task.id}`;

  const headerActions = <>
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
    <ConfirmButton label={i18n.text(messages.deleteTask)} icon={<Trash2 />} open={deleteOpen} disabled={pending}
      onOpenChange={open => { if (open || !pending) setDeleteOpen(open); }}>
      <PopoverDescription>{i18n.text(messages.deleteTaskConfirm)}</PopoverDescription>
      <div className={shared.confirmActions}>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeleteOpen(false)}>{i18n.text(commonMessages.cancel)}</Button>
        <StatefulButton size="sm" variant="destructive" busy={pending} onClick={async () => {
          if (await run({ action: "delete_task", id: task.id })) {
            setDeleteOpen(false);
            back();
          }
        }}>{i18n.text(messages.deleteTask)}</StatefulButton>
      </div>
    </ConfirmButton>
  </>;

  const transitions = <div className={styles.transitionBar}>
    {task.status === "todo" && <>
      <Button size="sm" disabled={pending} onClick={() => { void update({ status: "in_progress" }); }}>
        <Play />{i18n.text(messages.startTask)}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setComposer("complete")}>
        <CheckCircle2 />{i18n.text(messages.markDone)}
      </Button>
    </>}
    {task.status === "in_progress" && <>
      <Button size="sm" disabled={pending} onClick={() => setComposer("submit_review")}>
        <Eye />{i18n.text(messages.submitReview)}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setComposer("complete")}>
        <CheckCircle2 />{i18n.text(messages.markDone)}
      </Button>
      <IconButton label={i18n.text(messages.reopenTodo)} disabled={pending} onClick={() => { void update({ status: "todo" }); }}>
        <RotateCcw />
      </IconButton>
    </>}
    {task.status === "review" && <>
      <Button size="sm" disabled={pending} onClick={() => setComposer("complete")}>
        <CheckCircle2 />{i18n.text(messages.approveDone)}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setComposer("request_refine")}>
        <RotateCcw />{i18n.text(messages.requestRefine)}
      </Button>
    </>}
    {closed && (
      <Button size="sm" variant="outline" disabled={pending} onClick={() => { void update({ status: "todo" }); }}>
        <RotateCcw />{i18n.text(messages.reopenTodo)}
      </Button>
    )}
    {!closed && (
      <IconButton label={i18n.text(messages.cancelTask)} className={styles.mutedAction} disabled={pending}
        onClick={() => { void update({ status: "cancelled" }); }}>
        <Ban />
      </IconButton>
    )}
  </div>;

  const heading = (
    <>
      <div className={styles.titleBlock}>
        {editingTitle ? (
          <form className={styles.titleForm} onSubmit={event => { event.preventDefault(); void saveTitle(); }}>
            <Input autoFocus maxLength={160} value={titleDraft} disabled={pending} aria-label={i18n.text(messages.title)}
              onChange={event => setTitleDraft(event.target.value.replace(/[\r\n]+/gu, " "))}
              onKeyDown={event => { if (event.key === "Escape") cancelTitle(); }} />
            <IconButton type="submit" label={i18n.text(messages.save)} disabled={pending || !titleDraft.trim()}><Check /></IconButton>
            <IconButton type="button" label={i18n.text(commonMessages.cancel)} disabled={pending} onClick={cancelTitle}><X /></IconButton>
          </form>
        ) : (
          <div className={styles.titleRow}>
            <h3 className={cn("type-section", styles.title)}>{task.title}</h3>
            <IconButton size="icon-xs" label={i18n.text(messages.editTitle)} disabled={pending} onClick={() => setEditingTitle(true)}>
              <Pencil />
            </IconButton>
          </div>
        )}
        {(currentGroup || task.owner || task.reviewer || task.revision > 0) && (
          <div className={cn("type-caption", styles.meta)}>
            {currentGroup && <span className={shared.truncate}>{currentGroup.title}</span>}
            {currentGroup && (task.owner || task.reviewer) && <span aria-hidden>·</span>}
            {task.owner && <>
              <span className={shared.srOnly}>{i18n.text(messages.fieldOwner)}</span>
              <ActorName actor={task.owner} sessionId={sessionId} />
            </>}
            {task.reviewer && <>
              {task.owner ? <ArrowRight className={shared.iconSm} aria-hidden /> : i18n.text(messages.fieldReviewer)}
              {task.owner && <span className={shared.srOnly}>{i18n.text(messages.fieldReviewer)}</span>}
              <ActorName actor={task.reviewer} sessionId={sessionId} />
            </>}
            {task.revision > 0 && <span className={cn(shared.mono, !closed && shared.warning)}>
              {i18n.formatMessage(messages.refineBadge, { revision: task.revision })}
            </span>}
          </div>
        )}
      </div>

      {composer
        ? <TransitionComposer key={composer} mode={composer} task={task} pending={pending}
          onCancel={() => setComposer(null)} onSubmit={text => { void submitComposer(text); }} />
        : transitions}
    </>
  );

  const properties = (
    <aside className={cn("surface-group", styles.properties)}>
      <button type="button" className={styles.propertiesToggle} aria-expanded={propertiesOpen}
        onClick={() => setPropertiesOpen(open => !open)}>
        <ChevronRight className={shared.iconSm} aria-hidden />
        <span className={cn("type-label", shared.truncate)}>{i18n.text(messages.properties)}</span>
        <span className={cn("type-caption", shared.pushEnd)}>
          {i18n.formatMessage(messages.dependencyCounts, { before: task.blockedBy.length, after: derived.blocks.length })}
        </span>
      </button>
      <div className={styles.propertyRows}>
        <PropertyRow label={i18n.text(messages.fieldStatus)} htmlFor={`${idBase}-status`}>
          <Select value={task.status} disabled={pending} onValueChange={val => { void update({ status: val as BoardStatus }); }}>
            <SelectTrigger id={`${idBase}-status`} size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
            <SelectContent>
              {boardStatuses.map(status => (
                <SelectItem key={status} value={status}>{i18n.text(statusLabels[status])}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
        <PropertyRow label={i18n.text(messages.fieldOwner)} htmlFor={`${idBase}-owner`}>
          <ActorSelect id={`${idBase}-owner`} value={actorToValue(task.owner)} recipients={recipients} emptyLabel={messages.unassigned}
            fallbackLabel={task.owner && actorDisplayName(i18n, task.owner)} disabled={pending}
            onChange={val => { void update({ owner: valueToActorSelector(val) }); }} />
        </PropertyRow>
        <PropertyRow label={i18n.text(messages.fieldReviewer)} htmlFor={`${idBase}-reviewer`}>
          <ActorSelect id={`${idBase}-reviewer`} value={actorToValue(task.reviewer)} recipients={recipients} emptyLabel={messages.none}
            fallbackLabel={task.reviewer && actorDisplayName(i18n, task.reviewer)} disabled={pending}
            onChange={val => { void update({ reviewer: valueToActorSelector(val) }); }} />
        </PropertyRow>
        <PropertyRow label={i18n.text(messages.fieldGroup)} htmlFor={`${idBase}-group`}>
          <Select value={task.groupId ?? "__none__"} disabled={pending}
            onValueChange={val => { void update({ groupId: val === "__none__" ? null : val }); }}>
            <SelectTrigger id={`${idBase}-group`} size="sm" className={styles.selectTrigger}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{i18n.text(messages.ungrouped)}</SelectItem>
              {state.groups.map(group => (
                <SelectItem key={group.id} value={group.id}>{group.id} · {group.title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </PropertyRow>
        {(otherTasks.length > 0 || task.blockedBy.length > 0) && <PropertyRow label={i18n.text(messages.fieldBlockedBy)}>
          <div className={styles.chipList}>
            {task.blockedBy.map(depId => <TaskChip key={depId} id={depId} task={taskMap.get(depId)} onSelect={onSelectTask} />)}
            {otherTasks.length > 0 && (
              <DependencyPicker tasks={otherTasks} selected={task.blockedBy} disabled={pending} onToggle={toggleDependency}>
                <Button type="button" size="xs" variant="ghost" className={styles.mutedAction}>
                  <Plus />{task.blockedBy.length ? null : i18n.text(messages.addDependency)}
                  {task.blockedBy.length ? <span className={shared.srOnly}>{i18n.text(messages.addDependency)}</span> : null}
                </Button>
              </DependencyPicker>
            )}
          </div>
        </PropertyRow>}
        {derived.blocks.length > 0 && (
          <PropertyRow label={i18n.text(messages.fieldBlocks)}>
            <div className={styles.chipList}>
              {derived.blocks.map(downId => <TaskChip key={downId} id={downId} task={taskMap.get(downId)} onSelect={onSelectTask} />)}
            </div>
          </PropertyRow>
        )}
      </div>
    </aside>
  );

  const content = (
    <>
      {waitingOn.length > 0 && (
        <section className={cn(styles.section, styles.attention)}>
          <h4 className={cn("type-label", shared.warning)}>{i18n.text(messages.waitingFor)}</h4>
          <div className={styles.chipList}>
            {waitingOn.map(id => <TaskChip key={id} id={id} task={taskMap.get(id)} onSelect={onSelectTask} />)}
          </div>
        </section>
      )}
      <SkillReferences>
        {filledSections.map(section => {
          const attention = !closed && (section === "blocker"
            || (section === "reviewNote" && task.status !== "review"));
          const delivery = section === "outcome" && (task.status === "review" || task.status === "done");
          return <section key={section} className={cn(styles.section, attention && styles.attention)}>
            <div className={styles.sectionHeader}>
              <h4 className={cn("type-label", styles.sectionTitle, attention && shared.warning, delivery && shared.success)}>
                {i18n.text(sectionLabels[section])}
              </h4>
              <IconButton size="icon-xs" label={i18n.text(messages.editField)} disabled={opening !== null}
                onClick={event => { void openEditor(event.currentTarget, section); }}>
                {opening === section ? <Spinner /> : <Pencil />}
              </IconButton>
            </div>
            <div className={styles.markdownBody}><Markdown>{sectionValue(task, section)!}</Markdown></div>
          </section>;
        })}
      </SkillReferences>

      {emptySections.length > 0 && (
        <div className={styles.addRow}>
          {emptySections.map(section => (
            <Button key={section} type="button" size="xs" variant="ghost" className={styles.mutedAction} disabled={opening !== null}
              onClick={event => { void openEditor(event.currentTarget, section); }}>
              {opening === section ? <Spinner /> : <Plus />}{i18n.text(sectionLabels[section])}
            </Button>
          ))}
        </div>
      )}
    </>
  );

  const body = (
    <ScrollArea className={shared.fillY} contentClassName={styles.bodyContent}>
      <BoardError error={error ?? openError} />
      <div className={styles.layout}>
        <div className={styles.reading}>
          {heading}
          {content}
        </div>
        {properties}
      </div>
    </ScrollArea>
  );

  if (isIsland && resource) {
    return <IslandPanel title={task.id} description={i18n.text(statusLabels[task.status])}
      source={<ResourceSource resource={resource} />} action={headerActions} layout="fill">
      {body}
    </IslandPanel>;
  }

  return <div className={cn("nodrag nopan", shared.fillColumn)}>
    <CardHeader
      page={{ title: task.id, backLabel: i18n.text(messages.back), onBack: back, autoFocus: focus }}
      status={{ tone: statusHeaderTones[task.status], label: i18n.text(statusLabels[task.status]), still: true }}
      actions={headerActions}
    />
    {body}
  </div>;
}
