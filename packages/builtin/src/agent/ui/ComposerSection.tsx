import { useId, type ReactNode } from "react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { ChevronDown } from "lucide-react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge, cn } from "@asterism-app/sdk/ui";
import { conversationTransition, immediateTransition } from "../conversation/motion";
import shared from "../../shared/shared.module.css";
import styles from "./agent-ui.module.css";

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
  return <section aria-label={titleText} className={styles.composerSection}>
    <div className={styles.composerSectionHeader}>
      {/* The toggle's hit area covers the row; actions are raised above it, the chevron sits below it. */}
      <button type="button" data-slot="composer-section-toggle" aria-expanded={open} aria-controls={open ? contentId : undefined}
        onClick={() => onOpenChange(!open)}
        className={styles.composerSectionToggle}>
        {icon && <span aria-hidden className={styles.composerSectionIcon}>{icon}</span>}
        <span className={cn("type-label", shared.truncate)}>{titleText}</span>
        {count !== undefined && <Badge variant="secondary" className={cn(styles.composerSectionCount, shared.tabular)}>
          <span>{i18n.formatNumber(count)}</span>
        </Badge>}
        {summaryText && <span className={cn("type-caption", styles.composerSectionSummary)}>{summaryText}</span>}
        {indicator}
      </button>
      {actions && <div className={styles.composerSectionActions}>{actions}</div>}
      <ChevronDown aria-hidden size={14} className={cn(styles.composerSectionChevron, !open && styles.composerSectionChevronClosed)} />
    </div>
    <AnimatePresence initial={false}>
      {open && <motion.div key="content" id={contentId} className={styles.composerSectionMotion}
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
  return <div className={shared.minW0} inert={!present}>{children}</div>;
}
