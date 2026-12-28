import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, cn } from "@asterism-app/sdk/ui";
import { ArrowDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import type { ReactNode } from "react";
import { conversationMessages } from "../../messages/conversation";
import type { ExecutionIndicator } from "../../settings/contract";
import { conversationTransition, immediateTransition } from "./motion";
import styles from "./execution-light.module.css";

/** The settings sample uses the same surface without a second control inside its radio label. */
export function LatestOutput({ onClick, children }: { onClick?: () => void; children?: ReactNode }) {
  const i18n = useI18n();
  const Tag = onClick ? "button" : "span";
  return <div className={cn("surface-floating", styles.latest)}>
    <Button variant="ghost" size="sm" asChild>
      <Tag onClick={onClick}><ArrowDown />{i18n.formatMessage(conversationMessages.latestOutput)}</Tag>
    </Button>
    {children}
  </div>;
}

/** Normalized path lengths keep the trail together across button sizes and languages. */
export function ExecutionLight({ kind }: { kind: ExecutionIndicator }) {
  if (kind === "orbit") return <svg aria-hidden className={styles.orbit}>
    <rect pathLength="100" strokeDasharray="26 74" opacity=".14" />
    <rect pathLength="100" strokeDasharray="19 81" opacity=".22" style={{ animationDelay: "-0.21s" }} />
    <rect pathLength="100" strokeDasharray="12 88" opacity=".35" style={{ animationDelay: "-0.42s" }} />
    <rect pathLength="100" strokeDasharray="5 95" opacity=".65" style={{ animationDelay: "-0.63s" }} />
  </svg>;
  return <span aria-hidden className={styles[kind]} />;
}

/** As the row leaves, the composer trace grows from the orb's side; button lights fade in without resizing. */
export function LiveExecutionLight({ kind, running, visible }: {
  kind: ExecutionIndicator; running: boolean; visible: MotionValue<number>;
}) {
  const reducedMotion = useReducedMotion();
  const opacity = useTransform(visible, [0, 0.6], [1, 0]);
  const scaleX = useTransform(visible, [0, 1], [1, 0.08]);
  return <AnimatePresence>
    {running && <motion.span key="execution" aria-hidden className={styles.layer}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={reducedMotion ? immediateTransition : conversationTransition}>
      <motion.span className={styles.layer} style={kind === "composer" && !reducedMotion ? { opacity, scaleX, originX: 0 } : { opacity }}>
        <ExecutionLight kind={kind} />
      </motion.span>
    </motion.span>}
  </AnimatePresence>;
}
