import { useI18n } from "@asterism-app/sdk/renderer";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";
import { Button } from "@asterism-app/ui/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Field, FieldLabel } from "@asterism-app/ui/ui/field";
import { Input } from "@asterism-app/ui/ui/input";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { filesystemMessages } from "../messages/filesystem";

export interface CreateEntryTarget {
  parentPath: string;
  kind: "file" | "directory";
}

export interface DeleteEntryTarget {
  path: string;
  name: string;
}

export interface DiscardChangesTarget {
  paths: string[];
  label: string;
}

/** Confirmation and creation dialogs for file creation, deletion, and Git change discard. */
export function FileEntryDialogs({
  createTarget,
  createName,
  creating,
  onCreateNameChange,
  onCloseCreate,
  onSubmitCreate,
  deleteTarget,
  deleting,
  onCloseDelete,
  onConfirmDelete,
  discardTarget,
  gitBusy,
  onCloseDiscard,
  onConfirmDiscard,
}: {
  createTarget: CreateEntryTarget | null;
  createName: string;
  creating: boolean;
  onCreateNameChange: (value: string) => void;
  onCloseCreate: () => void;
  onSubmitCreate: () => void;
  deleteTarget: DeleteEntryTarget | null;
  deleting: boolean;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  discardTarget: DiscardChangesTarget | null;
  gitBusy: boolean;
  onCloseDiscard: () => void;
  onConfirmDiscard: () => void;
}) {
  const i18n = useI18n();

  return <>
    <Dialog open={createTarget !== null} onOpenChange={open => { if (!open && !creating) onCloseCreate(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {i18n.text(createTarget?.kind === "directory" ? filesystemMessages.newFolder : filesystemMessages.newFile)}
          </DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); onSubmitCreate(); }}>
          <Field>
            <FieldLabel htmlFor="directory-create-entry">
              {createTarget?.parentPath && createTarget.parentPath !== "."
                ? `${createTarget.parentPath}/`
                : i18n.text(filesystemMessages.createEntryName)}
            </FieldLabel>
            <Input
              id="directory-create-entry"
              autoFocus
              spellCheck={false}
              autoComplete="off"
              disabled={creating}
              value={createName}
              placeholder={i18n.text(createTarget?.kind === "directory"
                ? filesystemMessages.createEntryFolderPlaceholder
                : filesystemMessages.createEntryFilePlaceholder)}
              onChange={event => onCreateNameChange(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={creating} onClick={onCloseCreate}>
              {i18n.text(commonMessages.cancel)}
            </Button>
            <StatefulButton type="submit" busy={creating} disabled={!createName.trim() && !creating}>
              {i18n.text(filesystemMessages.createEntryAction)}
            </StatefulButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <AlertDialog open={deleteTarget !== null} onOpenChange={open => { if (!open && !deleting) onCloseDelete(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.formatMessage(filesystemMessages.deleteEntryTitle, { name: deleteTarget?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {i18n.formatMessage(filesystemMessages.deleteEntryDescription, { target: deleteTarget?.path ?? "" })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={deleting} onClick={event => {
            if (deleting) { event.preventDefault(); return; }
            onConfirmDelete();
          }}>{i18n.text(filesystemMessages.deleteEntry)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={discardTarget !== null} onOpenChange={open => { if (!open) onCloseDiscard(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(filesystemMessages.gitDiscardTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.formatMessage(filesystemMessages.gitDiscardDescription, { target: discardTarget?.label ?? "" })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={gitBusy} onClick={event => {
            if (gitBusy) { event.preventDefault(); return; }
            onConfirmDiscard();
          }}>{i18n.text(filesystemMessages.gitDiscard)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
