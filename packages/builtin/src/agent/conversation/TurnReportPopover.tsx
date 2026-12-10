import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, LocateFixed } from "lucide-react";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { formatCount, HeaderExcerpt, headerExcerptText, TooltipHint, textClipped, Popover, PopoverContent, PopoverTrigger, ScrollArea, cn } from "@asterism-app/sdk/ui";
import shared from "../../shared/shared.module.css";
import styles from "./blocks.module.css";

type OpenReportItem = (resource: ResourceRef, location?: string, options?: { focus?: boolean }) => void;

/** Report types supply their own facts; the footer trigger, header, and scrolling surface stay aligned. */
export function TurnReportPopover({ title, count, total, summary, icon, triggerDetail, headerDetail, notice, children }: {
  title: string; count: string; total: number; summary: string; icon: ReactNode;
  triggerDetail?: ReactNode; headerDetail?: ReactNode; notice?: string;
  children(openItem: OpenReportItem): ReactNode;
}) {
  const navigation = useRendererResourceNavigation();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const openItem: OpenReportItem = (resource, location = "", options) => {
    const focus = options?.focus !== false;
    if (focus) setOpen(false);
    // The popover leaves with a foreground click, so the footer entry is the island's origin.
    void navigation.open(resource, location, { origin: trigger.current, focus });
  };
  return <Popover open={open} onOpenChange={setOpen}>
    <TooltipHint content={summary}>
      <PopoverTrigger asChild>
        <button ref={trigger} type="button" aria-label={summary}
          className={cn("type-caption", shared.tabular, styles.reportTrigger)}>
          {icon}<span>{formatCount(total)}</span>{triggerDetail}
        </button>
      </PopoverTrigger>
    </TooltipHint>
    <PopoverContent motionPreset="command" side="top" align="start" sideOffset={6} collisionPadding={8} aria-label={title}
      className={cn("nodrag nopan nokey", styles.reportPopover)}>
      <div className={styles.reportPopoverHeader}>
        <div className={styles.reportPopoverTitleRow}>
          <h4 className={styles.reportPopoverTitle}>{title}</h4>
          <span className={cn("type-caption", shared.shrink)}>{count}</span>{headerDetail}
        </div>
        {notice && <p className="type-caption">{notice}</p>}
      </div>
      <ScrollArea className={styles.reportScroll} viewportClassName={styles.reportScrollViewport}>
        <div className={styles.reportList}>{children(openItem)}</div>
      </ScrollArea>
    </PopoverContent>
  </Popover>;
}

/** A compact row with optional detail that yields space before its title and trailing facts. */
export function TurnReportRow({ icon, title, detail, detailLimit, iconLabel, trailing, onOpen, location }: {
  icon: ReactNode; title: string; detail?: string; detailLimit?: number; iconLabel?: string; trailing?: ReactNode;
  onOpen?: (options?: { focus?: boolean }) => void; location?: string;
}) {
  const content = <>
    <span className={styles.reportRowIcon} aria-hidden>{icon}</span>
    {iconLabel && <span className={shared.srOnly}>{iconLabel}</span>}
    <span className={styles.reportRowMain} translate="no">
      <span className={styles.reportRowTitle}>{title}</span>
      {detail && <span className={styles.reportRowDetail}>
        {detailLimit === undefined ? detail : <HeaderExcerpt text={detail} maxCharacters={detailLimit} />}
      </span>}
    </span>
    {trailing}
  </>;
  if (!onOpen) return <div className={styles.reportRow}>{content}<span aria-hidden className={shared.iconSm} /></div>;
  const Indicator = location ? ChevronRight : LocateFixed;
  const hint = detail && detailLimit !== undefined ? headerExcerptText(detail, detailLimit) : detail;
  return <TooltipHint content={hint ? `${title} · ${hint}` : title} showWhen={textClipped}>
    <button type="button" className={cn(styles.reportRow, styles.reportRowInteractive)}
      onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
      onAuxClick={event => {
        if (event.button !== 1) return;
        event.preventDefault();
        onOpen({ focus: false });
      }}
      onClick={event => {
        const focus = !(event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey);
        onOpen({ focus });
      }}>
      {content}
      <Indicator aria-hidden size={14} className={styles.reportRowIndicator} />
    </button>
  </TooltipHint>;
}
