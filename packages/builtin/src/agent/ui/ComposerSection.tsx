import { useId, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge } from "@asterism-app/ui/ui/badge";
import { cn } from "@asterism-app/ui/utils";
import { conversationTransition, immediateTransition } from "../conversation/motion";

/**
 * One folding section inside the composer tray, shared by drafts and plugin panels. The header row stays visible; the body
 * mounts while open and folds its height toward the header. The whole row toggles except for the actions, which sit above
 * the toggle's hit area.
 */
export function ComposerSection({ title, icon, count, summary, indicator, actions, open, onOpenChange, children }: {
  title: UiText; icon?: ReactNode; count?: number; summary?: UiText;
  /** Non-interactive state mark after the summary. */
  indicator?: ReactNode;
  actions?: ReactNode;
  open: boolean; onOpenChange(open: boolean): void; children: ReactNode;
}) {
  const i18n = useI18n();
  const reducedMotion = useReducedMotion() === true;
  const contentId = useId();
  const titleText = i18n.text(title);
  const summaryText = summary === undefined ? "" : i18n.text(summary);
  return <section aria-label={titleText} className="min-w-0 px-2 pb-1">
    <div className="relative flex min-w-0 items-center gap-2 rounded-sm has-[[data-slot=composer-section-toggle]:focus-visible]:ring-2 has-[[data-slot=composer-section-toggle]:focus-visible]:ring-ring">
      {/* The toggle's hit area covers the row; actions are raised above it, the chevron sits below it. */}
      <button type="button" data-slot="composer-section-toggle" aria-expanded={open} aria-controls={open ? contentId : undefined}
        onClick={() => onOpenChange(!open)}
        className="flex min-w-0 flex-1 items-center gap-2 py-1.5 outline-none before:absolute before:inset-0 before:rounded-sm before:content-['']">
        {icon && <span aria-hidden className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-full">{icon}</span>}
        <span className="type-label min-w-0 truncate">{titleText}</span>
        {count !== undefined && <Badge variant="secondary" className="h-4 min-w-4 shrink-0 px-1 tabular-nums">{i18n.formatNumber(count)}</Badge>}
        {summaryText && <span className="type-caption min-w-0 flex-1 truncate text-start">{summaryText}</span>}
        {indicator}
      </button>
      {actions && <div className="relative z-10 flex shrink-0 items-center gap-0.5">{actions}</div>}
      <ChevronDown aria-hidden className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
        !open && "rotate-180",
      )} />
    </div>
    <AnimatePresence initial={false}>
      {open && <motion.div key="content" id={contentId} className="min-w-0 overflow-hidden"
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reducedMotion ? immediateTransition : conversationTransition}>
        <LeavingInert>{children}</LeavingInert>
      </motion.div>}
    </AnimatePresence>
  </section>;
}

/** A folding body finishes its exit without accepting clicks or focus. */
function LeavingInert({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return <div className="min-w-0" inert={!present}>{children}</div>;
}
