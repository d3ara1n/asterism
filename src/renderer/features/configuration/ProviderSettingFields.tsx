import { useId } from "react";
import type { ProviderSetting } from "@asterism-app/sdk/contracts";
import { providersMessages } from "../../messages/providers";
import { useI18n } from "../../shared/i18n";
import { FieldDescription, FieldLegend, FieldSet } from "@asterism-app/ui/ui/field";
import { RadioGroupItem } from "@asterism-app/ui/ui/radio-group";
import { ChoiceCard, ChoiceCardDescription, ChoiceCardTitle, ChoiceTile, ChoiceTiles, RadioCardGroup } from "@asterism-app/ui/ui/choice-card";
import { Fold, FoldPresence } from "../../shared/fold";
import { ChoiceField, TextField } from "./forms";
import { CredentialField } from "./CredentialField";

type ChoiceSetting = Extract<ProviderSetting, { kind: "choice" }>;
/** A few options stay visible as tiles or cards; longer lists use a select. */
const visibleOptionLimit = 4;

/** Options without explanations are short labels and share one row of tiles; explained options stack as cards. */
function ChoiceSettingField({ setting, value, onChange }: { setting: ChoiceSetting; value: string; onChange(value: string): void }) {
  const i18n = useI18n(), id = useId();
  if (setting.options.length > visibleOptionLimit) {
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
    {explained ? <RadioCardGroup value={value} onValueChange={onChange}>
      {setting.options.map(option => <ChoiceCard key={option.value} htmlFor={`${id}-${option.value}`}
        control={<RadioGroupItem id={`${id}-${option.value}`} value={option.value}
          aria-describedby={option.description ? `${id}-${option.value}-hint` : undefined} />}>
        <ChoiceCardTitle>{i18n.text(option.label)}</ChoiceCardTitle>
        {option.description && <ChoiceCardDescription id={`${id}-${option.value}-hint`}>{i18n.text(option.description)}</ChoiceCardDescription>}
      </ChoiceCard>)}
    </RadioCardGroup> : <ChoiceTiles value={value} onValueChange={onChange}
      aria-describedby={setting.description ? `${id}-hint` : undefined}>
      {setting.options.map(option => <ChoiceTile key={option.value} value={option.value}>{i18n.text(option.label)}</ChoiceTile>)}
    </ChoiceTiles>}
  </FieldSet>;
}

/** Render a provider's declared settings in declaration order; settings that another choice adds or removes fold in and out. */
export function ProviderSettingFields({ settings, values, onValue }: {
  settings: readonly ProviderSetting[];
  values: Readonly<Record<string, string>>;
  onValue(key: string, value: string): void;
}) {
  return <FoldPresence>{settings.map(setting => <Fold key={setting.key}>
    <ProviderSettingField setting={setting} value={values[setting.key]} onChange={value => onValue(setting.key, value)} />
  </Fold>)}</FoldPresence>;
}

/** Secrets edit their saved values in masked inputs. */
function ProviderSettingField({ setting, value, onChange }: { setting: ProviderSetting; value: string | undefined; onChange(value: string): void }) {
  const i18n = useI18n();
  const description = setting.description && i18n.text(setting.description);
  if (setting.kind === "secret") return <CredentialField label={i18n.text(setting.label)}
    required={setting.required} description={description} keyUrl={setting.helpUrl} value={value ?? ""} onChange={onChange} />;
  if (setting.kind === "choice") return <ChoiceSettingField setting={setting} value={value ?? setting.default} onChange={onChange} />;
  return <TextField label={setting.required ? i18n.text(setting.label) : `${i18n.text(setting.label)} · ${i18n.text(providersMessages.optional)}`}
    value={value ?? ""} required={setting.required} hint={description}
    placeholder={setting.placeholder && i18n.text(setting.placeholder)} onChange={onChange} />;
}
