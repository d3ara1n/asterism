import { useContext, useEffect, useLayoutEffect, type ReactNode } from "react";
import { AnimatePresence, PresenceContext, useAnimate, usePresence, useReducedMotion } from "motion/react";
import { exitTransition, fadeTransition } from "./weave/motion";

/** Fields that come and go with a form choice. Children present on first render appear without motion. */
export function FoldPresence({ children }: { children: ReactNode }) {
  return <AnimatePresence initial={false}>{children}</AnimatePresence>;
}

/**
 * The spacing beside a folding element: its own margin on the side that has a neighbour, plus the parent's row gap there.
 * Folding the margin to minus the gap closes both, so the surrounding spacing ends where it would be without the element.
 * An only child has no gap to close.
 */
function spacing(element: HTMLElement): { side: "marginTop" | "marginBottom"; open: string; folded: number } {
  const side = element.previousElementSibling ? "marginTop" : "marginBottom";
  if (!element.previousElementSibling && !element.nextElementSibling) return { side, open: getComputedStyle(element)[side], folded: 0 };
  const gap = element.parentElement ? Number.parseFloat(getComputedStyle(element.parentElement).rowGap) || 0 : 0;
  return { side, open: getComputedStyle(element)[side], folded: -gap };
}

/**
 * A keyed child of FoldPresence that folds its height and spacing when it enters or leaves.
 * Arriving content fades in on the shared timing; leaving content clears on the shorter exit timing and takes no input.
 */
export function Fold({ children }: { children: ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [present, safeToRemove] = usePresence();
  const initial = useContext(PresenceContext)?.initial;
  const reducedMotion = useReducedMotion() === true;

  useLayoutEffect(() => {
    const element = scope.current;
    if (initial === false || reducedMotion || !element) return;
    const { side, open, folded } = spacing(element);
    element.style.overflow = "clip";
    const controls = animate(element, { height: [0, element.offsetHeight], opacity: [0, 1], [side]: [folded, open] }, fadeTransition);
    void controls.then(() => { for (const property of ["height", "overflow", "margin-top", "margin-bottom"]) element.style.removeProperty(property); });
    return () => controls.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the entrance runs once on mount

  useEffect(() => {
    if (present) return;
    const element = scope.current;
    if (reducedMotion || !element) { safeToRemove(); return; }
    const { side, folded } = spacing(element);
    element.style.overflow = "clip";
    void animate(element, { height: 0, opacity: 0, [side]: folded }, { ...fadeTransition, opacity: exitTransition }).then(safeToRemove);
  }, [present]); // eslint-disable-line react-hooks/exhaustive-deps -- the exit runs once when presence ends

  return <div ref={scope} data-slot="fold" inert={!present || undefined}>{children}</div>;
}
