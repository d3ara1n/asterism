import { Plus, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { AgentConfiguration, AgentOverrides } from "@asterism-app/builtin-api/contracts";
import type { ConfigurationSnapshot } from "./renderer-state";
import { agentsMessages } from "../messages/agents";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { FieldLabel, FieldGroup, Field, FieldDescription } from "@asterism-app/ui/ui/field";
import { Input } from "@asterism-app/ui/ui/input";
import { InputGroup, InputGroupInput, InputGroupAddon, InputGroupButton } from "@asterism-app/ui/ui/input-group";
import { ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { StatusBadge } from "@asterism-app/ui/ui/status";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem, SelectSeparator } from "@asterism-app/ui/ui/select";
import { OptimisticSwitch } from "@asterism-app/ui/ui/optimistic-switch";
import { useOptimisticValue } from "@asterism-app/ui/optimistic-value";
import { Textarea } from "@asterism-app/ui/ui/textarea";
import { useRendererIsland as useIsland, useRendererIslandCancel, useRendererIslandKey } from "@asterism-app/sdk/renderer";
import { Row, Section } from "@asterism-app/ui/settings-layout";
import { Editor, EditorSection, ModifiedNote, OverrideToggleField, ReadStatus } from "@asterism-app/ui/configuration-forms";
import { useConfigurationAction, useSettingsConfiguration } from "./renderer-state";
import { ResourceAccessFields } from "./ResourceAccessFields";
import { DelegationFields } from "./DelegationFields";
import { agentBaseId } from "./layers";

type Base = Omit<AgentConfiguration, "id" | "builtin">;
type Budget = Base["subagent"]["budget"];
const agentIslandKey = (id: string | null) => id === null ? "agent:create" : `agent:item:${id}`;

const NONE = "__none";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const baseOf = (snapshot: ConfigurationSnapshot, agent?: AgentConfiguration): Base => snapshot.defaults.agents[agentBaseId(agent)]!;

/** Override normalization: remove blank text and fields matching built-in values; subagent fields compare individually. */
function normalize(draft: AgentOverrides, base: Base): AgentOverrides {
  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(draft)) {
    if (raw === undefined) continue;
    if (key === "resources" || key === "excludeResources") continue;
    let value = raw;
    if (key === "subagent") {
      const subagent = raw as NonNullable<AgentOverrides["subagent"]>;
      const budget = Object.fromEntries(Object.entries(subagent.budget ?? {})
        .filter(([field, item]) => item !== undefined && item !== base.subagent.budget[field as keyof Budget]));
      const instructions = subagent.instructions;
      const settings = {
        ...(instructions?.trim() && instructions !== base.subagent.instructions ? { instructions } : {}),
        ...(Object.keys(budget).length ? { budget } : {}),
      };
      if (Object.keys(settings).length) result.subagent = settings;
      continue;
    }
    if (typeof value === "string" && !value.trim()) continue;
    if (Array.isArray(value)) value = [...new Set(value.map(item => String(item).trim()).filter(Boolean))];
    if (same(value, base[key as keyof Base])) continue;
    result[key] = value;
  }
  if (draft.resources !== undefined || draft.excludeResources !== undefined) {
    const clean = (items: string[] | null | undefined) => items == null ? null : [...new Set(items.map(item => item.trim()).filter(Boolean))];
    const resources = clean(draft.resources), excludeResources = clean(draft.excludeResources);
    if (!same(resources, base.resources) || !same(excludeResources, base.excludeResources))
      Object.assign(result, { resources, excludeResources });
  }
  return result as AgentOverrides;
}

/* ---------- List ---------- */

