import { Archive, Coffee, LayoutTemplate, ListChecks, MoreHorizontal, Pencil } from "lucide-react";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import type { TemplateSummary } from "../../shared/templates";
import type { SessionResult } from "../../shared/session";
import { RenameSession } from "../features/session/RenameSession";
import { SaveTemplate } from "../features/templates/SaveTemplate";
import { templateMessages } from "../../shared/template-messages";
import { DisposalWarningsNotice } from "../features/session/DisposalWarnings";
import { objectsMessages } from "../messages/objects";
import { useDisposalWarnings } from "../features/session/disposal";
import { appMessages } from "../messages/app";
import { useI18n } from "../shared/i18n";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { ListRowAction } from "@asterism-app/ui/ui/list-row";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { useFolders } from "../features/folders/context";
import { FolderDialog } from "../features/folders/FolderDialog";
import { MoveToFolderMenu } from "../features/folders/menus";
import { toast } from "../shared/toast";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuSeparator, ActionMenuToggleItem, ActionMenuTrigger, ActionMenuTarget } from "@asterism-app/ui/ui/action-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";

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
  const [archiving, setArchiving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const warnings = useDisposalWarnings(sessionId, confirming ? "all" : null);
  const cannotRename = disabled || sleeping || renameDisabled;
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
    setArchiving(true);
    try { const result = await onArchive(); if (result.ok) setConfirming(false); }
    finally { setArchiving(false); }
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
        <ActionMenuToggleItem checked={completed} disabled={disabled || marking}
          onCheckedChange={value => { void markCompleted(value); }}><ListChecks />{i18n.text(appMessages.completed)}</ActionMenuToggleItem>
        <ActionMenuToggleItem checked={keepAwake} disabled={disabled || togglingAwake}
          onCheckedChange={value => { void setAwake(value); }}><Coffee />{i18n.text(appMessages.keepAwake)}</ActionMenuToggleItem>
        <MoveToFolderMenu value={folderId} disabled={disabled} onMove={target => { void move(target); }} onCreate={() => setCreatingFolder(true)} />
        <ActionMenuItem disabled={disabled || sleeping} onSelect={() => setSavingTemplate(true)}>
          <LayoutTemplate />{i18n.text(templateMessages.saveAs)}…
        </ActionMenuItem>
        <ActionMenuSeparator />
        <ActionMenuItem variant="destructive" disabled={disabled || archiving} onSelect={() => setConfirming(true)}>
          <Archive />{i18n.text(appMessages.archiveConversation)}…
        </ActionMenuItem>
      </ActionMenuContent>
    </ActionMenu>
    {renaming && <RenameSession title={title} disabled={cannotRename} onSave={onRename}
      onClose={() => setRenaming(false)} onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}
    {savingTemplate && <SaveTemplate sessionId={sessionId} title={title} folderId={folderId} templates={templates} disabled={disabled} onSaved={onTemplateSaved}
      onClose={() => setSavingTemplate(false)} onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}
    {creatingFolder && <FolderDialog onSaved={target => { void move(target); }} onClose={() => setCreatingFolder(false)}
      onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />}
    <AlertDialog open={confirming} onOpenChange={open => { if (!open && !archiving) { setConfirming(false); trigger.current?.focus({ preventScroll: true }); } }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(appMessages.archiveConversationTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.text(appMessages.archiveConversationDescription)}</AlertDialogDescription>
        </AlertDialogHeader>
        <DisposalWarningsNotice state={warnings} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={archiving}>{i18n.formatMessage(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction asChild>
            <StatefulButton variant="destructive" busy={archiving} disabled={disabled || warnings.status === "loading"}
              onClick={event => { event.preventDefault(); void archive(); }}>
              {i18n.text(warnings.status === "error" ? objectsMessages.disposalContinue : appMessages.archiveConfirm)}
            </StatefulButton>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
