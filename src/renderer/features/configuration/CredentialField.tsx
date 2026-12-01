import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field, FieldDescription, FieldLabel } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@asterism-app/ui/ui/input-group";
import { providersMessages } from "../../messages/providers";
import { useI18n } from "../../shared/i18n";
import { ProviderKeyLink } from "./ProviderKeyLink";

/** Secret input bound to its saved value: a literal credential or a `!` command. */
export function CredentialField({ label, required, description, keyUrl, value, onChange }: {
  label: string;
  required: boolean;
  description?: string;
  keyUrl?: string;
  value: string;
  onChange(value: string): void;
}) {
  const i18n = useI18n(), id = useId();
  const [visible, setVisible] = useState(false);
  const visibilityLabel = i18n.text(visible ? providersMessages.hideCredential : providersMessages.showCredential);
  return <Field>
    <FieldLabel htmlFor={id}>{label}{!required && <span className="font-normal text-muted-foreground">{i18n.text(providersMessages.optional)}</span>}</FieldLabel>
    <InputGroup>
      <InputGroupInput id={id} type={visible ? "text" : "password"} autoComplete="off" autoCapitalize="none" autoCorrect="off"
        spellCheck={false} required={required} value={value} onChange={event => onChange(event.target.value)} />
      <InputGroupAddon align="inline-end">
        <IconButton type="button" size="icon-xs" label={visibilityLabel} aria-controls={id}
          onClick={() => setVisible(previous => !previous)}>
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </IconButton>
      </InputGroupAddon>
    </InputGroup>
    {description && <FieldDescription>{description}</FieldDescription>}
    <FieldDescription>{i18n.text(providersMessages.credentialCommandHint)}</FieldDescription>
    {keyUrl && <ProviderKeyLink href={keyUrl}>{i18n.text(providersMessages.getKey)}</ProviderKeyLink>}
  </Field>;
}
