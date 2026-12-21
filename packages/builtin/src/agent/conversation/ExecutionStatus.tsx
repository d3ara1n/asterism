import { useI18n } from "@asterism-app/sdk/renderer";
import { Orb, type OrbState, cn } from "@asterism-app/sdk/ui";
import { AnimatePresence, motion, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { conversationMessages } from "../../messages/conversation";
import type { AgentActivity, MaintenanceOperation } from "../feedback";
import { formatElapsedTime } from "./elapsed-time";
import { executionPhase, type ExecutionPhase } from "./execution-phase";
import { conversationTransition, immediateTransition } from "./motion";
import "./execution.css";
import shared from "../../shared/shared.module.css";
import blocks from "./blocks.module.css";
import styles from "./timeline.module.css";

const visibilitySteps = Array.from({ length: 21 }, (_, index) => index / 20);
const orbSize = 16;
const orbStates: Record<ExecutionPhase["kind"], OrbState> = { working: "working", pruning: "compacting", compacting: "compacting", retrying: "retrying", waiting: "waiting" };

/**
 * The execution status at the end of the conversation: an orb whose motion names the phase, the phase text and the elapsed
 * time. `visible` receives the share of the row inside the scroll viewport. The composer edge light reads it, so the row
 * folds into the composer edge as it scrolls out under the tray and unfolds again on the way back.
 */
export function ExecutionStatus({ activity, maintenance, startedAt, viewport, visible }: {
  activity: AgentActivity | null; maintenance: MaintenanceOperation | undefined; startedAt: number | null;
  viewport: RefObject<HTMLElement | null>; visible: MotionValue<number>;
}) {
  const i18n = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now);
  const resumeAt = activity?.resumeAt ?? null;
  useEffect(() => {
    const element = row.current;
    const root = viewport.current;
    if (!element || !root) return;
    const observer = new IntersectionObserver(entries => {
      const latest = entries.at(-1);
      if (latest) visible.set(latest.intersectionRatio);
    }, { root, threshold: visibilitySteps });
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewport, visible]);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), resumeAt === null ? 1000 : 250);
    return () => clearInterval(timer);
  }, [resumeAt, startedAt]);
  const phase = executionPhase(activity, maintenance, now);
  const duration = formatElapsedTime(startedAt, now);
  const label = phase.kind === "pruning" ? i18n.text(conversationMessages.pruning)
    : phase.kind === "compacting" ? i18n.text(conversationMessages.compacting)
    : phase.kind === "working" ? i18n.formatMessage(conversationMessages.workingHint)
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
  const reducedMotion = useReducedMotion() === true;
  return <span aria-hidden className={styles.phaseOrbSlot}>
    <AnimatePresence initial={false}>
      <motion.span key={phase} className={cn(styles.phaseOrbLayer, phase === "retrying" || phase === "waiting" ? shared.warning : shared.primaryText)}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <Orb state={orbStates[phase]} size={orbSize} className={styles.phaseOrb} />
      </motion.span>
    </AnimatePresence>
  </span>;
}

/**
 * A light travelling along the composer tray's top edge, standing in for the execution status while that row is out of view.
 * It grows from the left, where the orb sits, as the row leaves, so only one of the two moves at a time.
 */
export function ExecutionEdge({ running, visible }: { running: boolean; visible: MotionValue<number> }) {
  const reducedMotion = useReducedMotion() === true;
  const opacity = useTransform(visible, [0, 0.6], [1, 0]);
  const scaleX = useTransform(visible, [0, 1], [1, 0.08]);
  return <AnimatePresence>
    {running && <motion.span key="execution" aria-hidden className={styles.executionEdge}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={reducedMotion ? immediateTransition : conversationTransition}>
      <motion.span className="execution-trace" style={{ opacity, scaleX, originX: 0 }} />
    </motion.span>}
  </AnimatePresence>;
}
