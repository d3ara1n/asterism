import type { ComponentProps, MouseEvent } from "react";
import { Check, CircleAlert } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { cn } from "../utils";
import { commonMessages } from "../messages/common";
import {
  useDelayedControlPhase,
  type ControlOutcome,
  type ControlPhase,
  type ControlTiming,
} from "../async-control";
import { Button } from "./button";
import { Spinner } from "./spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

export interface StatefulControlProps {
  /** Marks the underlying operation as in flight. Delayed before showing a spinner; preserves focus and appearance while blocking activation. */
  busy?: boolean;
  /** Explicit visual phase override. When omitted, phase is derived from busy with delayed loading and optional outcome feedback. */
  status?: ControlPhase;
  /** Show a brief drawn check and success tone when busy ends without failure. Opt-in for in-place Save/Apply actions. */
  showSuccess?: boolean;
  /** Suppresses automatic success feedback when the just-finished operation failed. */
  failed?: boolean;
  /** When true, immediately returns a held success/error state to idle (for example, when dirty becomes true again). */
  interrupt?: boolean;
  /** Screen-reader announcement while loading; defaults to commonMessages.loading. */
  busyLabel?: string;
  /** Screen-reader announcement on success; defaults to commonMessages.saved. */
  successLabel?: string;
  /** Optional timing overrides (milliseconds). */
  timing?: Partial<ControlTiming>;
}

export type StatefulButtonProps = Omit<ComponentProps<typeof Button>, "asChild"> & StatefulControlProps;

export type StatefulIconButtonProps = StatefulButtonProps & { label: string; tooltip?: string };

function isSolidVariant(variant: ComponentProps<typeof Button>["variant"]): boolean {
  return variant === undefined || variant === "default" || variant === "secondary" || variant === "destructive";
}

function statusToneClass(phase: ControlPhase, variant: ComponentProps<typeof Button>["variant"]): string | undefined {
  if (phase === "success") {
    if (isSolidVariant(variant)) return "bg-success text-success-foreground hover:bg-success";
    if (variant === "outline") return "border-success/40 text-success hover:bg-transparent hover:text-success";
    return "text-success hover:bg-transparent hover:text-success";
  }
  if (phase === "error") {
    if (isSolidVariant(variant)) return "bg-destructive text-destructive-foreground hover:bg-destructive";
    if (variant === "outline") return "border-destructive/40 text-destructive hover:bg-transparent hover:text-destructive";
    return "text-destructive hover:bg-transparent hover:text-destructive";
  }
  return undefined;
}

/**
 * Fixed-size asynchronous button built on Button:
 * - Resting content stays in flow inside a single grid cell so button width never shifts across states.
 * - Busy is not disabled: the control keeps its tone and keyboard focus, sets aria-busy, and ignores repeated activation.
 * - Loading is delayed (150ms) and held for a minimum duration (300ms) once shown so fast local operations stay still.
 */
export function StatefulButton({
  busy = false,
  status,
  showSuccess = false,
  failed = false,
  interrupt = false,
  busyLabel,
  successLabel,
  timing,
  disabled,
  variant = "default",
  size = "default",
  className,
  onClick,
  children,
  ...props
}: StatefulButtonProps) {
  const i18n = useI18n();
  const outcome: ControlOutcome = showSuccess && !failed ? "success" : "idle";
  const delayedPhase = useDelayedControlPhase({ busy, outcome, interrupt, timing });
  const phase = status ?? delayedPhase;
  const activeBusy = busy || phase === "loading";
  const overlayVisible = phase !== "idle";
  const compactSpinner = size === "xs" || size === "icon-xs";

  // Keep the button visually un-dimmed during the brief success confirmation (e.g. when dirty just became false).
  const effectiveDisabled = phase === "success" ? false : disabled;

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (activeBusy || phase === "success" || effectiveDisabled) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  };

  const announcement = phase === "loading"
    ? (busyLabel ?? i18n.text(commonMessages.loading))
    : phase === "success"
      ? (successLabel ?? i18n.text(commonMessages.saved))
      : "";

  return <Button
    {...props}
    variant={variant}
    size={size}
    disabled={effectiveDisabled}
    aria-busy={activeBusy || undefined}
    data-status={phase}
    className={cn(
      "transition-[background-color,border-color,color,box-shadow,opacity] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none",
      (activeBusy || phase === "success") && "cursor-default",
      statusToneClass(phase, variant),
      className,
    )}
    onClick={handleClick}
  >
    <span className="inline-grid place-items-center gap-[inherit]">
      <span
        data-slot="button-content"
        aria-hidden={overlayVisible || undefined}
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center justify-center gap-[inherit] transition-[opacity,scale] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none",
          overlayVisible ? "invisible scale-95 opacity-0" : "scale-100 opacity-100",
        )}
      >
        {children}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,scale] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none",
          phase === "loading" ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0",
        )}
      >
        {phase === "loading" && <Spinner aria-hidden="true" className={compactSpinner ? "size-3" : undefined} />}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,scale] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none [&_path]:[stroke-dasharray:24] [&_path]:transition-[stroke-dashoffset] [&_path]:duration-(--motion-fast) [&_path]:ease-(--ease-out) motion-reduce:[&_path]:transition-none",
          phase === "success" ? "scale-100 opacity-100 [&_path]:[stroke-dashoffset:0]" : "pointer-events-none scale-75 opacity-0 [&_path]:[stroke-dashoffset:24]",
        )}
      >
        <Check />
      </span>
      {phase === "error" && (
        <span
          aria-hidden="true"
          className="col-start-1 row-start-1 inline-flex items-center justify-center transition-[opacity,scale] duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none"
        >
          <CircleAlert />
        </span>
      )}
    </span>
    <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
  </Button>;
}

/** Icon-only stateful button: combines Tooltip semantics with StatefulButton's delayed loading and focus preservation. */
export function StatefulIconButton({
  label,
  tooltip = label,
  variant = "ghost",
  size = "icon-sm",
  ...props
}: StatefulIconButtonProps) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <StatefulButton variant={variant} size={size} aria-label={label} {...props} />
    </TooltipTrigger>
    <TooltipContent>{tooltip}</TooltipContent>
  </Tooltip>;
}
