import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { applicationStorage } from "../shared/application.ts";
import { canEditModelProviderField, modelReference, modelSchema, modelProviderSchema, sessionEntrySelectionSchema, usageBudgetSchema,
  defaultSessionLifecycle, sessionLifecycleSchema, type SessionLifecycle, type ProviderModel } from "../shared/configuration.ts";
import { mcpSettingsSchema, defaultMcpSettings, shellSettingsSchema, defaultShellSettings, modelCostSchema, webProviderStateSchema, type WebProviderState, messagingConnectionSchema, type MessagingConnection } from "@asterism-app/sdk/contracts";
import { ConfigurationError } from "./errors.ts";
import { providerEditingMessages } from "../shared/provider-editing-messages.ts";
import { configurationVersion } from "../storage/formats.ts";
import { modelOAuthDataSchema } from "./oauth/adapter.ts";

const storedProviderSchema = modelProviderSchema.extend({
  oauthCredential: z.strictObject({ data: modelOAuthDataSchema, reauthorize: z.literal(true).optional() }).optional(),
}).strip();
const storedModelSchema = modelSchema.extend({ cost: modelCostSchema.nullable().default(null) }).strip();
export const disabledSkillSchema = z.strictObject({ source: z.string().min(1), name: z.string().min(1) });
export type DisabledSkill = z.infer<typeof disabledSkillSchema>;
const disabledSkillKey = (item: DisabledSkill): string => `${item.source}\u0000${item.name}`;
const compareStrings = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
/** Models use `<providerId>/<modelId>` identities; other entries use id. */
const keyOf = (item: { id: string } | { providerId: string; modelId: string }): string => "id" in item ? item.id : modelReference(item);
const documentSchema = z.strictObject({
  version: z.literal(configurationVersion),
  mcp: mcpSettingsSchema,
  /** OAuth state the MCP client writes, keyed by server ID. */
  mcpAuthorizations: z.record(z.string(), z.record(z.string(), z.unknown())),
  shell: shellSettingsSchema,
  webProviders: z.array(webProviderStateSchema),
  messagingConnections: z.array(messagingConnectionSchema),
  languageModelProviders: z.array(storedProviderSchema), languageModels: z.array(storedModelSchema),
  disabledSkills: z.array(disabledSkillSchema),
  sessionEntry: sessionEntrySelectionSchema.nullable(),
  sessionLifecycle: sessionLifecycleSchema,
  showUsage: z.boolean(),
  usageBudget: usageBudgetSchema,
}).superRefine((document, context) => {
  for (const key of ["languageModelProviders", "webProviders", "messagingConnections", "languageModels"] as const) {
    const ids = new Set<string>();
    document[key].forEach((item, index) => {
      const key_ = keyOf(item);
      if (ids.has(key_)) context.addIssue({ code: "custom", message: "Duplicate configuration identity.", path: [key, index, "id"] });
      ids.add(key_);
    });
  }
  const disabledSkills = new Set<string>();
  document.disabledSkills.forEach((item, index) => {
    const key = disabledSkillKey(item);
    if (disabledSkills.has(key)) context.addIssue({ code: "custom", message: "Duplicate disabled skill.", path: ["disabledSkills", index] });
    disabledSkills.add(key);
  });
});

type ConfigurationDocument = z.infer<typeof documentSchema>;
export type StoredModelProvider = z.infer<typeof storedProviderSchema>;
const collections = { messaging: "messagingConnections", languageModelProvider: "languageModelProviders", webProvider: "webProviders", languageModel: "languageModels" } as const;
export type ConfigurationKind = keyof typeof collections;
type Entry = { [K in ConfigurationKind]: ConfigurationDocument[(typeof collections)[K]][number] };
type ConfigurationSave =
  | { kind: "messaging"; id: string | null; value: MessagingConnection }
  | { kind: "webProvider"; id: string; value: WebProviderState }
  | { kind: "languageModelProvider"; id: string | null; value: StoredModelProvider }
  | { kind: "languageModel"; id: string | null; value: ProviderModel };

