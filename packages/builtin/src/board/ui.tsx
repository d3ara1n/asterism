import { useState } from "react";
import { AlertTriangle, Ban, CheckCircle2, Circle, CircleDot, Eye } from "lucide-react";
import type { z } from "zod";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useOptionalRendererObject, type CardStatusTone, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from "@asterism-app/sdk/ui";
import { boardMessages as messages } from "../messages/board";
import { MutateBoard } from "./contract";
import type { BoardActor, BoardCounts, BoardStatus, BoardViewAgent } from "./model";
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

export const statusHeaderTones: Record<BoardStatus, CardStatusTone> = {
  todo: "neutral",
  in_progress: "progress",
  review: "warning",
  done: "success",
  cancelled: "neutral",
};

export function BoardStatusIcon({ status, blocked, size = 14, className }: {
  status: BoardStatus;
  blocked?: boolean;
  size?: number;
  className?: string;
}) {
  if (blocked && status !== "done" && status !== "cancelled") {
    return <AlertTriangle size={size} className={cn(shared.shrink, shared.warning, className)} aria-hidden />;
  }
  switch (status) {
    case "todo":
      return <Circle size={size} className={cn(shared.shrink, shared.muted, className)} aria-hidden />;
    case "in_progress":
      return <CircleDot size={size} className={cn(shared.shrink, shared.primaryText, className)} aria-hidden />;
    case "review":
      return <Eye size={size} className={cn(shared.shrink, shared.warning, className)} aria-hidden />;
    case "done":
      return <CheckCircle2 size={size} className={cn(shared.shrink, shared.success, className)} aria-hidden />;
    case "cancelled":
      return <Ban size={size} className={cn(shared.shrink, styles.statusCancelled, className)} aria-hidden />;
  }
}

export function actorDisplayName(i18n: ReturnType<typeof useI18n>, actor: BoardActor | null, emptyLabel?: UiText): string {
  if (!actor) return i18n.text(emptyLabel ?? messages.unassigned);
  return actor.kind === "user" ? i18n.text(messages.you) : actor.title;
}

export function actorToValue(actor: BoardActor | null): string {
  if (!actor) return "__none__";
  return actor.kind === "user" ? "user" : actor.resourceId;
}

export function valueToActorSelector(value: string): string | null {
  return value === "__none__" ? null : value;
}

export function ActorSelect({
  value,
  agents,
  emptyLabel,
  fallbackLabel,
  disabled,
  onChange,
  size = "sm",
}: {
  value: string;
  agents: readonly BoardViewAgent[];
  emptyLabel: UiText;
  fallbackLabel?: string | null;
  disabled?: boolean;
  onChange(value: string): void;
  size?: "sm" | "default";
}) {
  const i18n = useI18n();
  const hasKnownValue = value === "__none__" || value === "user" || agents.some(agent => agent.resourceId === value);
  return <Select value={value} onValueChange={onChange} disabled={disabled}>
    <SelectTrigger size={size} className={styles.selectTrigger}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="__none__">{i18n.text(emptyLabel)}</SelectItem>
      <SelectItem value="user">{i18n.text(messages.you)}</SelectItem>
      {agents.map(agent => (
        <SelectItem key={agent.resourceId} value={agent.resourceId}>
          {agent.title}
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

export function SegmentedPipelineBar({ counts, className }: { counts: BoardCounts; className?: string }) {
  const activeTotal = counts.total - counts.cancelled;
  if (activeTotal <= 0) {
    return <div className={cn(styles.pipelineTrack, styles.pipelineTrackEmpty, className)} />;
  }
  const pct = (value: number) => `${(value / activeTotal) * 100}%`;
  return <div className={cn(styles.pipelineTrack, className)} aria-hidden>
    {counts.done > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineDone)} style={{ width: pct(counts.done) }} />}
    {counts.review > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineReview)} style={{ width: pct(counts.review) }} />}
    {counts.in_progress > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineInProgress)} style={{ width: pct(counts.in_progress) }} />}
    {counts.ready > 0 && <div className={cn(styles.pipelineSegment, styles.pipelineReady)} style={{ width: pct(counts.ready) }} />}
  </div>;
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
