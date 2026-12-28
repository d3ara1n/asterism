import { CircleSlash, ListChecks } from "lucide-react";
import { toolRenderer, useI18n, type ToolResultRenderProps } from "@asterism-app/sdk/renderer";
import { ToolHeader, ToolScrollArea, StatusIcon, StatusLabel, cn } from "@asterism-app/sdk/ui";
import { stepsMessages as messages } from "../../messages/steps";
import { UpdateStepsResult, countSteps, type StepStatus, type UpdateStepsData } from "./contract";
import { formatStepSummary } from "./format";
import shared from "../../shared/shared.module.css";
import styles from "../agent.module.css";

type ResultProps = ToolResultRenderProps<UpdateStepsData>;

/** Shared semantic step status icon. Static views pass still=true; live HUD animates in_progress only while running. */
export function StepStatusIcon({ status, still = true, className = shared.iconSm }: {
  status: StepStatus; still?: boolean; className?: string;
}) {
  if (status === "done") return <StatusIcon tone="success" still className={className} />;
  if (status === "in_progress") return <StatusIcon tone="progress" still={still} className={className} />;
  if (status === "failed") return <StatusIcon tone="error" still className={className} />;
  if (status === "skipped") return <StatusIcon tone="neutral" icon={CircleSlash} still className={className} />;
  return <StatusIcon tone="neutral" still className={className} />;
}

function Header({ result }: ResultProps) {
  const i18n = useI18n();
  const steps = result.data?.steps;
  const label = i18n.text(messages.update);
  if (!steps) return <ToolHeader label={label} />;
  if (steps.length === 0) return <ToolHeader label={label} summary={i18n.text(messages.cleared)} />;

  const counts = countSteps(steps);
  const { title, more } = formatStepSummary(i18n, steps, counts);
  const parts: string[] = [];
  if (counts.done) parts.push(i18n.formatMessage(messages.countDone, { count: counts.done }));
  if (counts.inProgress) parts.push(i18n.formatMessage(messages.countInProgress, { count: counts.inProgress }));
  if (counts.pending) parts.push(i18n.formatMessage(messages.countPending, { count: counts.pending }));
  if (counts.skipped) parts.push(i18n.formatMessage(messages.countSkipped, { count: counts.skipped }));
  if (counts.failed) parts.push(i18n.formatMessage(messages.countFailed, { count: counts.failed }));
  return <ToolHeader label={label} summary={more ? `${title} ${more}` : title} meta={parts.join(" · ")} />;
}

/** Point-in-time snapshot of the steps submitted by this call; icons stay still and rows have no interactive affordances. */
function Body({ result }: ResultProps) {
  const i18n = useI18n();
  const steps = result.data?.steps;
  if (!steps || steps.length === 0) return null;
  return <ToolScrollArea className={styles.stepsSnapshotScroll}>
    <ol className={styles.stepsSnapshotList}>
      {steps.map((step, index) => (
        <li key={index} className={styles.stepsSnapshotRow}>
          <span className={styles.stepIconWrap}>
            <StepStatusIcon status={step.status} still />
          </span>
          <span className={cn(styles.stepTitle,
            step.status === "skipped" && styles.stepTitleSkipped,
            step.status === "done" && shared.muted,
            step.status === "failed" && shared.destructive)}>
            {step.title}
          </span>
          <span className={cn("type-caption", shared.shrink)}>
            {step.status === "failed"
              ? <StatusLabel tone="error">{i18n.text(messages.failed)}</StatusLabel>
              : i18n.text(messages[step.status])}
          </span>
        </li>
      ))}
    </ol>
  </ToolScrollArea>;
}

export const updateStepsToolRenderer = toolRenderer(UpdateStepsResult, {
  label: messages.update,
  icon: <ListChecks size={14} />,
  result: {
    headerRenderer: Header,
    bodyRenderer: Body,
    hasBody: ({ result }) => (result.data?.steps.length ?? 0) > 0,
  },
});
