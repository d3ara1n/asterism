import { useId } from "react";
import { providersMessages } from "../../messages/providers";
import { useI18n } from "../../shared/i18n";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldLegend, FieldSet, FieldTitle } from "@asterism-app/ui/ui/field";
import { RadioGroup, RadioGroupItem } from "@asterism-app/ui/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { Fold, FoldPresence } from "../../shared/fold";
import { ChoiceField, TextField } from "./forms";
import { CredentialField } from "./CredentialField";
import type { ProviderFormChoice, ProviderFormSetting } from "./provider-settings";

/** A few fixed options can stay visible; longer lists use a select. */
const visibleOptionLimit = 4;

/** Inline options share a segmented track or stack as choice cards when they have explanations. */
function ChoiceSettingField({ setting, value, onChange }: { setting: ProviderFormChoice; value: string; onChange(value: string): void }) {
  const i18n = useI18n(), id = useId();
  if (setting.presentation === "select" || setting.options.length > visibleOptionLimit) {
    const selected = setting.options.find(option => option.value === value);
    const hint = [setting.description, selected?.description].filter(text => text !== undefined).map(text => i18n.text(text)).join(" ");
    return <ChoiceField label={i18n.text(setting.label)} value={value} hint={hint || undefined}
      options={setting.options.map(option => ({ value: option.value, label: i18n.text(option.label) }))}
      onChange={next => { if (next) onChange(next); }} />;
  }
  const explained = setting.options.some(option => option.description);
  return <FieldSet className="gap-3">
    <FieldLegend variant="label">{i18n.text(setting.label)}</FieldLegend>
    {setting.description && <FieldDescription id={`${id}-hint`}>{i18n.text(setting.description)}</FieldDescription>}
    {explained ? <RadioGroup className="gap-2" value={value} onValueChange={onChange}>
      {setting.options.map(option => <FieldLabel key={option.value} htmlFor={`${id}-${option.value}`}>
        <Field orientation="horizontal">
          <RadioGroupItem id={`${id}-${option.value}`} value={option.value}
            aria-describedby={option.description ? `${id}-${option.value}-hint` : undefined} />
          <FieldContent>
            <FieldTitle>{i18n.text(option.label)}</FieldTitle>
            {option.description && <FieldDescription id={`${id}-${option.value}-hint`}>{i18n.text(option.description)}</FieldDescription>}
          </FieldContent>
        </Field>
      </FieldLabel>)}
    </RadioGroup> : <ToggleGroup type="single" variant="segmented" className="w-full" value={value}
      aria-describedby={setting.description ? `${id}-hint` : undefined} onValueChange={next => { if (next) onChange(next); }}>
      {setting.options.map(option => <ToggleGroupItem key={option.value} value={option.value} className="flex-1">{i18n.text(option.label)}</ToggleGroupItem>)}
    </ToggleGroup>}
  </FieldSet>;
}

/** Render a provider's declared settings in declaration order; settings that another choice adds or removes fold in and out. */
export function ProviderSettingFields({ settings, values, onValue }: {
  settings: readonly ProviderFormSetting[];
  values: Readonly<Record<string, string>>;
  onValue(key: string, value: string): void;
}) {
  return <FoldPresence>{settings.map(setting => <Fold key={setting.key}>
    <ProviderSettingField setting={setting} value={values[setting.key]} onChange={value => onValue(setting.key, value)} />
  </Fold>)}</FoldPresence>;
}

/** Secrets edit their saved values in masked inputs. */
function ProviderSettingField({ setting, value, onChange }: { setting: ProviderFormSetting; value: string | undefined; onChange(value: string): void }) {
  const i18n = useI18n();
  const description = setting.description && i18n.text(setting.description);
  if (setting.kind === "secret") return <CredentialField label={i18n.text(setting.label)}
    required={setting.required} description={description} keyUrl={setting.helpUrl} value={value ?? ""} onChange={onChange} />;
  if (setting.kind === "choice") return <ChoiceSettingField setting={setting} value={value ?? setting.default} onChange={onChange} />;
  return <TextField label={setting.required ? i18n.text(setting.label) : `${i18n.text(setting.label)} · ${i18n.text(providersMessages.optional)}`}
    value={value ?? ""} required={setting.required} hint={description}
    placeholder={setting.placeholder && i18n.text(setting.placeholder)} onChange={onChange} />;
}
