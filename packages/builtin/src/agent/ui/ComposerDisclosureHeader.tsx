import type { MouseEventHandler, ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge } from "@asterism-app/ui/ui/badge";
import { cn } from "@asterism-app/ui/utils";

/** The compact disclosure row shared by drafts and composer contributions. */
export function ComposerDisclosureHeader({ title, icon, count, summary, indicator, open, contentId, onClick }: {
  title: UiText; icon?: ReactNode; count?: number; summary?: UiText; indicator?: ReactNode;
  open: boolean; contentId: string; onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  const i18n = useI18n();
  const titleText = i18n.text(title);
  const summaryText = summary === undefined ? "" : i18n.text(summary);
  return <button type="button" aria-expanded={open} aria-controls={contentId} onClick={onClick}
    className="flex w-full min-w-0 items-center gap-2 rounded-sm py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
    {icon && <span aria-hidden className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-full">{icon}</span>}
    <span className="type-label min-w-0 truncate">{titleText}</span>
    {count !== undefined && <Badge variant="secondary" className="h-4 min-w-4 shrink-0 px-1 tabular-nums">{i18n.formatNumber(count)}</Badge>}
    {summaryText && <span className="type-caption min-w-0 flex-1 truncate text-start">{summaryText}</span>}
    {indicator}
    <ChevronDown aria-hidden className={cn(
      "ms-auto size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
      !open && "rotate-180",
    )} />
  </button>;
}
