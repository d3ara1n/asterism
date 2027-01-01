import { DialogSlot } from "@asterism-app/ui/ui/dialog-slot";
import { ActionMenu, ActionMenuTarget, ActionMenuTrigger, ActionMenuContent, ActionMenuGroup, ActionMenuItem, ActionMenuSeparator } from "@asterism-app/ui/ui/action-menu";

import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { MoreHorizontal, PenLine, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@asterism-app/ui/ui/action-dialog";

import { commonMessages } from "@asterism-app/ui/messages/common";
import { objectsMessages } from "../../messages/objects";
import { useI18n } from "../../shared/i18n";
import { useRef, useState, type ReactElement, type ReactNode } from "react";

import { errorDisplay } from "../../../shared/error-display";
import type { CardAppearance } from "@asterism-app/sdk/contracts";
import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";

import { useSessionActivity } from "../session/state";
import { useDisposalWarnings } from "../session/disposal";
import { DisposalWarningsNotice } from "../session/DisposalWarnings";
import { useCardActions, useWorkbench } from "./context";
import { DynamicIslandPin } from "./DynamicIslandPin";
import type { ViewPatch } from "./ObjectCard";
import { RenameObject } from "./RenameObject";
import { SizeMenu } from "./SizeMenu";
import { cardSize } from "./sizing";

/** The card menu groups resource actions and view dimensions. */
export function ObjectActions({ object, appearance, onView, children }: {
  object: WorkbenchObject; appearance: CardAppearance; onView: (patch: ViewPatch) => void;
  children: (trigger: ReactNode, renderHeader: (header: ReactElement) => ReactNode) => ReactNode;
}) {
  const i18n = useI18n();
  const defaultSize = cardSize(appearance);
  const { ready } = useCardActions();
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  const menuTrigger = <IconButton ref={trigger} label={i18n.text(objectsMessages.objectActions)} asChild>
    <ActionMenuTrigger><MoreHorizontal /></ActionMenuTrigger>
  </IconButton>;
  return <><ActionMenu>
    {children(menuTrigger, header => <ActionMenuTarget asChild blankOnly>{header}</ActionMenuTarget>)}
    <ActionMenuContent align="end" onCloseAutoFocus={event => {
      if (openingDialog.current) { event.preventDefault(); openingDialog.current = false; }
    }}>
      <ActionMenuGroup>
        <ActionMenuItem disabled={!ready} onSelect={() => { openingDialog.current = true; setDialog("rename"); }}>
          <PenLine />{i18n.text(objectsMessages.renameObject)}…
        </ActionMenuItem>
        <DynamicIslandPin object={object} menu />
      </ActionMenuGroup>
      <ActionMenuSeparator />
      <SizeMenu onRestore={() => onView({ size: null })} onScale={scale => onView({ size: scale === 1 ? null : cardSize(appearance, {
        width: Math.round(defaultSize.width * scale),
        height: Math.round(defaultSize.height * scale),
      }) })} />
      <ActionMenuSeparator />
      <ActionMenuGroup><ActionMenuItem disabled={!ready} onSelect={() => { openingDialog.current = true; setDialog("remove"); }}><Trash2 />{i18n.formatMessage(objectsMessages.removeObject, { title: object.title })}…</ActionMenuItem></ActionMenuGroup>
    </ActionMenuContent>
  </ActionMenu><DialogSlot>{dialog === "remove" && <RemoveObject object={object} onRestoreFocus={() => trigger.current?.focus()} onClose={() => setDialog(null)} />}</DialogSlot>
    <DialogSlot>{dialog === "rename" && <RenameObject object={object} onClose={() => setDialog(null)} onRestoreFocus={() => trigger.current?.focus()} />}</DialogSlot></>;
}
function RemoveObject({ object, onClose, onRestoreFocus }: { object: WorkbenchObject; onClose(): void; onRestoreFocus(): void }) {
  const i18n = useI18n();
  const { controller, session, ready } = useWorkbench();
  const progress = useSessionActivity(controller);
  const unsettled = progress.busyObjectIds.includes(object.id);
  const warnings = useDisposalWarnings(session.id, [object.id]);
  const disabled = !ready || unsettled || warnings.status === "loading";
  const remove = async () => {
    const result = await controller.execute({ type: "object.remove", sessionId: session.id, objectId: object.id });
    return result.ok ? true : errorDisplay(result.error);
  };
  return <ConfirmDialog destructive title={objectsMessages.removeObjectTitle}
    description={i18n.formatMessage(objectsMessages.removeObjectDescription, { title: object.title })}
    action={warnings.status === "error" ? objectsMessages.disposalContinue : commonMessages.remove}
    disabled={disabled} onConfirm={remove} onClose={onClose} onRestoreFocus={onRestoreFocus}>
    {unsettled && <p className="type-caption">{i18n.formatMessage(objectsMessages.objectStillActive)}</p>}
    <DisposalWarningsNotice state={warnings} />
  </ConfirmDialog>;
}
