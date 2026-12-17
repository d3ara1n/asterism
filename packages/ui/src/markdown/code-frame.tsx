import { useI18n } from "@asterism-app/sdk/renderer";
import { Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { IconButton } from "../ui/icon-button";
import { markdownMessages } from "../messages/markdown";

/**
 * A small shell and sheet: the label, an optional status, and actions sit on a tint of the surrounding text color,
 * the content on a nested sheet. Status stays in the label row so the sheet holds only content.
 */
export function CodeFrame({ label, status, actions, children }: { label: string; status?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <div className="surface-tint my-4 rounded-lg p-1">
    <div className="flex items-center justify-between gap-2 py-0.5 pr-0.5 pl-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="min-w-0 truncate type-caption text-muted-foreground">{label}</span>
        {status}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
    <div className="overflow-hidden rounded-sm bg-card shadow-(--shadow-sheet)">{children}</div>
  </div>;
}

export function CopySourceButton({ code }: { code: string }) {
  const i18n = useI18n();
  const [copying, setCopying] = useState(false);
  const copy = async () => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(code);
      toast.success(i18n.text(markdownMessages.markdownCopied));
    } catch (error) {
      console.error("Code could not be copied.", error);
      toast.error(i18n.text(markdownMessages.markdownCopyFailed));
    } finally { setCopying(false); }
  };
  return <IconButton size="icon-xs" label={i18n.text(markdownMessages.markdownCopyCode)} disabled={copying} onClick={() => { void copy(); }}>
    <Copy />
  </IconButton>;
}
