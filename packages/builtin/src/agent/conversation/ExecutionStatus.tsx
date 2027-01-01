import { useCardPresentationActive, useI18n } from "@asterism-app/sdk/renderer";
import { Orb, type OrbState, cn, useVisibleClock } from "@asterism-app/sdk/ui";
import { AnimatePresence, motion, useReducedMotion, type MotionValue } from "motion/react";
import { useEffect, useRef, type RefObject } from "react";
import { conversationMessages } from "../../messages/conversation";
import type { AgentActivity, MaintenanceOperation } from "../feedback";
import { formatElapsedTime } from "./elapsed-time";
import { executionPhase, type ExecutionPhase } from "./execution-phase";
import { conversationTransition, immediateTransition } from "./motion";
import shared from "../../shared/shared.module.css";
import blocks from "./blocks.module.css";
import styles from "./timeline.module.css";

const visibilitySteps = Array.from({ length: 21 }, (_, index) => index / 20);
const orbSize = 16;
const orbStates: Record<ExecutionPhase["kind"], OrbState> = { working: "working", pruning: "compacting", compacting: "compacting", retrying: "retrying", waiting: "waiting" };

/**
 * The execution status at the end of the conversation: an orb whose motion names the phase, the phase text and the elapsed
 * time. The share of the row inside the viewport drives the handoff to the selected execution light.
 */
export function ExecutionStatus({ activity, maintenance, workingLabel, startedAt, viewport, visible }: {
  activity: AgentActivity | null; maintenance: MaintenanceOperation | undefined; startedAt: number | null;
  workingLabel: string; viewport: RefObject<HTMLElement | null>; visible: MotionValue<number>;
}) {
  const i18n = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const resumeAt = activity?.resumeAt ?? null;
  const presenting = useCardPresentationActive();
  const now = useVisibleClock(resumeAt === null ? 1000 : 250, presenting && (startedAt !== null || resumeAt !== null));
  useEffect(() => {
    const element = row.current;
    const root = viewport.current;
    if (!presenting || !element || !root) return;
    const observer = new IntersectionObserver(entries => {
      const latest = entries.at(-1);
      if (latest) visible.set(latest.intersectionRatio);
    }, { root, threshold: visibilitySteps });
    observer.observe(element);
    return () => observer.disconnect();
  }, [presenting, viewport, visible]);
  const phase = executionPhase(activity, maintenance, now);
  const duration = formatElapsedTime(startedAt, now);
  const label = phase.kind === "pruning" ? i18n.text(conversationMessages.pruning)
    : phase.kind === "compacting" ? i18n.text(conversationMessages.compacting)
    : phase.kind === "working" ? workingLabel
    : phase.kind === "waiting" ? i18n.formatMessage(conversationMessages.retryWaiting, { attempt: phase.attempt, max: phase.max, seconds: phase.seconds })
    : i18n.formatMessage(conversationMessages.retrying, { attempt: phase.attempt, max: phase.max });
  return <motion.div ref={row} style={{ opacity: visible }} className={cn("type-caption", blocks.executionStatus)}>
    <PhaseOrb phase={phase.kind} />
    <span role="status" className={shared.truncate}>{label}</span>
    {duration && <span role="timer" aria-live="off" aria-label={i18n.formatMessage(conversationMessages.elapsed, { duration })}
      className={cn(shared.shrink, shared.tabular)}>{duration}</span>}
  </motion.div>;
}

/** The orb remounts its drawing for each state, so successive phases cross-fade in one fixed slot. */
function PhaseOrb({ phase }: { phase: ExecutionPhase["kind"] }) {
  const presenting = useCardPresentationActive();
  const reducedMotion = useReducedMotion() === true;
  return <span aria-hidden className={styles.phaseOrbSlot}>
    <AnimatePresence initial={false}>
      <motion.span key={phase} className={cn(styles.phaseOrbLayer, phase === "retrying" || phase === "waiting" ? shared.warning : shared.primaryText)}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <Orb paused={!presenting} state={orbStates[phase]} size={orbSize} className={styles.phaseOrb} />
      </motion.span>
    </AnimatePresence>
  </span>;
}
