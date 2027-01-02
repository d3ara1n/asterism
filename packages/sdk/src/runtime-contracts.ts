import type { TransformerContract, TransformerContribution, TransformerDirectory } from "./transformers.ts";
/** Backend interfaces shared by plugins and the host; the host implements storage, transactions, and authorization. */
import type { UiText } from "./i18n.ts";
import type { CardAppearance } from "./card.ts";
import type { ConfigContract } from "./config.ts";
import type { DatabaseSync } from "node:sqlite";
import type { Json } from "./json.ts";
import type { PluginNamespace } from "./plugin.ts";
import type { ResourceContract, ImplementationContract, ToolInput } from "./module-contract.ts";
import type { DataContract, Presentation } from "./presentation.ts";
import type { RecordContract, SessionRecord } from "./records.ts";
import type { EventContract, PluginEvents } from "./events.ts";
import type { ToolCompletion, ToolInvocationInfo, ToolModelOutput } from "./tool-result.ts";
import type { PluginConfig, PluginLogger, PluginSecrets, PluginTasks } from "./runtime.ts";
import type { ModelMediaModality } from "./model-catalog.ts";
import type { LanguageModelServices } from "./models.ts";
import type { UsageSubject } from "./usage-subjects.ts";
import type { ResourceRef, ResourceSnapshot, SessionSnapshot } from "./workspace.ts";
import type { ActionContract, CreationContract } from "./commands.ts";
import type { ObjectReader, ObjectExecutor, SessionExecutor } from "./objects.ts";
import type { ContentReader, ContentScope } from "./content-runtime.ts";
import type { PluginCalls } from "./calls.ts";
import type { PluginEntries } from "./entries.ts";
import type { CallContribution } from "./runtime-calls.ts";
import type { EntryContribution } from "./runtime-entries.ts";
import type { HeadlessCommandContribution } from "./runtime-headless-commands.ts";
import type { ChannelContribution } from "./runtime-channels.ts";
import type { TopLevelTool } from "./runtime-tools.ts";
import type { LanguageModelProviderServices } from "./runtime-model-providers.ts";
import type { UsageProviderServices, UsageProvider, UsageServices, LanguageModelProviderUsage } from "./runtime-usage.ts";
import type { WebServices, WebProviderServices, WebProviderDefinition } from "./runtime-web.ts";
import type { MessagingServices, MessagingProviderDefinition } from "./runtime-messaging.ts";
import type { LanguageModelProviderPresetContribution } from "./model-provider.ts";
import type { AgentCatalog, AgentSkillDeclaration, AgentInstructionDeclaration, ResourceSkillDeclaration } from "./runtime-agent-catalog.ts";
import type { SessionServices } from "./runtime-sessions.ts";
export type * from "./objects.ts";
export type { ResourceRef, ResourceCreationResult, ResourceSnapshot, SessionSnapshot } from "./workspace.ts";

/**
 * A lifetime signals termination before awaiting cleanup in reverse registration order.
 * Object removal, session sleep or archival, and application exit all end the object's attachment lifetime.
 * Object cleanup runs after owned tasks settle and before plugin cleanup. Tasks must respond to their
 * own cancellation signals rather than waiting for object cleanup to stop them.
 */
