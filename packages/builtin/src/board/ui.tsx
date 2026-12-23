import { useState, type ReactNode } from "react";
import { Ban, Check, Eye } from "lucide-react";
import type { z } from "zod";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useOptionalRendererObject, type CardStatusTone, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import {
  Alert, AlertDescription, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
  Popover, PopoverContent, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  StatusIcon, commonMessages, cn,
} from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { reactorMessages } from "../messages/reactor";
import { MutateBoard } from "./contract";
import type { BoardActor, BoardCounts, BoardModelActor, BoardRecipient, BoardStatus, BoardTask } from "./model";
import styles from "./board.module.css";

import shared from "../shared/shared.module.css";
export type BoardMutationInput = z.input<typeof MutateBoard.schema>;

export const statusLabels: Record<BoardStatus, UiText> = {
  todo: messages.statusTodo,
  in_progress: messages.statusInProgress,
  review: messages.statusReview,
  done: messages.statusDone,
  cancelled: messages.statusCancelled,
};

/** Review waits on the reviewer, so it takes the warning tone; the other states are stored facts in their ordinary tones. */
export const statusHeaderTones: Record<BoardStatus, CardStatusTone> = {
  todo: "neutral",
  in_progress: "progress",
  review: "warning",
  done: "success",
  cancelled: "neutral",
};

const statusIcons: Partial<Record<BoardStatus, typeof Eye>> = { review: Eye, cancelled: Ban };

/** A task's state as a still status icon. An open task that cannot proceed shows the warning shape regardless of its stage. */
export function BoardStatusIcon({ status, blocked, className }: { status: BoardStatus; blocked?: boolean; className?: string }) {
  const open = status !== "done" && status !== "cancelled";
  if (blocked && open) return <StatusIcon tone="warning" still className={cn(styles.statusIcon, className)} />;
  return <StatusIcon tone={statusHeaderTones[status]} icon={statusIcons[status]} still className={cn(styles.statusIcon, className)} />;
}

/** A dependency remains on the task after it is satisfied, but no longer belongs in the waiting list. */
export function waitingDependencies(task: BoardTask, tasks: ReadonlyMap<string, BoardTask>): string[] {
  return task.blockedBy.filter(id => tasks.get(id)?.status !== "done");
}

export function actorDisplayName(i18n: ReturnType<typeof useI18n>, actor: BoardModelActor): string {
  if (actor.kind === "user") return i18n.text(messages.you);
  return actor.kind === "reactor" ? `${actor.title} · ${i18n.text(reactorMessages.title)}` : actor.title;
}

export function actorToValue(actor: BoardActor | null): string {
  if (!actor) return "__none__";
  return actor.kind === "user" ? "user" : actor.resourceId;
}

export function valueToActorSelector(value: string): string | null {
  return value === "__none__" ? null : value;
}

export function ActorSelect({
  id,
  value,
  recipients,
  emptyLabel,
  fallbackLabel,
  disabled,
  onChange,
  size = "sm",
}: {
  id?: string;
  value: string;
  recipients: readonly BoardRecipient[];
  emptyLabel: UiText;
  fallbackLabel?: string | null;
  disabled?: boolean;
  onChange(value: string): void;
  size?: "sm" | "default";
}) {
  const i18n = useI18n();
  const hasKnownValue = value === "__none__" || value === "user" || recipients.some(item => item.resourceId === value);
  return <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger id={id} size={size} className={styles.selectTrigger}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="__none__">{i18n.text(emptyLabel)}</SelectItem>
      <SelectItem value="user">{i18n.text(messages.you)}</SelectItem>
      {recipients.map(recipient => (
        <SelectItem key={recipient.resourceId} value={recipient.resourceId}>
          {actorDisplayName(i18n, recipient)}
        </SelectItem>
      ))}
      {!hasKnownValue && (
        <SelectItem value={value}>
          {fallbackLabel || value}
        </SelectItem>
      )}
    </SelectContent>
  </Select>;
}

/** Searchable multi-selection of prerequisite tasks; each choice toggles immediately and the popover stays open. */
export function DependencyPicker({ tasks, selected, disabled, onToggle, children }: {
  tasks: readonly BoardTask[];
  selected: readonly string[];
  disabled?: boolean;
  onToggle(taskId: string): void;
  /** The trigger button; it receives the popover trigger props. */
  children: ReactNode;
}) {
  const i18n = useI18n();
  return <Popover>
    <PopoverTrigger asChild disabled={disabled}>{children}</PopoverTrigger>
    <PopoverContent motionPreset="command" align="end" className={styles.pickerPopover}>
      <Command>
        <CommandInput placeholder={i18n.text(messages.searchTasks)} />
        <CommandList>
          <CommandEmpty>{i18n.text(commonMessages.noMatches)}</CommandEmpty>
          <CommandGroup>
            {tasks.map(task => (
              <CommandItem key={task.id} value={task.id} keywords={[task.title]} disabled={disabled} onSelect={() => onToggle(task.id)}>
                <BoardStatusIcon status={task.status} />
                <span className={styles.itemCode}>{task.id}</span>
                <span className={shared.truncateGrow}>{task.title}</span>
                <Check className={cn(styles.pickerCheck, !selected.includes(task.id) && styles.pickerCheckHidden)}
                  aria-label={selected.includes(task.id) ? i18n.text(messages.selected) : undefined} aria-hidden={!selected.includes(task.id)} />
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}

export function SegmentedPipelineBar({ counts, className }: { counts: BoardCounts; className?: string }) {
  const activeTotal = counts.total - counts.cancelled;
  if (activeTotal <= 0) return null;
  const pct = (value: number) => `${(value / activeTotal) * 100}%`;
  return <div className={cn(styles.pipelineTrack, className)} aria-hidden>
    {counts.done > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineDone)} style={{ width: pct(counts.done) }} />}
    {counts.review > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineReview)} style={{ width: pct(counts.review) }} />}
    {counts.in_progress > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineInProgress)} style={{ width: pct(counts.in_progress) }} />}
    {counts.ready > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineReady)} style={{ width: pct(counts.ready) }} />}
  </div>;
}

export function BoardError({ error, className }: { error: string | null; className?: string }) {
  return error
    ? <Alert variant="destructive" className={cn(styles.errorAlert, className)}><AlertDescription className={styles.errorDescription}>{error}</AlertDescription></Alert>
    : null;
}

export function useBoardMutation(onError?: (message: string) => void, options?: { invoke?: RendererResourceOpenContext["invoke"]; onSuccess?: () => void }) {
  const object = useOptionalRendererObject();
  const i18n = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (input: BoardMutationInput): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      const execute = options?.invoke ?? object?.invoke;
      if (!execute) throw new Error("Board mutation requires a mounted object or open-context invoke.");
      const receipt = await execute(MutateBoard, input);
      if (!receipt.ok) {
        const text = receipt.error.display ? i18n.text(receipt.error.display) : receipt.error.message;
        setError(text);
        onError?.(text);
        return false;
      }
      options?.onSuccess?.();
      return true;
    } catch (failure) {
      const text = failure instanceof Error ? failure.message : i18n.text(messages.failed);
      setError(text);
      onError?.(text);
      return false;
    } finally {
      setPending(false);
    }
  };

  return { run, pending, error, clearError: () => setError(null) };
}
