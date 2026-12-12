import { useRef, useState } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import type { ConfirmDialogProps, DialogResult, FormDialogProps } from "@asterism-app/sdk/ui";
import { failureDisplay, errorMessages } from "../error-display";
import { commonMessages } from "../messages/common";
import { Alert, AlertDescription } from "./alert";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./alert-dialog";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog";
import { DialogSlot, useDialogClosing } from "./dialog-slot";
import { StatefulButton } from "./stateful-button";

function useAction(props: FormDialogProps | ConfirmDialogProps, run: () => Promise<DialogResult>) {
  const i18n = useI18n();
  const origin = useRef<HTMLElement | null>(null);
  const pending = useRef(false);
  const closing = useDialogClosing();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<UiText | null>(null);
  const error = failure ?? props.error;
  const close = () => { if (!pending.current && !closing) props.onClose(); };
  const submit = async () => {
    if (pending.current || closing || props.disabled) return;
    pending.current = true;
    setBusy(true);
    setFailure(null);
    let result: DialogResult;
    try { result = await run(); }
    catch (error) { result = failureDisplay(error, errorMessages.internal); }
    finally { pending.current = false; setBusy(false); }
    if (result === true) props.onClose();
    else if (result !== false) setFailure(result);
  };
  return {
    busy, close, submit,
    onOpenChange(open: boolean) { if (!open) close(); },
    focus: {
      onOpenAutoFocus() { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; },
      onCloseAutoFocus(event: Event) {
        event.preventDefault();
        if (props.onRestoreFocus) props.onRestoreFocus();
        else if (origin.current?.isConnected) origin.current.focus({ preventScroll: true });
      },
    },
    body: typeof props.children === "function" ? props.children(busy) : props.children,
    feedback: error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>,
  };
}

export function FormDialog({ open, ...props }: FormDialogProps) {
  return open === undefined ? <Form {...props} /> : <DialogSlot>{open && <Form {...props} />}</DialogSlot>;
}

function Form(props: FormDialogProps) {
  const i18n = useI18n();
  const action = useAction(props, props.onSubmit);
  return <Dialog open onOpenChange={action.onOpenChange}>
    <DialogContent size={props.size} showCloseButton={!action.busy} {...action.focus}
      {...(!props.description && { "aria-describedby": undefined })}>
      <DialogHeader>
        <DialogTitle>{i18n.text(props.title)}</DialogTitle>
        {props.description && <DialogDescription>{i18n.text(props.description)}</DialogDescription>}
      </DialogHeader>
      <form ref={props.formRef} className="grid min-w-0 grid-cols-1 gap-4"
        onSubmit={event => { event.preventDefault(); event.stopPropagation(); void action.submit(); }}>
        {action.body}
        {action.feedback}
        <DialogFooter>
          {props.summary}
          <Button type="button" variant="outline" disabled={action.busy} onClick={action.close}>{i18n.text(commonMessages.cancel)}</Button>
          <StatefulButton type="submit" busy={action.busy} disabled={!action.busy && props.disabled}>{i18n.text(props.action)}</StatefulButton>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ConfirmDialog({ open, ...props }: ConfirmDialogProps) {
  return open === undefined ? <Confirmation {...props} /> : <DialogSlot>{open && <Confirmation {...props} />}</DialogSlot>;
}

function Confirmation(props: ConfirmDialogProps) {
  const i18n = useI18n();
  const action = useAction(props, props.onConfirm);
  return <AlertDialog open onOpenChange={action.onOpenChange}>
    <AlertDialogContent {...action.focus}>
      <AlertDialogHeader>
        <AlertDialogTitle>{i18n.text(props.title)}</AlertDialogTitle>
        <AlertDialogDescription>{i18n.text(props.description)}</AlertDialogDescription>
      </AlertDialogHeader>
      {action.body}
      {action.feedback}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={action.busy}>{i18n.text(commonMessages.cancel)}</AlertDialogCancel>
        <StatefulButton type="button" variant={props.destructive ? "destructive" : "default"}
          busy={action.busy} disabled={!action.busy && props.disabled} onClick={action.submit}>{i18n.text(props.action)}</StatefulButton>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
