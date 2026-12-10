import { useRef, useState, type ReactNode, type Ref } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages } from "./messages/common";
import { Button } from "./ui/button";
import { DialogFooter } from "./ui/dialog";
import { FieldGroup, FieldSet } from "./ui/field";
import { StatefulButton } from "./ui/stateful-button";

/**
 * Form and submission gate shared by creation views; the host creation coordinator provides the dialog shell (title, error, close).
 * Cancellation remains available during submission and aborts the host's creation preparation.
 */
export function CreationForm({ busy, disabled, validate, onSubmit, onCancel, submitLabel, formRef, children }: {
  busy: boolean;
  /** Names the action when it is more specific than creating, such as connecting existing data. */
  submitLabel?: UiText;
  formRef?: Ref<HTMLFormElement>;
  disabled?: boolean;
  validate?: () => boolean;
  onSubmit: () => Promise<boolean>;
  onCancel: () => void;
  children: ReactNode;
}) {
  const i18n = useI18n();
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const blocked = busy || submitting;
  return <form ref={formRef} noValidate className="flex flex-col gap-5" onSubmit={async event => {
    event.preventDefault();
    if (blocked || disabled || pending.current) return;
    if (validate && !validate()) return;
    pending.current = true;
    setSubmitting(true);
    try { await onSubmit(); }
    finally { pending.current = false; setSubmitting(false); }
  }}>
    <FieldSet disabled={blocked}>
      <FieldGroup>{children}</FieldGroup>
    </FieldSet>
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel}>{i18n.formatMessage(commonMessages.cancel)}</Button>
      <StatefulButton type="submit" busy={blocked} disabled={disabled}
        busyLabel={i18n.formatMessage(commonMessages.creating)}>
        {i18n.text(submitLabel ?? commonMessages.create)}
      </StatefulButton>
    </DialogFooter>
  </form>;
}