export function AgentsSettings() {
  const i18n = useI18n();
  const { snapshot, readError, load } = useSettingsConfiguration();
  const island = useIsland();
  const open = async (id: string | null, origin?: HTMLElement | null) => {
    const opened = await island.open({ key: agentIslandKey(id), label: agentsMessages.agent, origin,
      render: () => <AgentEditor key={id ?? "new"} initialId={id} /> });
    return opened;
  };
  const agents = snapshot?.agents ?? [];
  return <>
    <ReadStatus loaded={!!snapshot} error={readError} onRetry={() => void load()} />
    {snapshot && <DefaultAgentSetting snapshot={snapshot} />}
    <Section title={i18n.formatMessage(agentsMessages.agents)} hint={i18n.formatMessage(agentsMessages.summary)}
      action={<Button size="sm" disabled={!snapshot} onClick={event => open(null, event.currentTarget)}><Plus />{i18n.formatMessage(agentsMessages.addAgent)}</Button>}>
      {snapshot && <ItemGroup className="surface-group">{agents.map((agent, index) =>
        <div key={agent.id}>{index > 0 && <ItemSeparator />}
          <AgentRow agent={agent} snapshot={snapshot} selected={island.has(agentIslandKey(agent.id))} onOpen={origin => open(agent.id, origin)} />
        </div>)}</ItemGroup>}
    </Section>
  </>;
}

function DefaultAgentSetting({ snapshot }: { snapshot: ConfigurationSnapshot }) {
  const i18n = useI18n();
  const { commit } = useConfigurationAction("toast");
  const [defaultAgentId, setDefaultAgentId] = useOptimisticValue(snapshot.defaultAgentId, id => commit({ type: "agent.default", id }));
  const label = i18n.text(agentsMessages.defaultAgentLabel);
  const available = snapshot.agents.filter(agent => agent.enabled);
  const unavailable = !available.some(agent => agent.id === defaultAgentId);
  return <Section title={i18n.text(agentsMessages.defaultAgent)}><ItemGroup className="surface-group"><Row label={label} hint={i18n.text(agentsMessages.defaultAgentHint)}>
    <Select value={defaultAgentId} onValueChange={setDefaultAgentId}>
      <SelectTrigger aria-label={label} className="w-40" aria-invalid={unavailable || undefined}><SelectValue /></SelectTrigger>
      <SelectContent><SelectGroup>
        {unavailable && <SelectItem value={defaultAgentId} disabled>{defaultAgentId} · {i18n.text(agentsMessages.unavailableAgent)}</SelectItem>}
        {available.map(agent => <SelectItem key={agent.id} value={agent.id}>{agent.id}</SelectItem>)}
      </SelectGroup></SelectContent>
    </Select>
  </Row></ItemGroup></Section>;
}

function AgentRow({ agent, snapshot, selected, onOpen }: {
  agent: AgentConfiguration; snapshot: ConfigurationSnapshot; selected: boolean; onOpen: (origin: HTMLElement) => void;
}) {
  const i18n = useI18n();
  const { commit } = useConfigurationAction("toast");
  const setEnabled = (enabled: boolean) => {
    const stored = snapshot.overrides.agents[agent.id] ?? {};
    return commit({ type: "agent.save", id: agent.id, value: { ...normalize({ ...stored, enabled }, baseOf(snapshot, agent)), id: agent.id } });
  };
  const role = agent.modelRole === null ? null : snapshot.roles.find(item => item.id === agent.modelRole);
  return <ListRow selected={selected} inactive={!agent.enabled} onOpen={onOpen}
    title={<>{agent.id}
      {agent.id === snapshot.defaultAgentId && <Badge variant="secondary">{i18n.formatMessage(agentsMessages.default)}</Badge>}
      {!agent.availableToAgents && <Badge variant="secondary">{i18n.formatMessage(agentsMessages.userSelectionOnly)}</Badge>}
    </>}
    description={agent.description}
    trailing={agent.modelRole !== null && !role
      ? <StatusBadge tone="error">{i18n.formatMessage(agentsMessages.unavailableRole)}</StatusBadge>
      : <Badge variant="secondary">{role ? role.id : i18n.formatMessage(agentsMessages.noRole)}</Badge>}
    actions={<OptimisticSwitch aria-label={i18n.formatMessage(agentsMessages.enableAgent, { agent_name: agent.id })} checked={agent.enabled} onCommit={setEnabled} />} />;
}

/* ---------- Shared editor components ---------- */

