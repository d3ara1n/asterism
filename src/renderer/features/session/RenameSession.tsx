import type { SessionResult } from "@asterism-app/runtime/shared/session";
import { errorDisplay } from "../../../shared/error-display";
import { appMessages } from "../../messages/app";
import { RenameDialog } from "../../shared/ui/FormDialog";

export function RenameSession({ title, disabled, onSave, onClose, onRestoreFocus }: {
  title: string; disabled: boolean; onSave: (title: string) => Promise<SessionResult>;
  onClose: () => void; onRestoreFocus: () => void;
}) {
  return <RenameDialog initialName={title} label={appMessages.conversationTitle} disabled={disabled}
    title={appMessages.renameConversation} description={appMessages.renameConversationDescription}
    onClose={onClose} onRestoreFocus={onRestoreFocus} onSave={async name => {
      const result = await onSave(name);
      return result.ok ? null : errorDisplay(result.error);
    }} />;
}
