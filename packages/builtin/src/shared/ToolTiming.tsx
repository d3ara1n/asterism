import type { Json } from "@asterism-app/sdk/contracts";
import { useI18n, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { HeaderExcerpt, ToolHeader, useToolResourceSubject } from "@asterism-app/sdk/ui";
import { toolsMessages as messages } from "../messages/tools";
import { useVisibleClock } from "./visible-clock";
import shared from "./shared.module.css";

type TimingProps = Pick<ToolRenderProps, "phase" | "invocation"> & {
  elapsedMs?: number;
  timeout?: number;
  timedOut: boolean;
  state?: string;
};

/** Prefer the operation's own duration. Failures without result data still have invocation timestamps. */
export function ToolTiming({ phase, invocation, elapsedMs, timeout, timedOut, state }: TimingProps) {
  const i18n = useI18n();
  const { startedAt, finishedAt } = invocation;
  const live = phase === "executing";
  const now = useVisibleClock(1000, live && startedAt !== undefined);
  const end = live ? now : finishedAt;
  const duration = (phase === "settled" ? elapsedMs : undefined)
    ?? (startedAt !== undefined && end !== undefined ? Math.max(0, end - startedAt) : undefined);
  if (duration === undefined) return state ?? null;
  const seconds = live ? Math.floor(duration / 1000) : (duration / 1000).toFixed(1);
  const limit = live || timedOut ? timeout : undefined;
  return <>
    {state && `${state} · `}
    <span className={limit !== undefined ? shared.foreground : undefined}>{i18n.formatMessage(messages.elapsed, { seconds })}</span>
    {limit !== undefined && ` / ${i18n.formatMessage(messages.elapsed, { seconds: limit })}`}
    {timedOut && ` · ${i18n.text(messages.timedOut)}`}
  </>;
}

export type WaitProps = ToolRenderProps<{ elapsedMs: number }, Json, { timeout?: number }>;

export function WaitHeader({ call, label, timeoutCode, summary, state }: {
  call: WaitProps; label: string; timeoutCode: string; summary?: string; state?: string;
}) {
  const { invocation, phase, result } = call;
  return <ToolHeader label={label} subject={useToolResourceSubject(invocation.resource)}
    summary={summary && <HeaderExcerpt text={summary} font="mono" />}
    meta={<ToolTiming phase={phase} invocation={invocation} state={state} elapsedMs={result?.data?.elapsedMs}
      timeout={call.phase === "input" ? undefined : call.args.timeout}
      timedOut={result?.kind === "failed" && result.error.code === timeoutCode} />} />;
}
