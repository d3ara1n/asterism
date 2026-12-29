import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn, Button, Collapsible, CollapsibleContent, CollapsibleTrigger } from "@asterism-app/sdk/ui";
import { NoticeRipple } from "./NoticeRipple";
import type { BlockLine } from "./block-shell";
import styles from "./blocks.module.css";

/** Draws a rounded state line independently from the block's fill. */
export function BlockStateLine({ state, outset }: { state: BlockLine | "attention"; outset?: true }) {
  return <svg aria-hidden="true" data-state={state} data-outset={outset} className="block-state">
    <rect />
  </svg>;
}

/**
 * Shared shell for thinking, tools, and summaries: a tone block without a border, where lines appear only for state and focus.
 * The caller owns state, and outer padding does not shrink the clickable title area. Attention draws the ring-tone line while the
 * block waits for the user; it replaces no other line, since a block that waits is executing and carries none.
 */
export function Disclosure({ header, children, open, onOpenChange, expandable = true, contentClassName = styles.disclosureStack, line, tone, noticeAt, attention = false }: {
  header: ReactNode;
  children: ReactNode;
  open: boolean;
  onOpenChange(open: boolean): void;
  expandable?: boolean;
  contentClassName?: string;
  line?: BlockLine;
  tone?: "failed" | "warning";
  noticeAt?: number;
  attention?: boolean;
}) {
  return <Collapsible open={open && expandable} onOpenChange={onOpenChange} asChild>
    {/* Radix owns data-state on the collapsible root; the fill tone uses its own attribute. */}
    <div data-tone={tone}
      className={cn("surface-block", styles.disclosure, expandable && !tone && styles.disclosureInteractive)}>
      {line && <BlockStateLine state={line} />}
      {attention && <BlockStateLine state="attention" />}
      {noticeAt !== undefined && <NoticeRipple key={noticeAt} at={noticeAt} />}
      {expandable ? <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className={styles.disclosureTrigger}>
          {header}
          <ChevronDown aria-hidden="true" size={14} className={cn(styles.disclosureChevron, open && styles.disclosureChevronOpen)} />
        </Button>
      </CollapsibleTrigger> : <div className={styles.disclosureStaticHeader}>{header}</div>}
      {expandable && <CollapsibleContent className={cn(styles.disclosureContent, contentClassName)}>{children}</CollapsibleContent>}
    </div>
  </Collapsible>;
}
