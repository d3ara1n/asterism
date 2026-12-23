import { TooltipHint, cn, Alert, AlertDescription, StatusIcon, type StatusTone, failureDisplay } from "@asterism-app/sdk/ui";
import { useRef, useState } from "react";
import type { z } from "zod";
import { useI18n, useOptionalRendererObject, type I18n, type RendererResourceOpenContext } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import { todoMessages as messages } from "../messages/todo";
import shared from "../shared/shared.module.css";
import { MutateTodo } from "./contract";
import type { Actor, Todo } from "./model";
import styles from "./todo.module.css";

export function todoFailure(error: unknown): UiText {
  return failureDisplay(error, messages.failed);
}
/** Deleted, transferred, and retention-pruned tasks all read as not_found once their list still exists. */
export function isNotFound(error: unknown): boolean {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === "not_found";
}
export function TodoError({ error, className }: { error: UiText | null; className?: string }) {
  const i18n = useI18n();
  return error ? <Alert variant="destructive" className={cn(styles.errorAlert, className)}><AlertDescription className={styles.errorDescription}>{i18n.text(error)}</AlertDescription></Alert> : null;
}
export function actorName(i18n: I18n, actor: Actor): string {
  return actor.kind === "user" ? i18n.text(messages.user) : actor.title;
}
export function formatMoment(i18n: I18n, value: string): string {
  return i18n.formatDate(Date.parse(value), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Task states are stored facts, not live work, so in-progress uses the still progress shape. */
export const todoTones = { pending: "neutral", in_progress: "progress", done: "success" } as const satisfies Record<Todo["status"], StatusTone>;
export function TodoStatusIcon({ status, tooltip = true }: { status: Todo["status"]; tooltip?: boolean }) {
  const label = useI18n().text(messages[status]);
  return <TooltipHint content={tooltip ? label : undefined}><span className={styles.statusIconWrap}>
    <StatusIcon tone={todoTones[status]} still className={styles.statusIcon} />
    <span className={shared.srOnly}>{label}</span>
  </span></TooltipHint>;
}

/** Each mounted entry gates only its own submission. */
export function useTodoMutation(onError?: (error: UiText) => void, options?: { invoke?: RendererResourceOpenContext["invoke"]; onSuccess?: () => void }) {
  const object = useOptionalRendererObject();
  const gate = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<UiText | null>(null);
  const fail = (value: UiText) => { setError(value); onError?.(value); };
  const run = async (input: z.input<typeof MutateTodo.schema>) => {
    if (gate.current) return false;
    gate.current = true; setPending(true); setError(null);
    try {
      const execute = options?.invoke ?? object?.invoke;
      if (!execute) throw new Error("Todo mutation requires a mounted object or open-context invoke.");
      const result = await execute(MutateTodo, input);
      if (!result.ok) { fail(todoFailure(result.error)); return false; }
      options?.onSuccess?.();
      return true;
    } catch (failure) { fail(todoFailure(failure)); return false; }
    finally { gate.current = false; setPending(false); }
  };
  return { run, pending, error, clearError: () => setError(null) };
}
