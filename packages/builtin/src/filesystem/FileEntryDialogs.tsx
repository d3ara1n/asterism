import { useI18n } from "@asterism-app/sdk/renderer";
import { ConfirmDialog, FormDialog, Field, FieldLabel, Input, type DialogResult } from "@asterism-app/sdk/ui";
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
  onCreateNameChange,
  onCloseCreate,
  onSubmitCreate,
  deleteTarget,
  onCloseDelete,
  onConfirmDelete,
  discardTarget,
  gitBusy,
  onCloseDiscard,
  onConfirmDiscard,
}: {
  createTarget: CreateEntryTarget | null;
  createName: string;
  onCreateNameChange: (value: string) => void;
  onCloseCreate: () => void;
  onSubmitCreate: () => Promise<DialogResult>;
  deleteTarget: DeleteEntryTarget | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => Promise<DialogResult>;
  discardTarget: DiscardChangesTarget | null;
  gitBusy: boolean;
  onCloseDiscard: () => void;
  onConfirmDiscard: () => void;
}) {
  const i18n = useI18n();

  return <>
    <FormDialog open={createTarget !== null} size="compact"
      title={createTarget?.kind === "directory" ? filesystemMessages.newFolder : filesystemMessages.newFile}
      action={filesystemMessages.createEntryAction} disabled={!createName.trim()} onSubmit={onSubmitCreate} onClose={onCloseCreate}>
      {creating => <Field>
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
      </Field>}
    </FormDialog>
    <ConfirmDialog destructive open={deleteTarget !== null}
      title={i18n.formatMessage(filesystemMessages.deleteEntryTitle, { name: deleteTarget?.name ?? "" })}
      description={i18n.formatMessage(filesystemMessages.deleteEntryDescription, { target: deleteTarget?.path ?? "" })}
      action={filesystemMessages.deleteEntry} onClose={onCloseDelete} onConfirm={onConfirmDelete} />
    <ConfirmDialog destructive open={discardTarget !== null} title={filesystemMessages.gitDiscardTitle}
      description={i18n.formatMessage(filesystemMessages.gitDiscardDescription, { target: discardTarget?.label ?? "" })}
      action={filesystemMessages.gitDiscard} disabled={gitBusy} onClose={onCloseDiscard}
      onConfirm={async () => { onConfirmDiscard(); return true; }} />
  </>;
}