function initialConfiguration(): ConfigurationDocument {
  return { version: configurationVersion, mcp: structuredClone(defaultMcpSettings), mcpAuthorizations: {},
    shell: structuredClone(defaultShellSettings), messagingConnections: [], languageModelProviders: [], webProviders: [], languageModels: [],
    disabledSkills: [],
    sessionEntry: null, sessionLifecycle: structuredClone(defaultSessionLifecycle), showUsage: true, usageBudget: null };
}
/** Locate by old identity and replace; reject new identities that conflict with other entries. */
function upsert<T extends { id: string } | { providerId: string; modelId: string }>(items: T[], previous: string | null, item: T): void {
  const index = previous === null ? -1 : items.findIndex(value => keyOf(value) === previous);
  if (items.some((value, i) => i !== index && keyOf(value) === keyOf(item))) throw new ConfigurationError("conflict", "This ID is already used. Choose another.");
  if (index < 0) items.push(item);
  else items[index] = item;
}

/** Exclusively owned by configuration within one instance; replace the in-memory view only after saving succeeds. Callers do not access the file format. */
export class ConfigurationStore {
  private readonly path: string;
  private document: ConfigurationDocument;
  constructor(root: string) {
    mkdirSync(root, { recursive: true });
    this.path = join(root, applicationStorage.configurationFile);
    let content: string;
    try { content = readFileSync(this.path, "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new ConfigurationError("unavailable", "The application configuration could not be read.");
      // Initialize only when the file is absent; deletions in existing files are not reseeded.
      this.document = initialConfiguration();
      this.commit(this.document);
      return;
    }
    try { this.document = documentSchema.parse(JSON.parse(content)); }
    catch { throw new ConfigurationError("unavailable", "The application configuration is invalid or unsupported. Back up and repair configuration.json before restarting."); }
  }
  mcp() { return structuredClone(this.document.mcp); }
  mcpAuthorization(serverId: string) { return structuredClone(this.document.mcpAuthorizations[serverId] ?? null); }
  setMcpAuthorization(serverId: string, value: Record<string, unknown> | null): void {
    const authorizations = { ...this.document.mcpAuthorizations };
    if (value === null) delete authorizations[serverId]; else authorizations[serverId] = value;
    this.commit({ ...this.document, mcpAuthorizations: authorizations });
  }
  setMcp(value: z.infer<typeof mcpSettingsSchema>) { this.commit({ ...this.document, mcp: value }); }
  shell() { return structuredClone(this.document.shell); }
  setShell(value: z.infer<typeof shellSettingsSchema>) { this.commit({ ...this.document, shell: value }); }
  sessionLifecycle(): SessionLifecycle { return structuredClone(this.document.sessionLifecycle); }
  setSessionLifecycle(value: SessionLifecycle) { this.commit({ ...this.document, sessionLifecycle: value }); }
  showUsage(): boolean { return this.document.showUsage; }
  setShowUsage(value: boolean) { this.commit({ ...this.document, showUsage: value }); }
  usageBudget(): number | null { return this.document.usageBudget; }
  setUsageBudget(value: number | null) { this.commit({ ...this.document, usageBudget: value }); }
  sessionEntry() { return structuredClone(this.document.sessionEntry); }
  selectSessionEntry(value: z.infer<typeof sessionEntrySelectionSchema>) { this.commit({ ...this.document, sessionEntry: value }); }
  disabledSkills(): DisabledSkill[] { return structuredClone(this.document.disabledSkills); }
  setSkillEnabled(source: string, name: string, enabled: boolean): void {
    const exists = this.document.disabledSkills.some(item => item.source === source && item.name === name);
    if (enabled ? !exists : exists) return;
    const disabledSkills = enabled
      ? this.document.disabledSkills.filter(item => !(item.source === source && item.name === name))
      : [...this.document.disabledSkills, { source, name }].sort((a, b) => compareStrings(a.source, b.source) || compareStrings(a.name, b.name));
    this.commit({ ...this.document, disabledSkills });
  }
  list<K extends ConfigurationKind>(kind: K): Entry[K][] {
    return structuredClone(this.document[collections[kind]]) as Entry[K][];
  }
  get<K extends ConfigurationKind>(kind: K, id: string): Entry[K] | null {
    const item = (this.document[collections[kind]] as (Entry[K])[]).find(item => keyOf(item as never) === id);
    return item ? structuredClone(item) as Entry[K] : null;
  }
  save(input: ConfigurationSave): void {
    this.validateEdit(input);
    const next = structuredClone(this.document);
    const { id } = input;
    switch (input.kind) {
      case "messaging": upsert(next.messagingConnections, input.id, input.value); break;
      case "webProvider": upsert(next.webProviders, input.id, input.value); break;
      case "languageModelProvider":
        upsert(next.languageModelProviders, id, input.value);
        // Providers own their models: renaming moves models with them without rewriting saved model references.
        if (id !== null && id !== input.value.id) for (const model of next.languageModels) if (model.providerId === id) model.providerId = input.value.id;
        break;
      case "languageModel": upsert(next.languageModels, id, input.value); break;
    }
    this.commit(next);
  }
  reorderWebProviders(ids: string[]): void {
    const providers = new Map(this.document.webProviders.map(provider => [provider.id, provider]));
    if (ids.length !== providers.size || new Set(ids).size !== ids.length || ids.some(id => !providers.has(id)))
      throw new ConfigurationError("invalid_request", "The order must contain each configured web provider exactly once.");
    const next = structuredClone(this.document);
    next.webProviders = ids.map(id => providers.get(id)!);
    this.commit(next);
  }
  /** Editing restrictions persist with the connection; compare saved values independently of the current preset catalog. */
  private validateEdit(input: ConfigurationSave): void {
    const reject = () => { throw new ConfigurationError("invalid_request",
      "Fixed connection settings cannot be changed.", providerEditingMessages.fixed); };
    if (input.kind === "languageModelProvider" && input.id !== null) {
      const previous = this.get("languageModelProvider", input.id);
      if (!previous) return;
      const fixed = previous.fixedFields ?? [];
      const nextFixed = input.value.fixedFields ?? [];
      if (fixed.length !== nextFixed.length || fixed.some(field => !nextFixed.includes(field))) reject();
      for (const field of fixed) if (!isDeepStrictEqual(previous[field], input.value[field])) reject();
    }
    if (input.kind === "languageModel") {
      const provider = this.get("languageModelProvider", input.value.providerId);
      if (!provider) return;
      if (!canEditModelProviderField(provider, "compaction") && input.value.compaction !== undefined) reject();
      if (canEditModelProviderField(provider, "compatibility")) return;
      const previous = input.id === null ? null : this.get("languageModel", input.id);
      const compatibility = previous?.providerId === provider.id ? previous.compatibility : [];
      if (!isDeepStrictEqual(compatibility, input.value.compatibility)) reject();
    }
  }

  remove(kind: ConfigurationKind, id: string): void {
    const old = this.get(kind, id);
    if (!old) throw new ConfigurationError("not_found", "This configuration no longer exists.");
    const next = structuredClone(this.document);
    // Delete the provider and its models in one save without changing saved session selections.
    switch (kind) {
      case "messaging": next.messagingConnections = next.messagingConnections.filter(item => item.id !== id); break;
      case "webProvider": next.webProviders = next.webProviders.filter(item => item.id !== id); break;
      case "languageModelProvider": next.languageModelProviders = next.languageModelProviders.filter(item => item.id !== id); next.languageModels = next.languageModels.filter(item => item.providerId !== id); break;
      case "languageModel": next.languageModels = next.languageModels.filter(item => modelReference(item) !== id); break;
    }
    this.commit(next);
  }
  /** Save all selections together; existing models retain their values and retries do not overwrite user configuration. */
  addModels(models: ProviderModel[]): void {
    const next = structuredClone(this.document);
    const existing = new Set(next.languageModels.map(modelReference));
    for (const model of models) if (!existing.has(modelReference(model))) {
      next.languageModels.push(model);
      existing.add(modelReference(model));
    }
    if (next.languageModels.length !== this.document.languageModels.length) this.commit(next);
  }
  private commit(raw: ConfigurationDocument): void {
    let next: ConfigurationDocument;
    // Validate the document before writing; failure leaves the current document unchanged.
    try { next = documentSchema.parse(raw); }
    catch (error) {
      if (error instanceof ConfigurationError) throw error;
      throw new ConfigurationError("invalid_request", "Invalid configuration. Check the entered values.");
    }
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", flag: "wx", mode: 0o600, flush: true });
      renameSync(temporary, this.path);
    } catch { throw new ConfigurationError("unavailable", "The application configuration could not be saved."); }
    finally {
      try { rmSync(temporary, { force: true }); }
      catch { console.error("Temporary configuration cleanup failed."); }
    }
    this.document = next;
  }
}
