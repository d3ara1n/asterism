import type { ComponentProps } from "react";
import { cn } from "@asterism-app/sdk/ui";
import styles from "./timeline.module.css";

/**
 * Closed draws one rule; open splits it into two rules cast as shadows of a transparent line.
 * Hover always widens the gap by the same step regardless of state, so opening keeps widening and closing keeps narrowing under the pointer.
 * Zero-offset shadows are clipped by the border box, leaving only the center rule visible.
 */
/** A full-width rule interrupted by its label; interaction feedback stays on the rule and label instead of a filled surface. */
export function ConversationSeam({ open = false, className, children, ...props }: ComponentProps<"button"> & { open?: boolean }) {
  const line = cn(styles.seamLine, open ? styles.seamLineOpen : styles.seamLineClosed);
  return <button type="button" {...props} className={cn(styles.seamButton, className)}>
    <span aria-hidden="true" className={line} />
    <span className={styles.seamLabel}>
      {children}
    </span>
    <span aria-hidden="true" className={line} />
  </button>;
}
