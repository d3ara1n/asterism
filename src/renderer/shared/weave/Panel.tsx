import type { ReactElement, ReactNode, Ref } from "react";
import { X } from "lucide-react";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { TooltipHint, textClipped } from "@asterism-app/ui/tooltip-hint";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { cn } from "@asterism-app/ui/utils";
import { useI18n } from "../i18n";

export interface PanelProps {
  title: string;
  description?: string;
  source?: ReactNode;
  action?: ReactNode;
  toolbar?: ReactNode;
  tools?: ReactNode;
  /** The container can attach its menu to the header without claiming the panel content. */
  renderHeader?: (header: ReactElement) => ReactNode;
  compact?: boolean;
  contentRef?: Ref<HTMLDivElement>;
  layout?: "padded" | "fill";
  onClose: () => void;
  children: ReactNode;
}

/** Shared panel presentation: header and toolbar on the shell, content on an inset sheet. Its owner supplies closing and any container-specific tools. */
export function Panel({ title, description, source, action, toolbar, tools, renderHeader, compact, contentRef, layout = "padded", onClose, children }: PanelProps) {
  const i18n = useI18n();
  const wrapHeader = renderHeader ?? ((header: ReactElement) => header);
  return <div className="panel">
    {wrapHeader(<header className="panel-header surface-header">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        {source && <span className="flex min-w-0 shrink-[2]">{source}</span>}
        {source && <span aria-hidden="true" className="h-3.5 w-px shrink-0 self-center bg-border" />}
        <TooltipHint content={title} showWhen={textClipped}>
          <h2 className="type-section min-w-0 truncate">{title}</h2>
        </TooltipHint>
        {description && <TooltipHint content={description} showWhen={textClipped}>
          <p className="type-caption min-w-0 flex-1 truncate">{description}</p>
        </TooltipHint>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {action}
        {tools}
        <IconButton label={i18n.formatMessage(commonMessages.close)} onClick={onClose}><X /></IconButton>
      </div>
    </header>)}
    {toolbar && <div className="panel-toolbar">{toolbar}</div>}
    <div className="panel-sheet">
      {layout === "fill"
        ? <div ref={contentRef} data-layout="fill" className="panel-content">{children}</div>
        : <ScrollArea className="min-h-0 flex-1 basis-0" viewportRef={contentRef}
            contentClassName={cn("panel-content", compact && "px-2 py-2")}>
            {children}
          </ScrollArea>}
    </div>
  </div>;
}
