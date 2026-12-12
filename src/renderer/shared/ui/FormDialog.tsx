import { useId, useState } from "react";
import type { UiText } from "@asterism-app/sdk/contracts";
import { formsMessages } from "@asterism-app/ui/messages/forms";
import { FormDialog } from "@asterism-app/ui/ui/action-dialog";
import { Field, FieldLabel } from "@asterism-app/ui/ui/field";
import { Input } from "@asterism-app/ui/ui/input";
import { useI18n } from "../i18n";

export function NameField({ label, value, maxLength, disabled, onChange }: {
  label: UiText; value: string; maxLength: number; disabled: boolean; onChange(value: string): void;
}) {
  const i18n = useI18n();
  const id = useId();
  return <Field>
    <FieldLabel htmlFor={id}>{i18n.text(label)}</FieldLabel>
    <Input id={id} value={value} required maxLength={maxLength} disabled={disabled}
      onFocus={event => event.currentTarget.select()} onChange={event => onChange(event.target.value)}
      onKeyDown={event => {
        if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
      }} />
  </Field>;
}

/** Take the initial title once; live updates must not overwrite an edit. */
export function RenameDialog({ initialName, label, disabled, onSave, ...props }: {
  title: UiText; description: UiText; disabled: boolean; onClose(): void; onRestoreFocus(): void;
  initialName: string; label: UiText; onSave(name: string): Promise<UiText | null>;
}) {
  const [name, setName] = useState(initialName);
  return <FormDialog {...props} disabled={disabled || !name.trim()} action={formsMessages.save} onSubmit={async () => (await onSave(name)) ?? true}>
    {saving => <NameField label={label} value={name} maxLength={160} disabled={saving} onChange={setName} />}
  </FormDialog>;
}
