import { useCallback, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { RendererHistoryProvider, useSessionRead, type RendererHistory } from "@asterism-app/sdk/renderer";
import { useI18n } from "../../shared/i18n";
import { useWorkbench } from "../workbench/context";
import { useSession, useSessionActivity } from "./state";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { historyMessages } from "../../messages/history";
import { errorDisplay } from "../../../shared/error-display";
import type { UiText } from "@asterism-app/sdk/contracts";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@asterism-app/ui/ui/alert-dialog";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { Button } from "@asterism-app/ui/ui/button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import type { SessionController } from "./controller";
import { useDisposalWarnings } from "./disposal";
import { DisposalWarningsNotice } from "./DisposalWarnings";
import { objectsMessages } from "../../messages/objects";
import { sessionTimeline } from "@asterism-app/runtime/shared/session-timeline";
import { foldWorkbench, workbenchRecordIds } from "@asterism-app/runtime/session/fold";
import { recordNode } from "@asterism-app/runtime/plugins/records";

export function useHistoryStatus() {
  const { controller, ready, session } = useWorkbench();
  const i18n = useI18n();
  const { timelineBusy, busyObjectIds } = useSessionActivity(controller);
  const unsettled = timelineBusy || busyObjectIds.length > 0;
  const waitMessage = () => {
    if (!unsettled) return null;
    if (!busyObjectIds.length) return i18n.text(historyMessages.waitForTimeline);
    const names = busyObjectIds.map(id => session.objects.find(object => object.id === id)?.title ?? i18n.text(historyMessages.unknownResource));
    return i18n.formatMessage(historyMessages.waitForResources, { names: names.join(", ") });
  };
  return { canRewind: ready && !unsettled, waitMessage };
}

export function ObjectHistoryProvider({ children }: { children: ReactNode }) {
  const { canRewind } = useHistoryStatus();
  const value = useMemo(() => ({ canRewind, RewindDialog }), [canRewind]);
  return <RendererHistoryProvider value={value}>{children}</RendererHistoryProvider>;
}

type RewindProps = ComponentProps<RendererHistory["RewindDialog"]>;
function RewindDialog({ beforeRecordId, ...props }: RewindProps) {
  const { controller } = useWorkbench();
  const { snapshot } = useSession(controller);
  const parentId = snapshot?.nodes.find(node => node.id === beforeRecordId)?.parentId;
  return <ContinueDialog {...props} controller={controller} nodeId={parentId} />;
}

type ContinueProps = Omit<RewindProps, "beforeRecordId"> & {
  controller: SessionController;
  nodeId: string | null | undefined;
  createdAt?: string;
};

/** Both history and object views confirm the same session-wide change of execution position. */
export function ContinueDialog({ controller, nodeId, createdAt, title, description, confirmLabel, disabled, onClose, onConfirm, onCloseAutoFocus }: ContinueProps) {
  const i18n = useI18n();
  const { snapshot } = useSession(controller);
  const { canRewind, waitMessage } = useHistoryStatus();
  const [failure, setFailure] = useState<UiText | null>(null);
  const [saving, setSaving] = useState(false);
  const completed = useRef(false);
  const remote = controller.recordSnapshot();
  const leaving = useSessionRead(remote, useCallback(async (remote, signal) => {
    if (nodeId === undefined || !snapshot) return null;
    const path = sessionTimeline(snapshot.nodes, nodeId);
    const records = await remote.records.all({ scope: "session", ids: path.map(node => node.id), contracts: workbenchRecordIds }, { signal });
    const retained = new Set(foldWorkbench(records.map(recordNode)).objects.map(object => object.id));
    return snapshot.workbench.objects.filter(object => !retained.has(object.id)).map(object => object.id);
  }, [nodeId, snapshot?.nodes, snapshot?.workbench.objects]));
  const warnings = useDisposalWarnings(controller.sessionId, leaving.data);
  if (!snapshot) return null;
  const wait = waitMessage();
  const blocked = disabled || !canRewind || nodeId === undefined || leaving.status !== "ready" || warnings.status === "loading";
  const submit = async () => {
    if (blocked || saving || nodeId === undefined) return;
    setSaving(true); setFailure(null);
    const rewind = async () => {
      const result = await controller.branchFrom(nodeId);
      if (!result.ok) setFailure(errorDisplay(result.error));
      return result.ok;
    };
    try {
      completed.current = await (onConfirm ? onConfirm(rewind) : rewind());
      if (completed.current) onClose();
    } catch { setFailure(commonMessages.connectionLost); }
    finally { setSaving(false); }
  };
  return <AlertDialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <AlertDialogContent className="flex flex-col overflow-hidden" onCloseAutoFocus={event => onCloseAutoFocus?.(event, completed.current)}>
      <AlertDialogHeader>
        <AlertDialogTitle>{i18n.text(title)}</AlertDialogTitle>
        <AlertDialogDescription className="whitespace-pre-line">{i18n.text(description)}</AlertDialogDescription>
      </AlertDialogHeader>
      <ScrollArea className="flex flex-col" contentClassName="flex flex-col gap-2 p-1 pr-3"
        viewportClassName="h-auto flex-auto focus-visible:outline-offset-[-2px]"
        viewportProps={{ tabIndex: 0, role: "region", "aria-label": i18n.text(historyMessages.history) }}>
        {nodeId === null && <p className="type-body">{i18n.text(historyMessages.historyStart)}</p>}
        {createdAt && <time dateTime={createdAt} className="type-body">{i18n.formatDate(Date.parse(createdAt), { dateStyle: "medium", timeStyle: "medium" })}</time>}
        {nodeId === undefined && <p role="alert" className="type-caption text-destructive">{i18n.text(historyMessages.readFailed)}</p>}
        {leaving.error && <p className="type-caption text-destructive">{i18n.text(historyMessages.readFailed)} <Button variant="ghost" size="xs" onClick={leaving.retry}>{i18n.text(commonMessages.retry)}</Button></p>}
        {leaving.status === "ready" && <DisposalWarningsNotice state={warnings} />}
        {wait && <p className="type-caption">{wait}</p>}
        {failure && <p role="alert" className="type-caption text-destructive">{i18n.text(failure)}</p>}
      </ScrollArea>
      <AlertDialogFooter className="shrink-0">
        <AlertDialogCancel disabled={saving}>{i18n.formatMessage(commonMessages.cancel)}</AlertDialogCancel>
        <StatefulButton busy={saving} disabled={blocked && !saving} onClick={submit}>
          {i18n.text(warnings.status === "error" ? objectsMessages.disposalContinue : confirmLabel)}
        </StatefulButton>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