/** Field label row: shows “Modified · Reset” on the right when the value differs from the built-in value. */
function Label({ htmlFor, children, modified, onRestore }: { htmlFor?: string; children: ReactNode; modified?: boolean; onRestore?: () => void }) {
  return <div className="flex items-center justify-between gap-2">
    <FieldLabel htmlFor={htmlFor}>{children}</FieldLabel>
    {modified && onRestore && <ModifiedNote onRestore={onRestore} />}
  </div>;
}

/**
 * Model role selection: the “None” item uses a sentinel only in the UI and saves as null; default is a real role saved as a normal ID.
 * Disabled roles are omitted from new choices. Existing references to disabled or missing roles remain visible.
 */
function RoleSelect({ id, value, onChange }: { id: string; value: string | null; onChange: (value: string | null) => void }) {
  const i18n = useI18n();
  const { snapshot } = useSettingsConfiguration();
  const roles = snapshot?.roles ?? [];
  const selectable = roles.filter(role => role.enabled);
  const blocked = value !== null ? roles.find(role => role.id === value && !role.enabled) : undefined;
  const missing = value !== null && !roles.some(role => role.id === value);
  return <Select value={value ?? NONE} onValueChange={next => onChange(next === NONE ? null : next)}>
    <SelectTrigger id={id} className="w-full" aria-invalid={missing || !!blocked || undefined}><SelectValue /></SelectTrigger>
    <SelectContent><SelectGroup>
      <SelectItem value={NONE}>{i18n.formatMessage(agentsMessages.none)}</SelectItem>
      {missing && <SelectItem value={value} disabled>{i18n.formatMessage(agentsMessages.unavailableRoleOption)} · {value}</SelectItem>}
      {blocked && <SelectItem value={blocked.id} disabled>{blocked.id}{i18n.formatMessage(agentsMessages.disabledSuffix)}</SelectItem>}
    </SelectGroup><SelectSeparator /><SelectGroup>
      {selectable.map(role => <SelectItem key={role.id} value={role.id}>{role.id}</SelectItem>)}
    </SelectGroup></SelectContent>
  </Select>;
}

/* ---------- Editor ---------- */

