import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererObject } from "@asterism-app/sdk/renderer";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { StatusLabel } from "@asterism-app/ui/ui/status";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { cn } from "@asterism-app/ui/utils";
import { stepsMessages as messages } from "../../messages/steps";
import { conversationTransition, immediateTransition } from "../conversation/motion";
import { countSteps, type AgentStep, type StepStatus } from "./contract";
import { StepStatusIcon } from "./view";

const disclosureKey = builtin.name("agent.steps-hud");

function headerStatus(steps: readonly AgentStep[]): StepStatus {
  if (steps.some(step => step.status === "in_progress")) return "in_progress";
  if (steps.some(step => step.status === "pending")) return "pending";
  if (steps.every(step => step.status === "done")) return "done";
  if (steps.some(step => step.status === "failed")) return "failed";
  return "skipped";
}

/**
 * Independent collapsible HUD displayed above the composer tray while the Agent has active steps.
 * Presentation stays distinct from composer-tray sections such as drafts.
 */
export function AgentStepsHud({ steps, running }: { steps: readonly AgentStep[] | null; running: boolean }) {
  const i18n = useI18n();
  const { retained } = useRendererObject();
  const reducedMotion = useReducedMotion() === true;
  const contentId = useId();
  const state = retained.get(disclosureKey, () => ({ open: false }));
  const [open, setOpen] = useState(() => state.open);
  const toggle = () => {
    const next = !open;
    state.open = next;
    setOpen(next);
  };

  return <AnimatePresence initial={false}>
    {steps && steps.length > 0 && <motion.section key="steps-hud"
      aria-label={i18n.text(messages.label)}
      initial={reducedMotion ? false : { height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={reducedMotion ? immediateTransition : conversationTransition}
      className="min-w-0 overflow-hidden">
      <LeavingInert>
        <div className="pb-1.5">
          <StepsHudCard steps={steps} running={running} open={open} contentId={contentId} reducedMotion={reducedMotion} onToggle={toggle} />
        </div>
      </LeavingInert>
    </motion.section>}
  </AnimatePresence>;
}

function StepsHudCard({ steps, running, open, contentId, reducedMotion, onToggle }: {
  steps: readonly AgentStep[]; running: boolean; open: boolean; contentId: string; reducedMotion: boolean; onToggle(): void;
}) {
  const i18n = useI18n();
  const counts = countSteps(steps);
  const inProgress = steps.filter(step => step.status === "in_progress");
  const leadingStatus = headerStatus(steps);

  let summary: ReactNode;
  if (inProgress.length > 0) {
    const current = inProgress[0]!;
    summary = <>
      <TooltipHint content={current.title}>
        <span className="type-label min-w-0 truncate text-foreground">{current.title}</span>
      </TooltipHint>
      {inProgress.length > 1 && (
        <span className="type-caption shrink-0 tabular-nums text-muted-foreground">
          {i18n.formatMessage(messages.moreInProgress, { count: inProgress.length - 1 })}
        </span>
      )}
    </>;
  } else if (counts.pending > 0) {
    summary = <span className="type-label min-w-0 truncate text-muted-foreground">{i18n.text(messages.noInProgress)}</span>;
  } else if (counts.done === counts.total) {
    summary = <span className="type-label min-w-0 truncate text-foreground">{i18n.text(messages.allCompleted)}</span>;
  } else {
    summary = <span className="type-label min-w-0 truncate text-foreground">{i18n.text(messages.allEnded)}</span>;
  }

  return <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-(--shadow-sheet)">
    <button type="button" aria-expanded={open} aria-controls={open ? contentId : undefined} onClick={onToggle}
      className="flex w-full min-w-0 items-center gap-2 px-3 py-2 text-start outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <StepStatusIcon status={leadingStatus} still={!running} className="size-3.5 shrink-0" />
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">{summary}</span>
      <span className="type-caption shrink-0 tabular-nums">
        {i18n.formatMessage(messages.endedProgress, { ended: counts.ended, total: counts.total })}
      </span>
      <ChevronDown aria-hidden="true" className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
        !open && "rotate-180",
      )} />
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div key="steps-body" id={contentId} className="min-w-0 overflow-hidden border-t border-border/60"
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <LeavingInert>
          <ScrollArea type="auto" className="max-h-[min(14rem,32cqh)]" contentClassName="p-1" viewportClassName="h-auto">
            <ol className="space-y-0.5">
              {steps.map((step, index) => (
                <li key={index}
                  className="flex items-start gap-2 rounded-sm px-2 py-1 transition-colors hover:bg-accent/50">
                  <span aria-hidden="true" className="type-caption mt-0.5 w-4 shrink-0 text-end tabular-nums">
                    {index + 1}.
                  </span>
                  <span className="mt-0.5 inline-flex shrink-0 items-center">
                    <StepStatusIcon status={step.status} still={!running} className="size-3.5" />
                    <span className="sr-only">{i18n.text(messages[step.status])}</span>
                  </span>
                  <span className={cn("min-w-0 flex-1 break-words text-xs leading-relaxed",
                    step.status === "in_progress" && "font-medium text-foreground",
                    step.status === "pending" && "text-foreground",
                    step.status === "done" && "text-muted-foreground",
                    step.status === "skipped" && "text-muted-foreground line-through",
                    step.status === "failed" && "text-destructive")}>
                    {step.title}
                  </span>
                  {step.status === "failed" && (
                    <StatusLabel tone="error" className="type-caption shrink-0">{i18n.text(messages.failed)}</StatusLabel>
                  )}
                  {step.status === "skipped" && (
                    <StatusLabel tone="neutral" className="type-caption shrink-0">{i18n.text(messages.skipped)}</StatusLabel>
                  )}
                </li>
              ))}
            </ol>
          </ScrollArea>
        </LeavingInert>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div className="min-w-0" inert={!present}>{children}</div>;
}
