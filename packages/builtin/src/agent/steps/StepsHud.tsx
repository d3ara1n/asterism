import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererObject } from "@asterism-app/sdk/renderer";
import { ScrollArea, StatusLabel, TooltipHint, cn } from "@asterism-app/sdk/ui";
import { stepsMessages as messages } from "../../messages/steps";
import { conversationTransition, immediateTransition } from "../conversation/motion";
import { countSteps, type AgentStep, type StepStatus } from "./contract";
import { StepStatusIcon } from "./view";
import shared from "../../shared/shared.module.css";
import styles from "../agent.module.css";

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
      className={styles.stepsHudMotion}>
      <LeavingInert>
        <div className={styles.stepsHudWrap}>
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
        <span className={cn("type-label", styles.stepsSummaryTitle)}>{current.title}</span>
      </TooltipHint>
      {inProgress.length > 1 && (
        <span className={cn("type-caption", shared.shrinkMuted, shared.tabular)}>
          {i18n.formatMessage(messages.moreInProgress, { count: inProgress.length - 1 })}
        </span>
      )}
    </>;
  } else if (counts.pending > 0) {
    summary = <span className={cn("type-label", styles.stepsSummaryMuted)}>{i18n.text(messages.noInProgress)}</span>;
  } else if (counts.done === counts.total) {
    summary = <span className={cn("type-label", styles.stepsSummaryTitle)}>{i18n.text(messages.allCompleted)}</span>;
  } else {
    summary = <span className={cn("type-label", styles.stepsSummaryTitle)}>{i18n.text(messages.allEnded)}</span>;
  }

  return <div className={styles.stepsCard}>
    <button type="button" aria-expanded={open} aria-controls={open ? contentId : undefined} onClick={onToggle}
      className={styles.stepsToggle}>
      <StepStatusIcon status={leadingStatus} still={!running} />
      <span className={styles.stepsSummary}>{summary}</span>
      <span className={cn("type-caption", shared.shrink, shared.tabular)}>
        {i18n.formatMessage(messages.endedProgress, { ended: counts.ended, total: counts.total })}
      </span>
      <ChevronDown aria-hidden="true" size={14} className={cn(styles.stepsChevron, !open && styles.stepsChevronClosed)} />
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div key="steps-body" id={contentId} className={styles.stepsBody}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <LeavingInert>
          <ScrollArea type="auto" className={styles.stepsScroll} contentClassName={styles.stepsScrollContent} viewportClassName={styles.stepsScrollViewport}>
            <ol className={styles.stepsList}>
              {steps.map((step, index) => (
                <li key={index} className={styles.stepsRow}>
                  <span aria-hidden="true" className={cn("type-caption", styles.stepsIndex, shared.tabular)}>
                    {index + 1}.
                  </span>
                  <span className={styles.stepIconWrap}>
                    <StepStatusIcon status={step.status} still={!running} />
                    <span className={shared.srOnly}>{i18n.text(messages[step.status])}</span>
                  </span>
                  <span className={cn(styles.stepTitle,
                    step.status === "in_progress" && styles.stepTitleActive,
                    step.status === "pending" && shared.foreground,
                    step.status === "done" && shared.muted,
                    step.status === "skipped" && styles.stepTitleSkipped,
                    step.status === "failed" && shared.destructive)}>
                    {step.title}
                  </span>
                  {step.status === "failed" && (
                    <StatusLabel tone="error" className={cn("type-caption", shared.shrink)}>{i18n.text(messages.failed)}</StatusLabel>
                  )}
                  {step.status === "skipped" && (
                    <StatusLabel tone="neutral" className={cn("type-caption", shared.shrink)}>{i18n.text(messages.skipped)}</StatusLabel>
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
  return <div className={shared.minW0} inert={!present}>{children}</div>;
}