export interface Lifetime {
  readonly signal: AbortSignal;
  /** Register cleanup; throws unavailable if the scope has ended. Cleanup failures are only logged and do not block remaining cleanup. */
  defer(cleanup: () => void | Promise<void>): void;
}
export interface PluginContext {
  readonly transformers: TransformerDirectory;
  readonly mcp: import("./runtime-mcp.ts").McpServices;
  readonly oauth: import("./runtime-oauth.ts").OAuthServices;
  readonly shell: import("./runtime-shell.ts").ShellServices;
  readonly application: import("./runtime-application.ts").ApplicationIdentity;
  readonly manual: import("./runtime-application.ts").ManualCatalog;
  readonly id: string;
  /** Plugin-level lifecycle: lasts as long as the host runtime instance; shared plugin services such as connection pools, subscriptions, and public registrations belong here. */
  readonly lifetime: Lifetime;
  readonly sessions: SessionServices;
  readonly dir: string;
  /** Reconstructible data in the application data root, excluded from recovery points. */
  readonly cacheDir: string;
  /** Plugin-specific system temporary path. Create it as needed; files may disappear and are not backed up. */
  readonly tempDir: string;
  /** Resolve a package-relative asset, independently of writable plugin data. */
  readonly assets: { path(relativePath: string): string };
  readonly agentCatalog: AgentCatalog;
  readonly log: PluginLogger;
  readonly ipc: { readonly events: PluginEvents; readonly calls: PluginCalls; readonly entries: PluginEntries };
  config<T extends Json>(contract: ConfigContract<T>): PluginConfig<T>;
  readonly secrets: PluginSecrets;
  db(): DatabaseSync;
  readonly tasks: PluginTasks;
  readonly deadlines: import("./runtime-deadlines.ts").DeadlineServices;
  readonly languageModels: LanguageModelServices;
  readonly execution: import("./runtime-execution.ts").ExecutionServices;
  readonly content: import("./content-runtime.ts").ContentServices;
  readonly files: import("./runtime-files.ts").FileServices;
  readonly languageModelProviders: LanguageModelProviderServices;
  readonly usageProviders: UsageProviderServices;
  readonly usages: UsageServices;
  readonly languageModelProviderUsage: LanguageModelProviderUsage;
  readonly webProviders: WebProviderServices;
  readonly web: WebServices;
  readonly webSurfaces: import("./runtime-web-surfaces.ts").WebSurfaceServices;
  readonly messaging: MessagingServices;
  readonly telemetry: import("./runtime-telemetry.ts").TelemetryServices;
  session(id: string): SessionExecutor;
  /** Obtain an object handle using a named resource contract; the host validates plugin ownership of the contract, object existence, and matching type, and stamps records accordingly. */
  object<S extends Json>(sessionId: string, contract: ResourceContract<S>, id: string): ObjectExecutor;
}
export interface SessionCommitted {
  readonly snapshot: SessionSnapshot;
  readonly records: readonly SessionRecord[];
  readonly session: SessionExecutor;
}
/** Fixed snapshot after the execution cursor changes; ordinary appends and explicit cursor selection use the same shape, while panel candidate selection does not trigger it. */
export interface SessionCursorChanged {
  readonly snapshot: SessionSnapshot;
  readonly session: SessionExecutor;
}
export interface SessionObserver {
  readonly id: string;
  committed?(event: SessionCommitted): undefined;
  /** Existing operation records received their final outputs; their positions and the cursor are unchanged. */
  completed?(event: SessionCommitted): undefined;
  cursorChanged?(event: SessionCursorChanged): undefined;
}
export type Preparation<C extends Json = Json> =
  | { action: "accept" }
  | { action: "replace"; input: C }
  | { action: "reject"; code: string; message: string; display?: UiText };
/** Preparation context: the resource's own preparation can read and write content in this scope, while external preparers can only read; neither modifies session data. */
export interface CreationPreparation { readonly signal: AbortSignal; readonly content: ContentScope }
export interface ActionPreparation extends CreationPreparation { readonly object: ObjectReader }
export interface ExternalPreparation { readonly signal: AbortSignal; readonly object: ObjectReader; readonly content: ContentReader }
export interface CommandPreparer<O extends Json = Json, I = unknown> {
  readonly id: string;
  readonly contract: ActionContract<I, O>;
  prepare(input: O, context: ExternalPreparation): Preparation<I & Json> | Promise<Preparation<I & Json>>;
}
export interface CreationContribution {
  readonly contract: CreationContract<unknown>;
  prepare?(input: Json, context: CreationPreparation): Preparation | Promise<Preparation>;
  create(input: Json, object: ObjectExecutor): { title: string; data: Json };
}
export interface ActionContribution {
  readonly contract: ActionContract<unknown>;
  prepare?(input: Json, context: ActionPreparation): Preparation | Promise<Preparation>;
  execute(input: Json, object: ObjectExecutor, signal: AbortSignal): Promise<void>;
}
/** A live runtime instance whose termination needs user confirmation. */
export interface ResourceDisposalWarning {
  readonly resource: ResourceRef;
  readonly warning: UiText;
}
export interface ResourceContribution {
  readonly resource: ResourceContract;
  /** Cross-operation usage facts shared by this kind, shown only in default resource inspection. */
  readonly guidelines?: readonly string[];
  /** Geometry declarations for backend placement, shared with ResourceDescription and cardRenderer. */
  readonly card?: CardAppearance;
  readonly records: readonly RecordContract[];
  /** Opt into templates that copy encoded resource state and only these current-data contracts, preserving their values under new host identities. */
  readonly template?: {
    readonly current: readonly DataContract[];
    /** Omit the source title when saving; generate a title for each template instance, overriding any previously saved title. */
    createTitle?(): string;
    /** Export the creation state saved into a template from the current timeline path instead of copying the original creation record verbatim. */
    capture?(resource: ResourceSnapshot, object: ObjectReader): Json;
  };
  /** Declare that this resource can receive links; independent of Agent domain types. */
  readonly links?: { receive: boolean };
  readonly creation?: CreationContribution;
  readonly actions?: readonly ActionContribution[];
  project(resource: ResourceSnapshot, object: ObjectReader): Presentation;
  inspect(resource: ResourceSnapshot, object: ObjectReader): Promise<Json>;
  /** Resolve a file address against this resource at consumption time; consumers need no link or registration of the reference. */
  openFile?(resource: ResourceSnapshot, locator: Json, context: { object: ObjectReader; signal: AbortSignal }): AsyncIterable<Uint8Array>;
  /**
   * Enumerate warnings from this backend's live instances without restoring saved resources.
   * The host selects affected identities and resolves their current titles. Does not perform cleanup.
   */
  disposalWarnings?(): readonly ResourceDisposalWarning[];
  /**
   * Called synchronously when an object enters the current set through startup, creation, restoration, or rewinding.
   * Removal ends discovery and cancels owned tasks/model requests immediately; attachment lifetime cleanup follows captured request holds.
   * Archival and exit cancel session work before cleanup.
   * Register cleanup here for external instances owned exclusively by the object.
   */
  attach?(resource: ResourceSnapshot, object: ObjectReader, lifetime: Lifetime): void;
}
type OptionalData<T, D> = T extends unknown ? Omit<T, "data"> & { data?: D | null } : never;
export type CallResult<D extends Json = Json> =
  | { kind: "succeeded"; data: D; reports?: readonly Presentation[] }
  | { kind: "partial"; data: D; message: string; reports?: readonly Presentation[] }
  | OptionalData<Exclude<ToolCompletion, { kind: "succeeded" | "partial" }>, D>;
