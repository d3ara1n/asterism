import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";

import { availableThinkingLevels, modelReference, type ThinkingLevel } from "@asterism-app/sdk/contracts";
import type { ModelRole, ModelRoleOverrides } from "@asterism-app/builtin-api/contracts";
import type { ConfigurationSnapshot, ProviderModel } from "./renderer-state";
import { rolesMessages } from "../messages/roles";
import { modelSelectionMessages, thinkingLabels } from "@asterism-app/ui/messages/model-selection";
import { useI18n } from "@asterism-app/sdk/renderer";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { Input } from "@asterism-app/ui/ui/input";
import { FieldGroup, Field, FieldLabel, FieldDescription } from "@asterism-app/ui/ui/field";
import { ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem, SelectGroup, SelectSeparator, SelectLabel } from "@asterism-app/ui/ui/select";
import { OptimisticSwitch } from "@asterism-app/ui/ui/optimistic-switch";
import { useOptimisticValue } from "@asterism-app/ui/optimistic-value";
import { cn } from "@asterism-app/ui/utils";
import { useRendererIsland as useIsland, useRendererIslandCancel, useRendererIslandKey } from "@asterism-app/sdk/renderer";
import { Section } from "@asterism-app/ui/settings-layout";
import { Editor, TextField, ReadStatus } from "@asterism-app/ui/configuration-forms";
import { useConfigurationAction, useSettingsConfiguration } from "./renderer-state";
import { roleBaseId } from "./layers";

const roleIslandKey = (id: string | null) => id === null ? "role:create" : `role:item:${id}`;

const UNSET = "__unset";
/** Remove overrides when role values equal built-in values; the UI shows only effective values. */
const toOverride = <T,>(next: T, inherited: T): T | undefined => next === inherited ? undefined : next;

/** Inline model selection: unset means null; invalid references receive a separate warning. */
function ModelSelect({ value, onCommit, disabled }: { value: string | null; onCommit: (value: string | null) => Promise<unknown>; disabled?: boolean }) {
  const i18n = useI18n();
  const { snapshot } = useSettingsConfiguration();
  const [optimistic, setOptimistic] = useOptimisticValue(value, onCommit);
  if (!snapshot) return null;
  const missing = optimistic !== null && !snapshot.languageModels.some(model => modelReference(model) === optimistic);
  return <Select value={optimistic ?? UNSET} disabled={disabled} onValueChange={next => setOptimistic(next === UNSET ? null : next)}>
    <SelectTrigger size="sm" className="w-48" aria-invalid={missing || undefined} aria-label={i18n.formatMessage(rolesMessages.model)}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value={UNSET}>{i18n.formatMessage(rolesMessages.noModel)}</SelectItem>
      {missing && <SelectItem value={optimistic} disabled>{i18n.formatMessage(rolesMessages.unavailableModel)}</SelectItem>}
      {snapshot.languageModelProviders.map(provider => {
        const models = snapshot.languageModels.filter(model => model.providerId === provider.id);
        if (!models.length) return null;
        return <SelectGroup key={provider.id}><SelectSeparator /><SelectLabel>{provider.name}</SelectLabel>
          {models.map(model => <SelectItem key={modelReference(model)} value={modelReference(model)} className={cn(!(model.enabled && provider.enabled) && "text-muted-foreground")}>
            {model.name}{model.enabled && provider.enabled ? "" : i18n.formatMessage(rolesMessages.disabledSuffix)}</SelectItem>)}
        </SelectGroup>;
      })}
    </SelectContent>
  </Select>;
}
function ThinkingSelect({ value, model, onCommit, disabled }: { value: ThinkingLevel | null; model: ProviderModel | null; onCommit: (value: ThinkingLevel | null) => Promise<unknown>; disabled?: boolean }) {
  const i18n = useI18n();
  const [optimistic, setOptimistic] = useOptimisticValue(value, onCommit);
  const levels = availableThinkingLevels(model);
  const unsupported = model?.capabilities.reasoning === false;
  return <Select value={optimistic ?? UNSET} disabled={disabled || unsupported} onValueChange={next => setOptimistic(next === UNSET ? null : next as ThinkingLevel)}>
    <SelectTrigger size="sm" className="w-32" aria-label={i18n.formatMessage(rolesMessages.thinkingLevel)}>
      <SelectValue>{unsupported ? i18n.text(modelSelectionMessages.thinkingUnsupported)
        : optimistic === null ? i18n.text(modelSelectionMessages.providerDefault) : i18n.text(thinkingLabels[optimistic])}</SelectValue>
    </SelectTrigger>
    <SelectContent>
      <SelectItem value={UNSET}>{i18n.text(modelSelectionMessages.providerDefault)}</SelectItem>
      <SelectSeparator />
      {levels.map(level => <SelectItem key={level} value={level}>{i18n.text(thinkingLabels[level])}</SelectItem>)}
    </SelectContent>
  </Select>;
}