function AgentEditor({ initialId }: { initialId: string | null }) {
  const i18n = useI18n();
  const { snapshot } = useSettingsConfiguration();
  const { run, busy, error } = useConfigurationAction("inline");
  const [saving, setSaving] = useState(false);
  const formBusy = busy || saving;
  const island = useIsland();
  useRendererIslandCancel(async () => { await island.close(); });
  const form = useId();
  const ids = { identity: useId(), description: useId(), prompt: useId(), subagent: useId(), role: useId(), requests: useId(), duration: useId() };
  const [id, setId] = useState(initialId);
  useRendererIslandKey(agentIslandKey(id));
  const [slug, setSlug] = useState(initialId ?? "");
  const current = snapshot?.agents.find(agent => agent.id === id);
  // Enabling is an immediate row action; the draft does not hold it, preventing mutual overwrites.
  const strip = ({ enabled: _enabled, ...rest }: AgentOverrides): AgentOverrides => rest;
  const [draft, setDraft] = useState<AgentOverrides>(() => strip(id ? snapshot?.overrides.agents[id] ?? {} : {}));
  if (!snapshot) return null;
  const base = baseOf(snapshot, current);
  const builtin = !!current?.builtin;
  const set = <K extends keyof AgentOverrides>(field: K, next: AgentOverrides[K]) => setDraft(previous => {
    const updated = { ...previous }; if (next === undefined) delete updated[field]; else updated[field] = next; return updated;
  });
  const setInstructions = (next: string | undefined) => setDraft(previous => {
    const subagent = { ...previous.subagent };
    if (next === undefined) delete subagent.instructions; else subagent.instructions = next;
    return { ...previous, subagent };
  });
  const setBudget = (field: keyof Budget, next: number | null | undefined) => setDraft(previous => {
    const budget = { ...previous.subagent?.budget };
    if (next == null) delete budget[field]; else budget[field] = next;
    return { ...previous, subagent: { ...previous.subagent, budget } };
  });
  const effective = <K extends keyof Base>(field: K): Base[K] => (draft[field as keyof AgentOverrides] !== undefined ? draft[field as keyof AgentOverrides] : base[field]) as Base[K];
  const normalized = normalize(draft, base);
  const stored = normalize(strip(id ? snapshot.overrides.agents[id] ?? {} : {}), base);
  const dirty = !current || slug !== id || !same(normalized, stored);
  const modified = (field: keyof AgentOverrides) => field in normalized;
  const budgetModified = (field: keyof Budget) => normalized.subagent?.budget?.[field] !== undefined;
  // Budget values are required: the placeholder shows the inherited value, and Restore removes the override.
  const budgetField = (field: keyof Budget, id: string, label: string, max?: number) =>
    <Field><Label htmlFor={id} modified={budgetModified(field)} onRestore={() => setBudget(field, undefined)}>{label}</Label>
      <Input id={id} type="number" inputMode="numeric" min={1} max={max} step={1} value={draft.subagent?.budget?.[field] ?? ""}
        placeholder={String(base.subagent.budget[field])}
        className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        onChange={event => setBudget(field, event.target.value === "" ? undefined : Number(event.target.value))} /></Field>;

  const examples = effective("examples");
  const resourcePolicy = draft.resources !== undefined || draft.excludeResources !== undefined
    ? { resources: draft.resources ?? null, excludeResources: draft.excludeResources ?? null } : base;
  const restore = (...fields: (keyof AgentOverrides)[]) => setDraft(previous => { const updated = { ...previous }; for (const field of fields) delete updated[field]; return updated; });

  return <Editor form={form} title={current?.id ?? i18n.formatMessage(agentsMessages.newAgent)} description={builtin ? i18n.formatMessage(agentsMessages.builtinAgent) : undefined} dirty={dirty} busy={formBusy} error={error}
    restore={builtin && Object.keys(normalized).length > 0 ? () => setDraft({}) : undefined}
    remove={current && !builtin ? { title: i18n.formatMessage(agentsMessages.deleteTitle),
      description: i18n.formatMessage(agentsMessages.deleteDescription, { current_name: current.id }),
      onConfirm: async () => { const result = await run({ type: "remove", kind: "agent", id: current.id }); if (result?.ok) void island.close({ force: true }); } } : undefined}>
    <form id={form} onSubmit={async event => {
      event.preventDefault();
      if (formBusy) return;
      setSaving(true);
      try {
        const result = await run({ type: "agent.save", id, value: { ...normalized, id: slug,
          ...(current && snapshot.overrides.agents[current.id]?.enabled !== undefined ? { enabled: snapshot.overrides.agents[current.id]!.enabled } : {}) } });
        if (result?.ok && result.savedId) { setId(result.savedId); setSlug(result.savedId); setDraft(strip(result.snapshot.overrides.agents[result.savedId] ?? {})); }
      } finally {
        setSaving(false);
      }
    }}><fieldset disabled={formBusy}>

      <EditorSection title={i18n.formatMessage(agentsMessages.basics)}><FieldGroup>
        <Field><Label htmlFor={ids.identity}>{i18n.formatMessage(agentsMessages.id)}</Label>
          <Input id={ids.identity} value={slug} readOnly={builtin} required maxLength={160} pattern="[a-z0-9]+((_|-)[a-z0-9]+)*" className="font-mono" onChange={event => setSlug(event.target.value)} /></Field>
        <Field><Label htmlFor={ids.description} modified={modified("description")} onRestore={() => restore("description")}>{i18n.formatMessage(agentsMessages.description)}</Label>
          <Textarea id={ids.description} rows={3} value={draft.description ?? ""} placeholder={base.description} onChange={event => set("description", event.target.value)} /></Field>
        <OverrideToggleField label={i18n.formatMessage(agentsMessages.availableToAgents)}
          value={draft.availableToAgents} inherited={base.availableToAgents}
          onChange={value => set("availableToAgents", value)} />
      </FieldGroup></EditorSection>

      <EditorSection title={i18n.formatMessage(agentsMessages.modelRoles)}><FieldGroup>
        <Field><Label htmlFor={ids.role} modified={modified("modelRole")} onRestore={() => restore("modelRole")}>{i18n.formatMessage(agentsMessages.defaultModelRole)}</Label>
          <RoleSelect id={ids.role} value={effective("modelRole")} onChange={next => set("modelRole", next)} />
          <FieldDescription>{i18n.formatMessage(agentsMessages.defaultModelRoleHint)}</FieldDescription></Field>
      </FieldGroup></EditorSection>

      <EditorSection title={i18n.formatMessage(agentsMessages.prompts)}><FieldGroup>
        <Field><Label htmlFor={ids.prompt} modified={modified("systemPrompt")} onRestore={() => restore("systemPrompt")}>{i18n.formatMessage(agentsMessages.systemPrompt)}</Label>
          <Textarea id={ids.prompt} rows={10} className="font-mono text-xs" value={draft.systemPrompt ?? ""} placeholder={base.systemPrompt} onChange={event => set("systemPrompt", event.target.value)} />
          <FieldDescription>{i18n.formatMessage(agentsMessages.systemPromptHint)}</FieldDescription></Field>
        <Field><Label modified={modified("examples")} onRestore={() => restore("examples")}>{i18n.formatMessage(agentsMessages.taskExamples)}</Label>
          {examples.length > 0 && <ol className="flex flex-col gap-2">{examples.map((example, index) => <li key={index}>
            <InputGroup>
              <InputGroupInput aria-label={i18n.formatMessage(agentsMessages.example, { index___1: index + 1 })} value={example}
                onChange={event => set("examples", examples.map((item, at) => at === index ? event.target.value : item))} />
              <InputGroupAddon align="inline-end"><InputGroupButton size="icon-xs" aria-label={i18n.formatMessage(agentsMessages.removeExample)}
                onClick={() => set("examples", examples.filter((_, at) => at !== index))}><X /></InputGroupButton></InputGroupAddon>
            </InputGroup></li>)}</ol>}
          <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => set("examples", [...examples, ""])}><Plus />{i18n.formatMessage(agentsMessages.addExample)}</Button></Field>
      </FieldGroup></EditorSection>

      <EditorSection title={i18n.formatMessage(agentsMessages.resourceAccess)}>
        <ResourceAccessFields value={resourcePolicy} modified={modified("resources") || modified("excludeResources")}
          onRestore={() => restore("resources", "excludeResources")}
          onChange={policy => setDraft(previous => ({ ...previous, ...policy }))} />
      </EditorSection>

      <EditorSection title={i18n.formatMessage(agentsMessages.delegation)}>
        <DelegationFields value={effective("delegates")} agents={snapshot.agents} modified={modified("delegates")}
          onRestore={() => restore("delegates")} onChange={value => set("delegates", value)} />
      </EditorSection>

      <EditorSection collapsible defaultOpen={false} title={i18n.formatMessage(agentsMessages.subagent)} hint={i18n.formatMessage(agentsMessages.subagentHint)}><FieldGroup>
        <Field><Label htmlFor={ids.subagent} modified={normalized.subagent?.instructions !== undefined} onRestore={() => setInstructions(undefined)}>{i18n.formatMessage(agentsMessages.subagentInstructions)}</Label>
          <Textarea id={ids.subagent} rows={10} className="font-mono text-xs" value={draft.subagent?.instructions ?? ""} placeholder={base.subagent.instructions}
            onChange={event => setInstructions(event.target.value)} />
          <FieldDescription>{i18n.formatMessage(agentsMessages.subagentInstructionsHint)}</FieldDescription></Field>
        {budgetField("maxRequests", ids.requests, i18n.formatMessage(agentsMessages.maximumRequests))}
        {budgetField("maxDurationSeconds", ids.duration, i18n.formatMessage(agentsMessages.maximumDuration), 2147483)}
      </FieldGroup></EditorSection>

    </fieldset></form>
  </Editor>;
}
