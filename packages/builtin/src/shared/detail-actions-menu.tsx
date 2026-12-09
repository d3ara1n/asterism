import { AppWindow, Copy, Hash, Link2, MoreHorizontal } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { toast } from "sonner";
import { editorMessages } from "../messages/editor";

async function copyClipboard(
  getValue: () => Promise<string> | string,
  successText: string,
  failureText: string,
): Promise<void> {
  try {
    const value = await getValue();
    await navigator.clipboard.writeText(value);
    toast.success(successText);
  } catch {
    toast.error(failureText);
  }
}

export function DetailActionsMenu({
  onCopyReference,
  onCopyAll,
  copyId,
  onOpenInIsland,
  disabled = false,
}: {
  onCopyReference?: () => Promise<string> | string;
  onCopyAll?: () => Promise<string> | string;
  copyId?: string;
  onOpenInIsland?: () => void;
  disabled?: boolean;
}) {
  const i18n = useI18n();
  if (!onCopyReference && !onCopyAll && !copyId && !onOpenInIsland) return null;
  const hasCopy = !!(onCopyReference || onCopyAll || copyId);

  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <IconButton label={i18n.text(editorMessages.moreActions)} disabled={disabled}>
        <MoreHorizontal />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="nodrag nopan">
      {onCopyReference && (
        <DropdownMenuItem onSelect={() => {
          void copyClipboard(onCopyReference, i18n.text(editorMessages.referenceCopied), i18n.text(editorMessages.referenceCopyFailed));
        }}>
          <Link2 />{i18n.text(editorMessages.copyReference)}
        </DropdownMenuItem>
      )}
      {onCopyAll && (
        <DropdownMenuItem onSelect={() => {
          void copyClipboard(onCopyAll, i18n.text(editorMessages.contentCopied), i18n.text(editorMessages.clipboardCopyFailed));
        }}>
          <Copy />{i18n.text(editorMessages.copyAllContent)}
        </DropdownMenuItem>
      )}
      {copyId && (
        <DropdownMenuItem onSelect={() => {
          void copyClipboard(() => copyId, i18n.text(editorMessages.contentCopied), i18n.text(editorMessages.clipboardCopyFailed));
        }}>
          <Hash />{i18n.text(editorMessages.copyId)}
        </DropdownMenuItem>
      )}
      {hasCopy && onOpenInIsland && <DropdownMenuSeparator />}
      {onOpenInIsland && (
        <DropdownMenuItem onSelect={onOpenInIsland}>
          <AppWindow />{i18n.text(editorMessages.openInIsland)}
        </DropdownMenuItem>
      )}
    </DropdownMenuContent>
  </DropdownMenu>;
}
