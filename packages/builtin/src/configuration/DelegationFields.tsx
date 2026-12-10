import { useId, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Button, Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, Field, FieldDescription, FieldGroup, FieldLabel, Popover, PopoverTrigger, PopoverContent, ToggleGroup, ToggleGroupItem, ModifiedNote, commonMessages, cn } from "@asterism-app/sdk/ui";
import { agentsMessages } from "../messages/agents";
import styles from "./configuration.module.css";

import shared from "../shared/shared.module.css";
export function DelegationFields({ value, agents, onChange, modified, onRestore }: {
  value: string[] | null; agents: readonly AgentConfiguration[]; onChange(value: string[] | null): void;
  modified: boolean; onRestore(): void;
}) {
  const i18n = useI18n(), id = useId();
  const [open, setOpen] = useState(false);
  const selected = value ?? [];
  const toggle = (agent: string) => onChange(selected.includes(agent) ? selected.filter(item => item !== agent) : [...selected, agent]);
  return <FieldGroup>
    <Field>
      <div className={styles.fieldLabelRow}>
        <FieldLabel id={id}>{i18n.formatMessage(agentsMessages.delegateTargets)}</FieldLabel>
        {modified && <ModifiedNote onRestore={onRestore} />}
      </div>
      <ToggleGroup type="single" variant="segmented" size="sm" value={value === null ? "all" : "allow"} aria-labelledby={id}
        onValueChange={mode => { if (mode) onChange(mode === "all" ? null : selected); }}>
        <ToggleGroupItem value="all">{i18n.formatMessage(agentsMessages.resourcesAll)}</ToggleGroupItem>
        <ToggleGroupItem value="allow">{i18n.formatMessage(agentsMessages.resourcesAllow)}</ToggleGroupItem>
      </ToggleGroup>
      <FieldDescription>{i18n.formatMessage(agentsMessages.delegatesHint)}</FieldDescription>
    </Field>
    {value !== null && <Field>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild><Button type="button" variant="outline" className={styles.pickerTrigger} aria-expanded={open}>
          {i18n.formatMessage(agentsMessages.chooseDelegates)}<ChevronDown data-icon="inline-end" />
        </Button></PopoverTrigger>
        <PopoverContent motionPreset="command" align="start" className={styles.pickerPopover}><Command>
          <CommandInput placeholder={i18n.formatMessage(agentsMessages.searchDelegates)} />
          <CommandList><CommandEmpty>{i18n.formatMessage(commonMessages.noMatches)}</CommandEmpty><CommandGroup>
            {agents.filter(agent => agent.enabled && agent.availableToAgents).map(agent => <CommandItem key={agent.id} value={agent.id} keywords={[agent.description]} onSelect={() => toggle(agent.id)}>
              <span className={styles.pickerOptionText}>
                <span>{agent.id}</span><span className={cn("type-caption", styles.clampedDescription)}>{agent.description}</span>
              </span>
              {selected.includes(agent.id) && <Check aria-label={i18n.formatMessage(agentsMessages.resourceSelected)} />}
            </CommandItem>)}
          </CommandGroup></CommandList>
        </Command></PopoverContent>
      </Popover>
      <FieldDescription>{i18n.formatMessage(agentsMessages.delegatesAllowHint)}</FieldDescription>
      {selected.length > 0 && <ul className={shared.toolStackSpacious}>
        {agents.filter(agent => selected.includes(agent.id)).map(agent => <li key={agent.id} className={styles.selectedItem}>
          <div className={shared.grow}>
            <p className="type-label">{agent.id}{!agent.enabled ? i18n.formatMessage(agentsMessages.disabledSuffix) : !agent.availableToAgents && ` · ${i18n.formatMessage(agentsMessages.userSelectionOnly)}`}</p>
            <p className={cn("type-caption", styles.clampedDescription)}>{agent.description}</p>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => toggle(agent.id)}
            aria-label={i18n.formatMessage(agentsMessages.removeDelegate, { name: agent.id })}><X /></Button>
        </li>)}
      </ul>}
    </Field>}
  </FieldGroup>;
}
