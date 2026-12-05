import { CircleSlash, ListChecks } from "lucide-react";
import { toolRenderer, useI18n, type ToolResultRenderProps } from "@asterism-app/sdk/renderer";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ToolScrollArea } from "@asterism-app/ui/tool-content";
import { StatusIcon, StatusLabel } from "@asterism-app/ui/ui/status";
import { cn } from "@asterism-app/ui/utils";
import { stepsMessages as messages } from "../../messages/steps";
import { UpdateStepsResult, countSteps, type StepStatus, type UpdateStepsData } from "./contract";

type ResultProps = ToolResultRenderProps<UpdateStepsData>;

/** Shared semantic step status icon. Static views pass still=true; live HUD animates in_progress only while running. */
export function StepStatusIcon({ status, still = true, className = "size-3.5 shrink-0" }: {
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
  let summary: string | undefined;
  if (steps) {
    if (steps.length === 0) {
      summary = i18n.text(messages.cleared);
    } else {
      const counts = countSteps(steps);
      const parts: string[] = [];
      if (counts.done) parts.push(i18n.formatMessage(messages.countDone, { count: counts.done }));
      if (counts.inProgress) parts.push(i18n.formatMessage(messages.countInProgress, { count: counts.inProgress }));
      if (counts.pending) parts.push(i18n.formatMessage(messages.countPending, { count: counts.pending }));
      if (counts.skipped) parts.push(i18n.formatMessage(messages.countSkipped, { count: counts.skipped }));
      if (counts.failed) parts.push(i18n.formatMessage(messages.countFailed, { count: counts.failed }));
      summary = parts.join(" · ");
    }
  }
  return <ToolHeader label={i18n.text(messages.update)} summary={summary} />;
}

/** Point-in-time snapshot of the steps submitted by this call; icons stay still and rows have no interactive affordances. */
function Body({ result }: ResultProps) {
  const i18n = useI18n();
  const steps = result.data?.steps;
  if (!steps || steps.length === 0) return null;
  return <ToolScrollArea className="select-text">
    <ol className="divide-y divide-border/50">
      {steps.map((step, index) => (
        <li key={index} className="flex items-start gap-2 py-1.5 first:pt-0 last:pb-0">
          <span className="mt-0.5 inline-flex shrink-0 items-center">
            <StepStatusIcon status={step.status} still className="size-3.5" />
          </span>
          <span className={cn("min-w-0 flex-1 break-words text-xs leading-relaxed",
            step.status === "skipped" && "text-muted-foreground line-through",
            step.status === "done" && "text-muted-foreground",
            step.status === "failed" && "text-destructive")}>
            {step.title}
          </span>
          <span className="type-caption shrink-0">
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
  icon: <ListChecks className="size-3.5" />,
  result: {
    headerRenderer: Header,
    bodyRenderer: Body,
    hasBody: ({ result }) => (result.data?.steps.length ?? 0) > 0,
  },
});
