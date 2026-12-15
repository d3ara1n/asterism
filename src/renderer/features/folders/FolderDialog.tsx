import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import { useState } from "react";
import { formsMessages } from "@asterism-app/ui/messages/forms";
import { folderColors, type Folder, type FolderColor } from "@asterism-app/runtime/shared/folders";
import { folderMessages } from "@asterism-app/runtime/shared/folder-messages";
import { useI18n } from "../../shared/i18n";
import { ColorSwatch, SwatchGroup } from "@asterism-app/ui/ui/swatch";
import { NameField } from "../../shared/ui/FormDialog";
import { ConfirmDialog, FormDialog } from "@asterism-app/ui/ui/action-dialog";
import { useFolders } from "./context";
import { nextFolderColor } from "./grouping";
import { folderColorLabels, folderDotClass } from "./marks";

/** Creates a folder when `folder` is absent, otherwise edits it. `onSaved` receives the folder identity. */
export function FolderDialog({ folder, onSaved, onClose, onRestoreFocus }: {
  folder?: Folder; onSaved?: (id: string) => void; onClose: () => void; onRestoreFocus?: () => void;
}) {
  const i18n = useI18n();
  const { folders, run, ready } = useFolders();
  const [name, setName] = useState(folder?.name ?? "");
  const [color, setColor] = useState<FolderColor>(folder?.color ?? nextFolderColor(folders));
  return <FormDialog title={folder ? folderMessages.edit : folderMessages.create}
    description={folder ? folderMessages.editDescription : folderMessages.createDescription}
    disabled={!ready || !name.trim()} onClose={onClose} onRestoreFocus={onRestoreFocus}
    action={formsMessages.save} onSubmit={async () => {
      const folderId = folder?.id ?? clientUuid();
      const failure = await run({ type: folder ? "folder.update" : "folder.create", id: folderId, name, color });
      if (!failure) onSaved?.(folderId);
      return failure ?? true;
    }}>
    {saving => <>
      <NameField label={folderMessages.name} value={name} maxLength={80} disabled={saving} onChange={setName} />
      <fieldset className="min-w-0" disabled={saving}>
        <legend className="type-label mb-2">{i18n.text(folderMessages.color)}</legend>
        <SwatchGroup value={color} onValueChange={value => setColor(value as FolderColor)} aria-label={i18n.text(folderMessages.color)}>
          {folderColors.map(token => <ColorSwatch key={token} value={token} label={i18n.text(folderColorLabels[token])}>
            <span className={`absolute inset-0 ${folderDotClass(token)}`} />
          </ColorSwatch>)}
        </SwatchGroup>
      </fieldset>
    </>}
  </FormDialog>;
}

/** Deleting a folder keeps its members; they move to no folder. */
export function DeleteFolder({ folder, onClose, onRestoreFocus }: { folder: Folder; onClose: () => void; onRestoreFocus?: () => void }) {
  const i18n = useI18n();
  const { run, ready } = useFolders();
  return <ConfirmDialog destructive title={folderMessages.delete} description={i18n.formatMessage(folderMessages.deleteDescription, { name: folder.name })}
    action={folderMessages.delete} disabled={!ready} onClose={onClose} onRestoreFocus={onRestoreFocus}
    onConfirm={async () => (await run({ type: "folder.delete", id: folder.id })) ?? true} />;
}
