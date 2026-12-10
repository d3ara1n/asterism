import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { conversationTransition, immediateTransition } from "./motion";
import styles from "./timeline.module.css";

/** Block header icon slot; a new `swapKey` crossfades the icon in place, and remounts show the current icon without replaying. */
export function IconSwap({ swapKey, children }: { swapKey: string; children: ReactNode }) {
  const reducedMotion = useReducedMotion() === true;
  return <span className={styles.iconSwap} aria-hidden="true">
    <AnimatePresence initial={false}>
      <motion.span key={swapKey} className={styles.iconSwapItem}
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.7 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        {children}
      </motion.span>
    </AnimatePresence>
  </span>;
}
