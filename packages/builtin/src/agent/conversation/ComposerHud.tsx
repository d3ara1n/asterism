import { useId, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { cn } from "@asterism-app/sdk/ui";
import { conversationTransition, immediateTransition } from "./motion";
import shared from "../../shared/shared.module.css";
import styles from "../agent.module.css";

/** Upper tabs are inset from the tab below. Absent tabs produce no layout box. */
export function ComposerHudStack({ children }: { children: ReactNode }) {
  return <div className={styles.hudStack}>{children}</div>;
}

function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div className={shared.minW0} inert={!present}>{children}</div>;
}

export function ComposerHud({ visible, label, open, onToggle, header, children }: {
  visible: boolean; label: string; open: boolean; onToggle(): void; header: ReactNode; children: ReactNode;
}) {
  const contentId = useId();
  const reduced = useReducedMotion();
  const transition = reduced ? immediateTransition : conversationTransition;
  const collapsed = { height: 0, opacity: 0 };
  const expanded = { height: "auto", opacity: 1 };
  return <AnimatePresence initial={false}>
    {visible && <motion.section key="hud" aria-label={label} className={styles.hudMotion}
      initial={reduced ? false : collapsed} animate={expanded} exit={collapsed} transition={transition}>
      <LeavingInert>
        <div className={styles.hudCard}>
          <div className={styles.hudHeader}>
            <button type="button" aria-expanded={open} aria-controls={open ? contentId : undefined}
              onClick={onToggle} className={styles.hudToggle}>
              {header}
              <ChevronDown aria-hidden size={14} className={cn(styles.hudChevron, !open && styles.hudChevronClosed)} />
            </button>
          </div>
          <AnimatePresence initial={false}>
            {open && <motion.div key="body" id={contentId} className={styles.hudBody}
              initial={collapsed} animate={expanded} exit={collapsed} transition={transition}>
              <LeavingInert>{children}</LeavingInert>
            </motion.div>}
          </AnimatePresence>
        </div>
      </LeavingInert>
    </motion.section>}
  </AnimatePresence>;
}
