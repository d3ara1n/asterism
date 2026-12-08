import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, LocateFixed } from "lucide-react";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { formatCount } from "@asterism-app/ui/format-count";
import { HeaderExcerpt, headerExcerptText } from "@asterism-app/ui/header-excerpt";
import { TooltipHint, textClipped } from "@asterism-app/ui/tooltip-hint";
import { Popover, PopoverContent, PopoverTrigger } from "@asterism-app/ui/ui/popover";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { cn } from "@asterism-app/ui/utils";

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
          className="type-caption inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 tabular-nums outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-accent-foreground [&>svg]:size-3.5">
          {icon}<span>{formatCount(total)}</span>{triggerDetail}
        </button>
      </PopoverTrigger>
    </TooltipHint>
    <PopoverContent motionPreset="command" side="top" align="start" sideOffset={6} collisionPadding={8} aria-label={title}
      className="nodrag nopan nokey flex w-96 max-w-(--radix-popover-content-available-width) flex-col overflow-hidden p-0">
      <div className="shrink-0 border-b px-3 py-2.5">
        <div className="flex items-baseline gap-2">
          <h4 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h4>
          <span className="type-caption shrink-0">{count}</span>{headerDetail}
        </div>
        {notice && <p className="type-caption">{notice}</p>}
      </div>
      <ScrollArea className="min-h-0" viewportClassName="max-h-[min(24rem,calc(var(--radix-popover-content-available-height)-4rem))] overscroll-contain">
        <div className="flex flex-col gap-1 p-1">{children(openItem)}</div>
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
    <span className="flex shrink-0 [&_svg]:size-3.5" aria-hidden>{icon}</span>
    {iconLabel && <span className="sr-only">{iconLabel}</span>}
    <span className="flex min-w-0 flex-1 items-baseline gap-1.5" translate="no">
      <span className="shrink truncate">{title}</span>
      {detail && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {detailLimit === undefined ? detail : <HeaderExcerpt text={detail} maxCharacters={detailLimit} />}
      </span>}
    </span>
    {trailing}
  </>;
  const row = "flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm";
  if (!onOpen) return <div className={row}>{content}<span aria-hidden className="size-3.5 shrink-0" /></div>;
  const Indicator = location ? ChevronRight : LocateFixed;
  const hint = detail && detailLimit !== undefined ? headerExcerptText(detail, detailLimit) : detail;
  return <TooltipHint content={hint ? `${title} · ${hint}` : title} showWhen={textClipped}>
    <button type="button" className={cn(row, "group/report outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground")}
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
      <Indicator aria-hidden className="size-3.5 shrink-0 text-muted-foreground group-hover/report:text-foreground" />
    </button>
  </TooltipHint>;
}
