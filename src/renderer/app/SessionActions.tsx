import { DialogSlot } from "@asterism-app/ui/ui/dialog-slot";
import { Archive, Coffee, LayoutTemplate, Link2, ListChecks, MoreHorizontal, Pencil } from "lucide-react";
import { referenceMarkdown, sessionUrl } from "@asterism-app/sdk/contracts";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import type { TemplateSummary } from "@asterism-app/runtime/shared/templates";
import { errorDisplay } from "../../shared/error-display";
import type { SessionResult } from "@asterism-app/runtime/shared/session";
import { RenameSession } from "../features/session/RenameSession";
import { SaveTemplate } from "../features/templates/SaveTemplate";
import { templateMessages } from "@asterism-app/runtime/shared/template-messages";
import { DisposalWarningsNotice } from "../features/session/DisposalWarnings";
import { objectsMessages } from "../messages/objects";
import { useDisposalWarnings } from "../features/session/disposal";
import { appMessages } from "../messages/app";
import { useI18n } from "../shared/i18n";
import { ListRowAction } from "@asterism-app/ui/ui/list-row";
import { useFolders } from "../features/folders/context";
import { FolderDialog } from "../features/folders/FolderDialog";
import { MoveToFolderMenu } from "../features/folders/menus";
import { toast } from "../shared/toast";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuSeparator, ActionMenuToggleItem, ActionMenuTrigger, ActionMenuTarget } from "@asterism-app/ui/ui/action-menu";
import { ConfirmDialog } from "@asterism-app/ui/ui/action-dialog";

/** Session row menu: rename, folder membership, save as template, and archive; actions are independent of session navigation. */
export function SessionActions({ sessionId, title, folderId, disabled, sleeping, renameDisabled, onRename, onArchive, onTemplateSaved, templates, completed, onCompletedChange, keepAwake, onKeepAwakeChange, onMenuOpenChange, children }: {
  children: (trigger: ReactNode, menuOpen: boolean) => ReactElement;
  sessionId: string; title: string; folderId: string | null; disabled: boolean; sleeping: boolean; renameDisabled: boolean;
  onRename: (title: string) => Promise<SessionResult>;
  onArchive: () => Promise<SessionResult>;
  onTemplateSaved: () => void;
  templates: readonly TemplateSummary[];
  completed: boolean; onCompletedChange: (completed: boolean) => Promise<void>;
  keepAwake: boolean; onKeepAwakeChange: (keepAwake: boolean) => Promise<void>;
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const i18n = useI18n();
  const { run } = useFolders();
  const trigger = useRef<HTMLButtonElement>(null);
  const [togglingAwake, setTogglingAwake] = useState(false);
  const [marking, setMarking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  /** Archiving always requires confirmation; resources with disposal notices are listed additionally, using the same content as exit confirmation. */
  const [confirming, setConfirming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const warnings = useDisposalWarnings(sessionId, confirming ? "all" : null);
  const cannotRename = disabled || sleeping || renameDisabled;
  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(referenceMarkdown(title, sessionUrl(sessionId)));
      toast.success(i18n.text(appMessages.referenceCopied));
    } catch {
      toast.error(i18n.text(appMessages.referenceCopyFailed));
    }
  };
  const move = async (target: string | null) => {
    const failure = await run({ type: "session.move", sessionId, folderId: target });
    if (failure) toast.error(i18n.text(failure));
  };
  const markCompleted = async (value: boolean) => {
    setMarking(true);
    try { await onCompletedChange(value); }
    finally { setMarking(false); }
  };
  const setAwake = async (value: boolean) => {
    setTogglingAwake(true);
    try { await onKeepAwakeChange(value); }
    finally { setTogglingAwake(false); }
  };
  const archive = async () => {
    const result = await onArchive();
    return result.ok ? true : result.error.code === "cancelled" ? false : errorDisplay(result.error);
  };
  return <>
    <ActionMenu modal={false} onOpenChange={next => { setMenuOpen(next); onMenuOpenChange?.(next); }}>
      <ActionMenuTarget asChild disabled={disabled}>
        <div>{children(<ActionMenuTrigger asChild>
          <ListRowAction ref={trigger} disabled={disabled}
            aria-label={i18n.formatMessage(appMessages.conversationActions, { title })}>
            <MoreHorizontal />
          </ListRowAction>
        </ActionMenuTrigger>, menuOpen)}</div>
      </ActionMenuTarget>
      <ActionMenuContent align="end" onCloseAutoFocus={event => { if (renaming || confirming || savingTemplate || creatingFolder) event.preventDefault(); }}>
        <ActionMenuItem disabled={cannotRename} onSelect={() => setRenaming(true)}>
          <Pencil />{i18n.text(appMessages.renameConversation)}…
        </ActionMenuItem>
        <ActionMenuItem onSelect={() => { void copyReference(); }}>
          <Link2 />{i18n.text(appMessages.copyReference)}
        </ActionMenuItem>
        <ActionMenuToggleItem checked={completed} disabled={disabled || marking}
          onCheckedChange={value => { void markCompleted(value); }}><ListChecks />{i18n.text(appMessages.completed)}</ActionMenuToggleItem>
        <ActionMenuToggleItem checked={keepAwake} disabled={disabled || togglingAwake}
          onCheckedChange={value => { void setAwake(value); }}><Coffee />{i18n.text(appMessages.keepAwake)}</ActionMenuToggleItem>
        <MoveToFolderMenu value={folderId} disabled={disabled} onMove={target => { void move(target); }} onCreate={() => setCreatingFolder(true)} />
        <ActionMenuItem disabled={disabled || sleeping} onSelect={() => setSavingTemplate(true)}>
          <LayoutTemplate />{i18n.text(templateMessages.saveAs)}…
        </ActionMenuItem>
        <ActionMenuSeparator />
        <ActionMenuItem variant="destructive" disabled={disabled} onSelect={() => setConfirming(true)}>
          <Archive />{i18n.text(appMessages.archiveConversation)}…
        </ActionMenuItem>
      </ActionMenuContent>
    </ActionMenu>
    <DialogSlot>{renaming && <RenameSession title={title} disabled={cannotRename} onSave={onRename}
      onClose={() => setRenaming(false)} onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}</DialogSlot>
    <DialogSlot>{savingTemplate && <SaveTemplate sessionId={sessionId} title={title} folderId={folderId} templates={templates} disabled={disabled} onSaved={onTemplateSaved}
      onClose={() => setSavingTemplate(false)} onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}</DialogSlot>
    <DialogSlot>{creatingFolder && <FolderDialog onSaved={target => { void move(target); }} onClose={() => setCreatingFolder(false)}
      onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}</DialogSlot>
    <ConfirmDialog destructive open={confirming} title={appMessages.archiveConversationTitle} description={appMessages.archiveConversationDescription}
      action={warnings.status === "error" ? objectsMessages.disposalContinue : appMessages.archiveConfirm}
      disabled={disabled || warnings.status === "loading"}
      onConfirm={archive} onClose={() => setConfirming(false)}
      onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })}>
      <p className="type-body">{title}</p>
      <DisposalWarningsNotice state={warnings} />
    </ConfirmDialog>
  </>;
}