export type PreparedResult = CallResult & ToolInvocationInfo;
/** Tool caller identity captured at the request boundary; carries neither private resource state nor operation permissions. */
export type ToolCaller = Readonly<Pick<ResourceSnapshot, "ref" | "title"> & {
  agent?: string;
  /** Paradigm-supplied binding, independent of the access owner, role and provider call ID. */
  executionId?: string;
  modelInputModalities?: readonly ModelMediaModality[];
}>;
export interface ToolInvocation extends ToolInvocationInfo {
  effect: "read" | "write";
  /** Sequential operations share submission order; parallel operations can overlap either lane. */
  execution: "parallel" | "sequential";
  execute(signal: AbortSignal, publish?: (data: Json) => void, recordUsage?: (subject: UsageSubject) => void): Promise<CallResult>;
  toModel?(data: Json): ToolModelOutput;
}
export interface ToolContribution {
  readonly contract: ImplementationContract<Json, ToolInput, ToolInput, Json>;
  /** Bind resource-specific access and configuration at the model request boundary. The returned contribution handles that request's calls. */
  capture?(resource: ResourceSnapshot, object: ObjectReader, caller: ToolCaller): ToolContribution;
  /** Validate raw input before execution. Structured inputs use target and args; freeform uses a null target and the exact text in args. */
  prepare(resource: ResourceSnapshot, object: ObjectExecutor, target: Json, args: Json, caller: ToolCaller, interactive: boolean): ToolInvocation | PreparedResult;
}
export interface ModuleContribution {
  agentSkills?: readonly AgentSkillDeclaration[];
  resourceSkills?: readonly ResourceSkillDeclaration[];
  agentInstructions?: readonly AgentInstructionDeclaration[];
  webProviders?: readonly WebProviderDefinition[];
  messagingProviders?: readonly MessagingProviderDefinition[];
  usageProviders?: readonly UsageProvider[];
  languageModelProviderPresets?: readonly LanguageModelProviderPresetContribution[];
  calls?: readonly CallContribution[];
  /** Session assembly entry points shared by Home UI, headless commands, and protocol adapters. */
  entries?: readonly EntryContribution[];
  /** Headless CLI executable commands (structured JSON tasks or native stdio protocols). */
  headlessCommands?: readonly HeadlessCommandContribution[];
  /** Object-level duplex channel; the contract belongs to this plugin, and routing follows the plugin owning the object type. */
  channels?: readonly ChannelContribution[];
  topLevelTools?: readonly TopLevelTool[];
  events?: readonly EventContract[];
  records?: readonly RecordContract[];
  resources?: readonly ResourceContribution[];
  tools?: readonly ToolContribution[];
  observers?: readonly SessionObserver[];
  preparers?: readonly CommandPreparer[];
  transformerContracts?: readonly TransformerContract[];
  transformers?: readonly TransformerContribution[];
}
/** Named module entry point: plugins provide contributions, and the host handles assembly and invocation. */
export interface PluginModule { setup(plugin: PluginContext): ModuleContribution }
/** Composition of shared plugin services and feature modules; shared services are established first and released after the modules. */
export interface PluginContribution extends ModuleContribution {
  modules?: readonly PluginModule[];
}
/**
 * Persistent plugin formats. Migration key n means n → n+1.
 * Private files use paths relative to extensions/<pluginId> and store their version in the JSON envelope or SQLite header.
 */
