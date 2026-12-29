import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { exitTransition, fadeTransition } from "./weave/motion";

type Offset = { x: number; y: number };

const page: Variants = {
  enter: ({ x, y }: Offset) => ({ x, y, opacity: 0 }),
  center: { x: 0, y: 0, opacity: 1, transition: fadeTransition },
  exit: ({ x, y }: Offset) => ({ x: -x, y: -y, opacity: 0, transition: exitTransition }),
};

/** Place in a positioned parent. Ordered siblings follow their horizontal selector; other views use a small lift. */
export function PageTransition({ view, order, className, children }: {
  view: string; order?: readonly string[]; className?: string; children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const index = order?.indexOf(view) ?? 0;
  const [move, setMove] = useState({ index, direction: 1 });
  if (index !== move.index) setMove({ index, direction: Math.sign(index - move.index) });
  const offset = order ? { x: move.direction * 8, y: 0 } : { x: 0, y: 6 };
  // The outgoing child keeps its old props, so presence supplies the new direction to its exit variant.
  return <AnimatePresence initial={false} mode="popLayout" custom={offset}>
    <motion.div key={view} className={className} custom={offset} variants={page}
      initial={reduced ? false : "enter"} animate="center" exit={reduced ? undefined : "exit"}>
      {children}
    </motion.div>
  </AnimatePresence>;
}
