import { CreationForm, Field, FieldLabel, FieldTitle, Input, Alert, AlertDescription, ConfigurationChoice as Choice, cn } from "@asterism-app/sdk/ui";
import { Bot } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useI18n, type CreationInputProps } from "@asterism-app/sdk/renderer";
import type { AgentSelection } from "@asterism-app/builtin-api/contracts";
import { commonMessages } from "../messages/common";
import { creationMessages } from "../messages/creation";
import { useSettingsConfiguration } from "../configuration/renderer-state";
import { ModelChoices } from "../configuration/ModelChoices";
import styles from "./agent.module.css";

/** An unset model or level inherits from the role at each request. */
export function useAgentChoice(initial?: AgentSelection) {
  const i18n = useI18n();
  const id = useId();
  const { snapshot: configuration, readError: error } = useSettingsConfiguration();
  const [role, setRole] = useState<string | null>(initial?.agent ?? null);
  const [model, setModel] = useState(initial?.model ?? null);
  const [thinking, setThinking] = useState(initial?.thinking ?? null);
  const agents = configuration?.agents.filter(item => item.enabled) ?? [];
  const agent = agents.find(item => item.id === role);
  return {
    selection: agent ? { agent: agent.id, model, thinking } : null,
    fields: (busy: boolean) => <Field aria-labelledby={id}>
      <FieldTitle id={id}>{i18n.formatMessage(commonMessages.agent)}</FieldTitle>
      {error && <Alert variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>}
      <div className={cn("surface-group", styles.creationChoices)}>
        <Choice icon={<Bot />} label={i18n.formatMessage(commonMessages.agent)} value={agent?.id ?? i18n.formatMessage(creationMessages.chooseAgent)} disabled={!configuration || busy}
          selected={agent?.id ?? ""} onSelect={setRole} options={agents.map(item => ({ value: item.id, label: item.id }))} />
        <ModelChoices configuration={configuration} agent={role} model={model} thinking={thinking} disabled={busy}
          onModelChange={setModel} onThinkingChange={setThinking} />
      </div>
    </Field>,
  };
}

export function AgentInput({ busy, resolve, cancel, children, disabled }: CreationInputProps<{ selection: AgentSelection; title?: string }> & {
  children?: ReactNode; disabled?: boolean;
}) {
  const i18n = useI18n();
  const { selection, fields } = useAgentChoice();
  const [title, setTitle] = useState("");
  return <CreationForm busy={busy} onCancel={cancel} disabled={disabled || !selection}
    onSubmit={() => resolve({ selection: selection!, ...(title.trim() ? { title: title.trim() } : {}) })}>
    <Field>
      <FieldLabel htmlFor="agent-title">{i18n.formatMessage(commonMessages.name)}</FieldLabel>
      <Input id="agent-title" autoFocus maxLength={160} value={title} onChange={e => setTitle(e.target.value)} />
    </Field>
    {fields(busy)}
    {children}
  </CreationForm>;
}
