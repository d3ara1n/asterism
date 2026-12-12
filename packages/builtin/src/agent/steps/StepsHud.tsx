import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { Check, ChevronDown, CircleSlash } from "lucide-react";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererObject } from "@asterism-app/sdk/renderer";
import { ScrollArea, StatusIcon, StatusLabel, TooltipHint, cn } from "@asterism-app/sdk/ui";
import { stepsMessages as messages } from "../../messages/steps";
import { conversationTransition, immediateTransition } from "../conversation/motion";
import type { AgentStep } from "./contract";
import { summarizeStepsHud } from "./hud-state";
import { StepStatusIcon } from "./view";
import shared from "../../shared/shared.module.css";
import styles from "../agent.module.css";

const disclosureKey = builtin.name("agent.steps-hud");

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
  const { counts, header, headerTone } = summarizeStepsHud(steps);
  const current = steps.find(step => step.status === "in_progress");
  const progressText = i18n.formatMessage(messages.endedProgress, { ended: counts.ended, total: counts.total });

  let summary: ReactNode;
  if (open) {
    summary = <span className={cn("type-label", shared.truncate, shared.foreground)}>{i18n.text(messages.label)}</span>;
  } else if (current) {
    summary = <>
      <TooltipHint content={current.title}>
        <span className={cn("type-label", shared.truncate, shared.foreground)}>{current.title}</span>
      </TooltipHint>
      {counts.inProgress > 1 && (
        <span className={cn("type-caption", shared.shrinkMuted, shared.tabular)}>
          {i18n.formatMessage(messages.moreInProgress, { count: counts.inProgress - 1 })}
        </span>
      )}
    </>;
  } else if (counts.pending > 0) {
    summary = <span className={cn("type-label", shared.truncate)}>{i18n.text(messages.noInProgress)}</span>;
  } else {
    const outcome = counts.done === counts.total ? messages.allCompleted : messages.allEnded;
    summary = <span className={cn("type-label", shared.truncate, shared.foreground)}>{i18n.text(outcome)}</span>;
  }

  return <div className={cn("surface-inset", styles.stepsCard)}>
    <div className={styles.stepsHeader}>
      <button type="button" aria-expanded={open} aria-controls={open ? contentId : undefined} onClick={onToggle}
        className={styles.stepsToggle}>
        <StatusIcon
          tone={headerTone}
          icon={header === "skipped" ? CircleSlash : header === "completed" ? Check : undefined}
          still={!running}
          className={cn(shared.iconSm, header === "pending" && styles.stepsPending)}
        />
        <span className={styles.stepsSummary}>{summary}</span>
        {counts.failed > 0 && (
          <StatusLabel tone={header === "partial_failure" ? "warning" : "error"} className={cn("type-caption", shared.shrink, shared.tabular)}>
            {i18n.formatMessage(messages.countFailed, { count: counts.failed })}
          </StatusLabel>
        )}
        <span aria-hidden className={cn("type-caption", shared.shrink, shared.tabular)}>{counts.ended} / {counts.total}</span>
        <ChevronDown aria-hidden size={14} className={cn(styles.stepsChevron, !open && styles.stepsChevronClosed)} />
      </button>
      <div role="progressbar" aria-label={i18n.text(messages.label)}
        aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.ended} aria-valuetext={progressText}
        className={open ? shared.srOnly : styles.stepsProgressTrack}
        style={{ columnGap: `min(3px, ${25 / counts.total}%)` }}
        data-complete={counts.done === counts.total}>
        {!open && steps.map((step, index) => (
          <span key={index} data-status={step.status} className={styles.stepsSegment} />
        ))}
      </div>
    </div>
    <AnimatePresence initial={false}>
      {open && <motion.div key="steps-body" id={contentId} className={styles.stepsBody}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <LeavingInert>
          <ScrollArea type="auto" className={styles.stepsScroll} contentClassName={styles.stepsScrollContent} viewportClassName={styles.stepsScrollViewport}>
            <ol className={styles.stepsList}>
              {steps.map((step, index) => (
                <li key={index} className={styles.stepsRow}>
                  <span className={styles.stepIconWrap}>
                    {step.status === "done"
                      ? <StatusIcon tone="success" icon={Check} className={shared.iconSm} />
                      : <StepStatusIcon status={step.status} still={!running}
                          className={cn(shared.iconSm, step.status === "pending" && styles.stepsPending)} />}
                    <span className={shared.srOnly}>{i18n.text(messages[step.status])}</span>
                  </span>
                  <span className={cn(styles.stepTitle,
                    step.status === "in_progress" && styles.stepTitleActive,
                    (step.status === "pending" || step.status === "done") && shared.muted,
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
