import { useState, type ReactNode } from "react";
import { CircleSlash } from "lucide-react";
import { builtin } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererObject } from "@asterism-app/sdk/renderer";
import { ScrollArea, StatusIcon, StatusLabel, TooltipHint, cn } from "@asterism-app/sdk/ui";
import { stepsMessages as messages } from "../../messages/steps";
import { ComposerHud } from "../conversation/ComposerHud";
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
  const state = retained.get(disclosureKey, () => ({ open: false }));
  const [open, setOpen] = useState(() => state.open);
  const toggle = () => {
    const next = !open;
    state.open = next;
    setOpen(next);
  };
  return <ComposerHud label={i18n.text(messages.label)} visible={!!steps?.length} open={open} onToggle={toggle}
    header={steps?.length ? <StepsHeader steps={steps} running={running} open={open} /> : null}>
    <ScrollArea type="auto" className={styles.stepsScroll} contentClassName={styles.stepsScrollContent} viewportClassName={styles.stepsScrollViewport}>
      <ol className={styles.stepsList}>
        {steps?.map((step, index) => (
          <li key={index} className={styles.stepsRow}>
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
  </ComposerHud>;
}

function StepsHeader({ steps, running, open }: {
  steps: readonly AgentStep[]; running: boolean; open: boolean;
}) {
  const i18n = useI18n();
  const { counts, header, headerTone } = summarizeStepsHud(steps);
  const current = steps.find(step => step.status === "in_progress");
  const progressText = i18n.formatMessage(messages.endedProgress, { ended: counts.ended, total: counts.total });

  let summary: ReactNode;
  if (open) {
    summary = <span className={cn("type-label", shared.truncate)}>{i18n.text(messages.label)}</span>;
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

  return <>
    <StatusIcon
      tone={headerTone}
      icon={header === "skipped" ? CircleSlash : undefined}
      still={header !== "in_progress" || !running}
      className={shared.iconSm}
    />
    <span className={styles.hudSummary}>{summary}</span>
    {counts.failed > 0 && (
      <StatusLabel tone={header === "partial_failure" ? "warning" : "error"} className={cn("type-caption", shared.shrink, shared.tabular)}>
        {i18n.formatMessage(messages.countFailed, { count: counts.failed })}
      </StatusLabel>
    )}
    <span aria-hidden className={styles.stepsMeter} style={{ columnGap: `min(2px, ${25 / counts.total}%)` }}>
      {steps.map((step, index) => (
        <span key={index} data-status={step.status} className={styles.stepsSegment} />
      ))}
    </span>
    <span aria-hidden className={cn("type-caption", shared.shrink, shared.tabular)}>{counts.ended}/{counts.total}</span>
    <span className={shared.srOnly}>{progressText}</span>
  </>;
}
