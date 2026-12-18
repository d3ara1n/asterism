import { createContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRendererHistory } from "@asterism-app/sdk/renderer";
import { DialogSlot } from "@asterism-app/sdk/ui";
import { conversationMessages as messages } from "../../messages/conversation";
import { useConversationInteraction } from "./interaction";
import type { TimelineItem } from "./timeline";

type EditTarget = { node: Extract<TimelineItem, { kind: "message" }>; origin: HTMLElement };
export const EditMessageContext = createContext<((target: EditTarget) => void) | null>(null);

/** The selected row leaves the virtual list when the session moves to its parent. */
export function MessageEditing({ children, composerHidden, onEdited }: { children: ReactNode; composerHidden: boolean; onEdited(): void }) {
  const { canRewind, RewindDialog } = useRendererHistory();
  const interaction = useConversationInteraction();
  const { draft } = interaction;
  const uploading = useSyncExternalStore(draft.subscribe, () => draft.getSnapshot().uploading);
  const [target, setTarget] = useState<EditTarget | null>(null);

  return <EditMessageContext value={canRewind && !composerHidden ? setTarget : null}>
    {children}
    <DialogSlot>{target && <RewindDialog beforeRecordId={target.node.id}
      title={messages.editInputTitle} description={messages.editInputDescription} confirmLabel={messages.editInput}
      disabled={composerHidden || !interaction.editable || uploading}
      onClose={() => setTarget(null)}
      onConfirm={rewind => interaction.reedit(target.node.parts, rewind)}
      onCloseAutoFocus={(event, completed) => {
        event.preventDefault();
        if (completed) onEdited();
        else target.origin.focus({ preventScroll: true });
      }} />}</DialogSlot>
  </EditMessageContext>;
}