export function RolesSettings() {
  const i18n = useI18n();
  const { snapshot, readError, load } = useSettingsConfiguration();
  const island = useIsland();
  const open = async (id: string | null, origin?: HTMLElement | null) => {
    const opened = await island.open({ key: roleIslandKey(id), label: rolesMessages.modelRole, origin,
      render: () => <RoleEditor key={id ?? "new"} initialId={id} /> });
    return opened;
  };
  const roles = snapshot?.roles ?? [];
  return <Section title={i18n.formatMessage(rolesMessages.modelRoles)} hint={i18n.formatMessage(rolesMessages.summary)}
    action={<Button size="sm" disabled={!snapshot} onClick={event => open(null, event.currentTarget)}><Plus />{i18n.formatMessage(rolesMessages.addRole)}</Button>}>
    <ReadStatus loaded={!!snapshot} error={readError} onRetry={() => void load()} />
    {snapshot && <ItemGroup className="surface-group">{roles.map((role, index) =>
      <div key={role.id}>{index > 0 && <ItemSeparator />}
        <RoleRow role={role} snapshot={snapshot} selected={island.has(roleIslandKey(role.id))} onOpen={origin => open(role.id, origin)} />
      </div>)}</ItemGroup>}
  </Section>;
}

function RoleRow({ role, snapshot, selected, onOpen }: {
  role: ModelRole; snapshot: ConfigurationSnapshot; selected: boolean; onOpen: (origin: HTMLElement) => void;
}) {
  const i18n = useI18n();
  const { commit } = useConfigurationAction("toast");
  const currentOverrides = snapshot.overrides.roles[role.id];
  const overridesRef = useRef(currentOverrides);
  const seenOverridesRef = useRef(currentOverrides);
  if (seenOverridesRef.current !== currentOverrides) {
    seenOverridesRef.current = currentOverrides;
    overridesRef.current = currentOverrides;
  }
  const base = snapshot.defaults.roles[roleBaseId(role)]!;
  const baseRef = useRef(base);
  baseRef.current = base;
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  // Inline changes save immediately: serialize single-field patches against the latest persisted overrides so rapid multi-control edits do not overwrite each other.
  const patch = <K extends keyof ModelRoleOverrides>(field: K, next: ModelRoleOverrides[K]) => {
    const task = queueRef.current.then(async () => {
      const overrides = { ...overridesRef.current };
      const value = toOverride(next, baseRef.current[field as keyof typeof baseRef.current] as ModelRoleOverrides[K]);
      if (value === undefined) delete overrides[field]; else overrides[field] = value;
      const result = await commit({ type: "role.save", id: role.id, value: { ...overrides, id: role.id } });
      if (result?.ok) overridesRef.current = result.snapshot.overrides.roles[role.id];
    });
    queueRef.current = task.catch(() => {});
    return task;
  };
  return <ListRow buttonProps={{ className: "min-w-48" }} selected={selected} inactive={!role.enabled} onOpen={onOpen}
    title={role.id}
    description={role.description}
    actions={<>
      <ModelSelect value={role.model} onCommit={next => patch("model", next)} />
      <ThinkingSelect value={role.thinking} model={snapshot.languageModels.find(model => modelReference(model) === role.model) ?? null}
        onCommit={next => patch("thinking", next)} />
      <OptimisticSwitch aria-label={i18n.formatMessage(rolesMessages.enableRole, { role_name: role.id })} checked={role.enabled} onCommit={next => patch("enabled", next)} />
    </>} />;
}
/** Details contain only infrequent fields; model, thinking, and enabling are immediate inline actions excluded from the draft to prevent mutual overwrites. */
function RoleEditor({ initialId }: { initialId: string | null }) {
  const i18n = useI18n();
  const slugField = useId(), form = useId();
  const { snapshot } = useSettingsConfiguration();
  const { run, busy, error } = useConfigurationAction("inline");
  const [saving, setSaving] = useState(false);
  const formBusy = busy || saving;
  const island = useIsland();
  useRendererIslandCancel(async () => { await island.close(); });
  const [id, setId] = useState(initialId);
  useRendererIslandKey(roleIslandKey(id));
  const [slug, setSlug] = useState(initialId ?? "");
  const current = snapshot?.roles.find(role => role.id === id);
  const stored = id ? snapshot?.overrides.roles[id] ?? {} : {};
  const pick = (overrides: ModelRoleOverrides) => ({ description: overrides.description });
  const [value, setValue] = useState(() => pick(stored));
  const base = snapshot?.defaults.roles[roleBaseId(current)];
  if (!base || !snapshot) return null;
  const dirty = !current || slug !== id || JSON.stringify(pick(stored)) !== JSON.stringify(value);
  const users = current ? snapshot.agents.filter(agent => agent.modelRole === current.id) : [];
  return <Editor form={form} title={current?.id ?? i18n.formatMessage(rolesMessages.newRole)} description={current?.builtin ? i18n.formatMessage(rolesMessages.builtinRole) : undefined} dirty={dirty} busy={formBusy} error={error}
    remove={current && !current.builtin ? { title: i18n.formatMessage(rolesMessages.deleteTitle),
      description: i18n.formatMessage(rolesMessages.deleteDescription, { current_name: current.id }),
      onConfirm: async () => { const result = await run({ type: "remove", kind: "role", id: current.id }); if (result?.ok) void island.close({ force: true }); } } : undefined}>
    <form id={form} onSubmit={async event => {
      event.preventDefault();
      if (formBusy) return;
      setSaving(true);
      try {
        const latest = id ? snapshot.overrides.roles[id] ?? {} : {};
        const next: ModelRoleOverrides = { ...latest };
        if (value.description === undefined) delete next.description;
        else next.description = value.description;
        const result = await run({ type: "role.save", id, value: { ...next, id: slug } });
        if (result?.ok && result.savedId) { setId(result.savedId); setSlug(result.savedId); setValue(pick(result.snapshot.overrides.roles[result.savedId]!)); }
      } finally {
        setSaving(false);
      }
    }}><fieldset disabled={formBusy}><FieldGroup>
      <Field><FieldLabel htmlFor={slugField}>{i18n.formatMessage(rolesMessages.id)}</FieldLabel>
        <Input id={slugField} value={slug} readOnly={current?.builtin} required maxLength={160} pattern="[a-z0-9]+((_|-)[a-z0-9]+)*" className="font-mono" onChange={event => setSlug(event.target.value)} /></Field>
      <TextField label={i18n.formatMessage(rolesMessages.purpose)} value={value.description ?? ""} placeholder={base.description} onChange={next => setValue(v => ({ ...v, description: next || undefined }))} multiline
        hint={current?.builtin ? i18n.formatMessage(rolesMessages.purposeHint) : undefined} />
      {current && <Field><FieldLabel>{i18n.formatMessage(rolesMessages.usedBy)}</FieldLabel>
        {users.length ? <ul className="flex flex-wrap gap-1.5" aria-label={i18n.formatMessage(rolesMessages.agentsUsingRole)}>
          {users.map(agent => <li key={agent.id}><Badge variant="secondary" className="gap-1">
            {agent.id}
            {agent.modelRole !== current.id && <span className="text-muted-foreground">· {i18n.formatMessage(rolesMessages.fallback)}</span>}
          </Badge></li>)}
        </ul> : <FieldDescription>{i18n.formatMessage(rolesMessages.noAgentsUsingRole)}</FieldDescription>}
      </Field>}
    </FieldGroup></fieldset></form>
    {!current && <p className="type-caption mt-4">{i18n.formatMessage(rolesMessages.chooseModelHint)}</p>}
  </Editor>;
}
