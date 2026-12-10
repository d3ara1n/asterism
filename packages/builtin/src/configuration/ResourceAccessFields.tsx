import { useId, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import { useI18n, useRendererResources } from "@asterism-app/sdk/renderer";
import { Button, Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet, Popover, PopoverTrigger, PopoverContent, ToggleGroup, ToggleGroupItem, ModifiedNote, commonMessages, cn } from "@asterism-app/sdk/ui";
import { agentsMessages } from "../messages/agents";
import shared from "../shared/shared.module.css";
import styles from "./configuration.module.css";

type Policy = Pick<AgentConfiguration, "resources" | "excludeResources">;
export function ResourceAccessFields({ value, onChange, modified, onRestore }: {
  value: Policy; onChange(value: Policy): void; modified: boolean; onRestore(): void;
}) {
  const i18n = useI18n(), catalog = useRendererResources(), id = useId();
  const [open, setOpen] = useState(false);
  const mode = value.resources !== null ? "allow" : value.excludeResources !== null ? "exclude" : "all";
  const selected = value.resources ?? value.excludeResources ?? [];
  const known = catalog.list();
  const setList = (items: string[]) => onChange(mode === "allow"
    ? { resources: items, excludeResources: null } : { resources: null, excludeResources: items });
  const toggle = (kind: string) => setList(selected.includes(kind) ? selected.filter(item => item !== kind) : [...selected, kind]);
  return <FieldGroup>
    <Field>
      <div className={styles.fieldLabelRow}>
        <FieldLabel id={`${id}-mode`}>{i18n.formatMessage(agentsMessages.resourceAccessMode)}</FieldLabel>
        {modified && <ModifiedNote onRestore={onRestore} />}
      </div>
      <ToggleGroup type="single" variant="segmented" size="sm" value={mode} aria-labelledby={`${id}-mode`}
        onValueChange={next => {
          if (next) onChange({ resources: next === "allow" ? selected : null, excludeResources: next === "exclude" ? selected : null });
        }}>
        <ToggleGroupItem value="all">{i18n.formatMessage(agentsMessages.resourcesAll)}</ToggleGroupItem>
        <ToggleGroupItem value="allow">{i18n.formatMessage(agentsMessages.resourcesAllow)}</ToggleGroupItem>
        <ToggleGroupItem value="exclude">{i18n.formatMessage(agentsMessages.resourcesExclude)}</ToggleGroupItem>
      </ToggleGroup>
      <FieldDescription>{i18n.formatMessage(agentsMessages.resourceAccessHint)}</FieldDescription>
    </Field>
    {mode !== "all" && <FieldSet>
      <FieldLegend variant="label">{i18n.formatMessage(mode === "allow" ? agentsMessages.allowedResourceTypes : agentsMessages.excludedResourceTypes)}</FieldLegend>
      <FieldDescription>{i18n.formatMessage(mode === "allow" ? agentsMessages.resourcesAllowHint : agentsMessages.resourcesExcludeHint)}</FieldDescription>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className={styles.pickerTrigger} aria-expanded={open}>
            {i18n.formatMessage(agentsMessages.chooseResourceTypes)}<ChevronDown data-icon="inline-end" />
          </Button>
        </PopoverTrigger>
        <PopoverContent motionPreset="command" align="start" className={styles.pickerPopover}>
          <Command>
            <CommandInput placeholder={i18n.formatMessage(agentsMessages.searchResourceTypes)} />
            <CommandList>
              <CommandEmpty>{i18n.formatMessage(commonMessages.noMatches)}</CommandEmpty>
              <CommandGroup>
                {known.map(resource => <CommandItem key={resource.kind} value={resource.kind} keywords={[i18n.text(resource.label)]}
                  onSelect={() => toggle(resource.kind)}>
                  <span aria-hidden="true">{resource.icon}</span>
                  <span className={styles.pickerOptionText}>
                    <span>{i18n.text(resource.label)}</span>
                    <span className={cn("type-caption", shared.breakAll)}>{resource.kind}</span>
                  </span>
                  {selected.includes(resource.kind) && <Check aria-label={i18n.formatMessage(agentsMessages.resourceSelected)} />}
                </CommandItem>)}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected.length > 0 && <ul className={shared.toolStackSpacious}>
        {known.filter(resource => selected.includes(resource.kind)).map(resource => {
          const { kind } = resource;
          const name = i18n.text(resource.label);
          return <li key={kind} className={styles.selectedItem}>
            <span aria-hidden="true">{resource.icon}</span>
            <div className={shared.grow}>
              <p className="type-label">{name}</p>
              <p className={cn("type-caption", shared.breakAll)}>{kind}</p>
            </div>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => toggle(kind)}
              aria-label={i18n.formatMessage(agentsMessages.removeResourceType, { name })}><X /></Button>
          </li>;
        })}
      </ul>}
    </FieldSet>}
  </FieldGroup>;
}