export type PluginStorageDeclaration = {
  kind: "json"; path: string; version: number;
  migrations: Readonly<Record<number, (data: unknown) => Json>>;
} | {
  kind: "sqlite"; path: string; version: number;
  migrations: Readonly<Record<number, (db: DatabaseSync) => void>>;
} | PluginRecordStorageDeclaration | PluginCurrentDataStorageDeclaration | PluginResourceStateStorageDeclaration;
/** Encoded input to a grouped record migration. The host retains record identity and provenance. */
export interface RecordMigrationEntry {
  readonly contract: string;
  readonly data: Json;
}
export interface RecordMigrationContext {
  /** Read this plugin's record at a one-based session append position. Other writers and absent positions return null.
   * Data reflects completed conversions at the point of the read. */
  recordAt(sequence: number): RecordMigrationEntry | null;
  /** Parent on the record's branch in this session. A root has no parent; an unknown ID raises an error. */
  parentId(recordId: string): string | null;
}
export type PluginRecordMigration = ((contract: string, data: Json, context: RecordMigrationContext) => Json) | {
  /** Change one owned contract ID within this group. The destination must be unused. Record data stays intact. */
  rename: { from: string; to: string };
} | {
  /** Equal keys group records within one session. Null leaves this record unchanged. */
  groupBy(record: RecordMigrationEntry): string | null;
  /** Receive a group in processing order and return one new payload per entry, in the same order. */
  migrate(records: readonly RecordMigrationEntry[]): readonly Json[];
};

/** A versioned set of owned session record contracts. The host migrates encoded data before plugin setup. */
export interface PluginRecordStorageDeclaration {
  kind: "records";
  /** Stable identifier within the plugin, independent of display names and file paths. */
  id: string;
  /** Current qualified contracts. Historical names in rename steps remain reserved to this group. Untracked history starts at version 1. */
  contracts: readonly string[];
  version: number;
  /** Synchronous data transforms or contract renames. Record IDs, provenance, and content reference membership stay fixed. */
  migrations: Readonly<Record<number, PluginRecordMigration>>;
}

export interface CurrentDataMigrationEntry {
  readonly contract: string;
  readonly data: Json;
}
/** A single session scope, resource scope, or template object. No live object or database is exposed. */
export type CurrentDataMigrationScope = "session" | "object" | "template";
export type PluginCurrentDataMigration = (entries: readonly CurrentDataMigrationEntry[],
  scope: CurrentDataMigrationScope) => readonly CurrentDataMigrationEntry[];

/** A versioned group of owned current-data contracts, including copies in saved templates. */
export interface PluginCurrentDataStorageDeclaration {
  kind: "current-data";
  /** Stable identifier within the plugin, independent of individual contract names. */
  id: string;
  /** Disjoint qualified contracts, including retired names used by earlier steps in the chain. */
  contracts: readonly string[];
  version: number;
  /** Synchronous replacement of the group's encoded entries at each nonempty scope. */
  migrations: Readonly<Record<number, PluginCurrentDataMigration>>;
}
export type ResourceStateMigrationScope = "object" | "template";
export interface ResourceStateMigrationInput {
  readonly data: Json;
  readonly current: readonly CurrentDataMigrationEntry[];
}
export type PluginResourceStateMigration = (
  input: ResourceStateMigrationInput,
  scope: ResourceStateMigrationScope,
) => ResourceStateMigrationInput;

/** A versioned resource creation state together with owned current-data contracts that migrate across sessions and templates. */
export interface PluginResourceStateStorageDeclaration {
  kind: "resource-state";
  /** Stable identifier within the plugin, independent of display names and file paths. */
  id: string;
  /** Owned resource kind whose creation records and template objects are migrated. */
  resource: string;
  /** Disjoint qualified current-data contracts owned by this plugin that migrate with this resource, including retired names. */
  contracts: readonly string[];
  version: number;
  /** Synchronous replacement of creation state and declared current-data entries for each matching resource or template object. */
  migrations: Readonly<Record<number, PluginResourceStateMigration>>;
}
/** Default export of the storage entry point (manifest `asterism.storage`); the host imports it separately before the plugin runtime. */
export function defineStorage(declarations: readonly PluginStorageDeclaration[]): readonly PluginStorageDeclaration[] {
  for (const item of declarations) if (!Number.isSafeInteger(item.version) || item.version < 1)
    throw new Error(`Storage ${"id" in item ? item.id : item.path} must declare a positive integer version.`);
  return Object.freeze([...declarations]);
}
export interface PluginDefinition {
  namespace: PluginNamespace; modules?: readonly PluginModule[];
  setup?(plugin: PluginContext): PluginContribution;
}
export function defineModule(setup: PluginModule["setup"]): PluginModule {
  if (typeof setup !== "function") throw new Error("A plugin module must declare a setup function.");
  return { setup };
}
export function definePlugin(definition: PluginDefinition): PluginDefinition & { modules: readonly PluginModule[] } {
  return { ...definition, modules: [...definition.modules ?? []] };
}
