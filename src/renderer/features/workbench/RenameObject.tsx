import { errorDisplay } from "../../../shared/error-display";
import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { objectsMessages } from "../../messages/objects";
import { useWorkbench } from "./context";
import { RenameDialog } from "../../shared/ui/FormDialog";

export function RenameObject({ object, onClose, onRestoreFocus }: {
  object: WorkbenchObject; onClose: () => void; onRestoreFocus: () => void;
}) {
  const { controller, session, ready } = useWorkbench();
  return <RenameDialog initialName={object.title} label={objectsMessages.objectTitle} disabled={!ready}
    title={objectsMessages.renameObject} description={objectsMessages.renameObjectDescription}
    onClose={onClose} onRestoreFocus={onRestoreFocus} onSave={async name => {
      const result = await controller.execute({ type: "object.rename", sessionId: session.id, objectId: object.id, title: name });
      return result.ok ? null : errorDisplay(result.error);
    }} />;
}
