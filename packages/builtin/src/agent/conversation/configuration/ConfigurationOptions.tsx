import { TooltipHint, commonMessages, Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, cn } from "@asterism-app/sdk/ui";
import { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { configurationMessages } from "../../../messages/configuration";
import shared from "../../../shared/shared.module.css";
import styles from "./configuration.module.css";

export interface ConfigurationChoice {
  value: string;
  label: string;
  description?: string;
  keywords?: string[];
  navigation?: boolean;
}

/** Local selection list shared by configuration pages; browsing highlights and saved selections are represented separately. */
export function ConfigurationOptions({ label, options, selected, initialActive = selected, active, disabled, searchPlaceholder, onSelect, onActiveChange, fill = false, showDescriptionTooltip = false }: {
  label: string; options: ConfigurationChoice[]; selected: string; initialActive?: string; disabled: boolean; searchPlaceholder?: string;
  active?: string;
  onSelect(value: string): void;
  onActiveChange?(value: string): void;
  fill?: boolean;
  showDescriptionTooltip?: boolean;
}) {
  const i18n = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [localActive, setLocalActive] = useState(initialActive);
  useLayoutEffect(() => { (input.current ?? list.current)?.focus({ preventScroll: true }); }, []);
  return <Command label={label} value={active ?? localActive} onValueChange={value => {
    if (active === undefined) setLocalActive(value);
    onActiveChange?.(value);
  }} loop className={shared.fillY} aria-busy={disabled}>
    {searchPlaceholder && <CommandInput ref={input} placeholder={searchPlaceholder} />}
    <CommandList animateHeight={false} ref={list} label={label} className={cn(styles.optionsList, fill && styles.optionsListFill)}>
      <CommandEmpty>{i18n.text(commonMessages.noMatches)}</CommandEmpty>
      <CommandGroup>
        {options.map(option => <CommandItem key={option.value} value={option.value}
          keywords={[option.label, option.description ?? "", ...(option.keywords ?? [])]}
          disabled={disabled} onSelect={() => onSelect(option.value)}>
          <span className={styles.optionText}>
            <span className={styles.wrapAnywhere}>{option.label}</span>
            {option.description && <TooltipHint content={showDescriptionTooltip ? option.description : undefined}>
              <span className={cn("type-caption", styles.optionDescription)}>{option.description}</span>
            </TooltipHint>}
          </span>
          {option.navigation ? <ChevronRight aria-hidden="true" className={styles.optionEndIcon} />
            : <Check aria-hidden="true" className={cn(styles.optionEndIcon, selected !== option.value && styles.optionCheckHidden)} />}
          {selected === option.value && <span className={shared.srOnly}>{i18n.text(configurationMessages.selected)}</span>}
        </CommandItem>)}
      </CommandGroup>
    </CommandList>
  </Command>;
}
