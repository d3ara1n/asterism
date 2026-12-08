import { useRef, useState } from "react";
import { ChevronDown, LayoutDashboard, LayoutGrid } from "lucide-react";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Button } from "@asterism-app/ui/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { workbenchMessages } from "../../messages/workbench";
import { useI18n } from "../../shared/i18n";
import type { WorkbenchCanvas } from "./canvas";

/** True when responsive titlebar styles hide the control's `.toolbar-label` text. */
export function toolbarLabelHidden(element: HTMLElement): boolean {
  const label = element.querySelector<HTMLElement>(".toolbar-label");
  return label !== null && getComputedStyle(label).display === "none";
}

/** Separate layout category in the titlebar; operation state belongs only to this entry. */
export function LayoutMenu({ canvas, disabled }: { canvas: () => WorkbenchCanvas | null; disabled: boolean }) {
  const i18n = useI18n();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const arrange = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try { await canvas()?.arrange(); }
    finally { pending.current = false; setBusy(false); }
  };
  const label = i18n.formatMessage(workbenchMessages.layout);
  return <DropdownMenu modal={false}><TooltipHint content={label} showWhen={toolbarLabelHidden}><DropdownMenuTrigger asChild>
    <Button variant="ghost" size="sm" disabled={disabled} aria-label={label}>
      <LayoutDashboard /><span className="toolbar-label">{label}</span><ChevronDown className="text-muted-foreground" />
    </Button>
  </DropdownMenuTrigger></TooltipHint><DropdownMenuContent align="end">
    <DropdownMenuItem disabled={busy || disabled} onSelect={() => { void arrange(); }}>
      <LayoutGrid />{i18n.formatMessage(busy ? workbenchMessages.arranging : workbenchMessages.arrange)}
    </DropdownMenuItem>
  </DropdownMenuContent></DropdownMenu>;
}
