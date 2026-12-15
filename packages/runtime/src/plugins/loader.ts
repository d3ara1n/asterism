import { TransformerRegistry } from "./transformers.ts";
import { dirname, join } from "node:path";
import { applicationTempRoot } from "../storage/temporary.ts";
import { applicationStorage } from "../shared/application.ts";
import { belongsTo, ModelProviderExchange, McpToolExchange, type TransformerContract, type TransformerDirectory, type TransformerContribution, ResourcePresenceChanged, type ActionContract, type RecordContract, type ResourceCall, type ResourceSnapshot, type SessionRecord, type SessionSnapshot, type ToolContract } from "@asterism-app/sdk/contracts";
import { PluginApiError, type PluginDefinition, type PluginLogger, type PluginTasks, type SessionServices,
  type ResourceRef, type SessionObserver, type CommandPreparer, type ModuleContribution } from "@asterism-app/sdk/runtime";
import type { ResourceBackend } from "../resources/contract.ts";
import { ResourceRegistry } from "../resources/registry.ts";
import type { SessionDataStore } from "../session/data.ts";
import type { ToolImplementation } from "../tools/contract.ts";
import { ToolRegistry } from "../tools/registry.ts";
import type { SessionNode, LiveBlock } from "../shared/session.ts";
import { RunLifecycle, type RunGroup, type RunningWork } from "./lifecycle.ts";
import { LifetimeScope } from "./lifetime.ts";
import { PluginStorage } from "./storage.ts";
import type { HostLanguageModels } from "./models.ts";
import type { SessionHost, SharedServices } from "./host.ts";
import { toRecord, sessionSnapshot } from "./records.ts";
import { createSdkContext, type SdkContext } from "./sdk-context.ts";
import { synchronous } from "./synchronous.ts";
import { ResourcePresence } from "./presence.ts";
import type { ResourceHolds } from "../runtime/resource-holds.ts";
import { adaptResource, adaptTool } from "./sdk-adapters.ts";
import type { ParsedCall } from "./commands.ts";
import type { PluginConfiguration, PluginConfigurationCommand } from "../shared/plugin-configuration.ts";
import { ChannelRegistry } from "./channels.ts";
import type { ContentStore, ContentLease } from "../runtime/content-store.ts";
import { EventBus } from "./events.ts";
import { PluginEventScope } from "./event-scope.ts";
import { CallRegistry } from "./calls.ts";
import { EntryRegistry } from "./entries.ts";
import { HeadlessCommandRegistry } from "./headless-commands.ts";
import { bindTopLevelTools, type RegisteredTopLevelTool } from "./top-level-tools.ts";
import { resolveToolContributions, validateToolContributions, type ToolImplementationStatus } from "./tool-contributions.ts";
import type { CurrentPluginStorage } from "./storage-declaration.ts";
import { PluginAvailability } from "./availability.ts";
import { pluginErrorMessage, type PluginCandidate, type PluginDiagnostic, type PluginOutcome } from "../shared/plugin-startup.ts";

export interface PreparedPluginStorage {
  declarations: ReadonlyMap<string, readonly CurrentPluginStorage[]>;
  failures: ReadonlyMap<string, string>;
}
export interface PluginHostServices {
  shared: SharedServices;
  holds: ResourceHolds;
  /** Backend provider dependencies derived from public imports, separate from author definitions. */
  pluginDependencies?: ReadonlyMap<string, readonly string[]>;
  /** Complete package graph, including frontend and public-only packages; separate from backend setup order. */
  packages?: readonly PluginCandidate[];
  events?: EventBus;
  extensionsDirectory: string;
  data: SessionDataStore;
  content?: ContentStore;
  refOf(objectId: string, sessionId?: string): ResourceRef | null;
  sessions: SessionHost;
  sessionManagement?: Omit<SessionServices, "create">;
  languageModels: HostLanguageModels;
  /** Plugin configuration changes: settings saves, default restoration, and backend updates all notify here. */
  configurationChanged?: (pluginId: string) => void;
  /** Plugin storage prepared before windows: format declarations stamp managed configuration and databases; failed plugins skip setup for this startup. */
  preparedStorage?: PreparedPluginStorage;
  /** Whether a session currently has at least one registered user interaction provider. */
  isInteractive?(sessionId: string): boolean;
  /** Subscribe to loss of user interaction capability for a session; invoked immediately if already non-interactive. */
  onInteractionLost?(sessionId: string, listener: () => void): () => void;
  log?: (pluginId: string, level: "info" | "warn" | "error", message: string, error?: unknown) => void;
}
export interface PluginManifest {
  id: string; status: "loaded" | "failed"; error?: string; resources: string[];
  diagnostic?: PluginDiagnostic;
  implementations: ToolImplementationStatus[];
}
export interface LoadedPlugins {
  readonly transformers: TransformerDirectory;
  calls: CallRegistry;
  entries: EntryRegistry;
  headlessCommands: HeadlessCommandRegistry;
  channels: ChannelRegistry;
  events: EventBus;
  configure(command: PluginConfigurationCommand): PluginConfiguration[];
  activity(sessionId: string): { busy: string[]; live: LiveBlock[] };
  retiring(sessionId: string): readonly ResourceSnapshot[];
  resources: ResourceRegistry;
  tools: ToolRegistry;
  recordContract(id: string): RecordContract | undefined;
  manifest: readonly PluginManifest[];
  packages: readonly PluginOutcome[];
  initialize(): void;
  /** End all object lifetimes in a session: cancel bound runs, publish disappearance, and wait for cleanup; called before archival. */
  release(sessionId: string): Promise<void>;
  /** Republish appearance of all objects after session restoration. */
  restore(sessionId: string): void;
  /** Dispatch observations after commit; once the queue drains, publish once for each affected session. */
  afterCommit(sessionId: string, change: { records: readonly SessionNode[]; completed?: readonly SessionNode[]; cursorChanged: boolean }, publish: (sessionId: string) => void): void;
  prepare(kind: string, command: ResourceCall, context: { sessionId: string; objectId: string; signal: AbortSignal; content?: ContentLease }): Promise<ParsedCall>;
  close(): Promise<void>;
}
interface Collected {
  events: PluginEventScope;
  plugin: PluginDefinition; resources: ResourceBackend[]; tools: ToolImplementation[];
  topLevelTools: RegisteredTopLevelTool[];
  actions: readonly ActionContract<unknown>[];
  recordContracts: readonly RecordContract[];
  observers: readonly SessionObserver[]; preparers: readonly CommandPreparer[];
  transformerContracts: TransformerContract[]; transformers: TransformerContribution[];
  sdk: SdkContext; tasks: TaskHost; storage: PluginStorage; lifecycle: RunLifecycle; preparations: RunGroup; lifetime: LifetimeScope;
}

class TaskHost implements PluginTasks {
  private running = new Map<string, RunningWork<void>>();
  constructor(private readonly log: PluginLogger, private readonly group: RunGroup) {}
  start(key: string, run: (signal: AbortSignal) => Promise<void>, options: { timeoutMs?: number; object?: ResourceRef; affectsHistory?: boolean } = {}): boolean {
    if (this.group.closed || this.running.has(key)) return false;
    const work = this.group.start(async signal => {
      // Register keys before execution so setup failure can cancel tasks before business work starts.
      await Promise.resolve();
      try { signal.throwIfAborted(); await run(signal); }
      catch (error) { if (!signal.aborted) this.log.error(`Task ${key} failed.`, error); }
      finally { this.running.delete(key); }
    }, options);
    this.running.set(key, work);
    return true;
  }
  cancel(key: string): void { this.running.get(key)?.cancel(); }
  has(key: string): boolean { return this.running.has(key); }
}
const defaultLog: NonNullable<PluginHostServices["log"]> = (id, level, message, error) =>
  console[level](`[plugin ${id}] ${message}`, ...(error === undefined ? [] : [error]));

/** Initialize in public dependency order; contribution override order still follows the user list. */
function initializationOrder(plugins: readonly PluginDefinition[], dependencies: ReadonlyMap<string, readonly string[]>) {
  const ordered: PluginDefinition[] = [], failures = new Map<string, string>(), done = new Set<string>();
  for (const plugin of plugins) if (plugins.filter(item => item.namespace.id === plugin.namespace.id).length > 1)
    failures.set(plugin.namespace.id, `Duplicate plugin ID: ${plugin.namespace.id}`);
  const visit = (plugin: PluginDefinition, path: string[]) => {
    const id = plugin.namespace.id;
    if (done.has(id)) return;
    if (path.includes(id)) throw new Error(`Circular plugin dependency: ${[...path, id].join(" -> ")}`);
    try {
      for (const dependency of dependencies.get(id) ?? []) {
        const provider = plugins.find(item => item.namespace.id === dependency);
        if (!provider) throw new Error(`Public dependency ${dependency} is unavailable.`);
        visit(provider, [...path, id]);
        if (failures.has(dependency)) throw new Error(`Public dependency ${dependency} could not initialize.`);
      }
    } catch (error) { failures.set(id, error instanceof Error ? error.message : String(error)); }
    done.add(id); ordered.push(plugin);
  };
  for (const plugin of plugins) visit(plugin, []);
  return { ordered, failures };
}

/** Collect SDK contributions at startup, resolve overrides in plugin order, and freeze the catalog. */
export function loadPlugins(plugins: readonly PluginDefinition[], services: PluginHostServices): LoadedPlugins {
  let registry: TransformerRegistry | undefined;
  const directoryOfTransforms: TransformerDirectory = { capture(contract) {
    if (!registry) throw new PluginApiError("unavailable", "The transformer directory is unavailable.");
    return registry.capture(contract);
  } };
  const { agentCatalog, webProviders, messaging, extensions } = services.shared;
  const dependencies = services.pluginDependencies ?? new Map<string, readonly string[]>();
  const directory = Object.freeze({ list: () => services.sessions.list(), sleeping: () => services.sessions.sleeping(), archived: () => services.sessions.archived() });
  const events = services.events ?? new EventBus();
  events.declarePublic(ResourcePresenceChanged);
  const calls = new CallRegistry(services);
  const entries = new EntryRegistry(services);
  const headlessCommands = new HeadlessCommandRegistry(services);
  const channels = new ChannelRegistry(services);
  let resourceRegistry = new ResourceRegistry([]);
  let topLevelTools: readonly RegisteredTopLevelTool[] = [];
  const manifest: PluginManifest[] = [], collected: Collected[] = [];
  const hostLifecycle = new RunLifecycle(() => {});
  const lifecycles: RunLifecycle[] = [hostLifecycle];
  for (const call of services.shared.calls) calls.declareHost(call, hostLifecycle.group("call"));
  const initialized: Collected[] = [], invalidEntries = new Set<Collected>();
  const kinds = new Set<string>(), identities = new Set<string>();
  const toolContracts = new Map<string, ToolContract>();
  const initialization = initializationOrder(plugins, dependencies);
  const candidates = services.packages ?? [];
  const availability = new PluginAvailability([
    ...candidates.flatMap(item => item.id ? [{ id: item.id, dependencies: item.dependencies,
      diagnostic: item.diagnostic, unavailable: item.status !== "ready" }] : []),
    ...plugins.filter(plugin => !candidates.some(item => item.id === plugin.namespace.id)).map(plugin => ({
      id: plugin.namespace.id, dependencies: dependencies.get(plugin.namespace.id) ?? [],
    })),
  ]);
  for (const [id, message] of services.preparedStorage?.failures ?? []) availability.fail(id, { stage: "storage", message });
  for (const [id, message] of initialization.failures) availability.fail(id, { stage: "setup", message });
  for (const plugin of initialization.ordered) {
    const id = plugin.namespace.id;
    let entry: Collected | undefined;
    try {
      const failure = availability.get(id);
      if (failure) throw new Error(failure.message);
      const unavailable = dependencies.get(id)?.find(dependency => !collected.some(item => item.plugin.namespace.id === dependency));
      if (unavailable) throw new Error(`Public dependency ${unavailable} failed to initialize.`);
      if (manifest.some(entry => entry.id === id)) throw new Error(`Duplicate plugin ID: ${id}`);
      const write = services.log ?? defaultLog;
      const log: PluginLogger = { info: message => write(id, "info", message), warn: message => write(id, "warn", message),
        error: (message, error) => write(id, "error", message, error) };
      const storage = new PluginStorage(services.extensionsDirectory, id, log.warn, services.preparedStorage?.declarations.get(id) ?? []);
      storage.onChanged = () => services.configurationChanged?.(id);
      const lifecycle = new RunLifecycle(sessionId => services.sessions.progressChanged(sessionId)); lifecycles.push(lifecycle);
      lifecycle.signal.addEventListener("abort", () => agentCatalog.remove(id), { once: true });
      // Plugin lifetime signals abort alongside run registration; cleanup runs in reverse registration order on plugin release.
      const lifetime = new LifetimeScope((message, error) => log.error(message, error), lifecycle.signal);
      const taskHost = new TaskHost(log, lifecycle.group("task"));
      const eventScope = new PluginEventScope(events, id, lifecycle.group("event"));
      const sdk = createSdkContext({ id, lifetime, dir: storage.dir,
        cacheDir: join(services.extensionsDirectory, "..", applicationStorage.pluginWorkingCacheDirectory, id),
        tempDir: join(applicationTempRoot(dirname(services.extensionsDirectory)), id), log, config: contract => storage.config(contract),
        secrets: storage.secrets, db: () => storage.db(), tasks: taskHost }, services, lifecycle.group("model"), lifecycle.group("action"), directory, eventScope,
        calls.client(id, lifecycle.group("call")), entries.client(id, lifecycle.group("call")), (caller, policy, linked, interactive, resourceToolRestriction) => bindTopLevelTools(topLevelTools, caller, policy, linked, interactive, resourceToolRestriction),
        () => resourceRegistry, directoryOfTransforms);
      const resources: ResourceBackend[] = [], tools: ToolImplementation[] = [], observers: SessionObserver[] = [], preparers: CommandPreparer[] = [];
      const transformerContracts: TransformerContract[] = [], transformers: TransformerContribution[] = [], actions: ActionContract<unknown>[] = [];
      const recordContracts: RecordContract[] = [];
      entry = { plugin, resources, tools, topLevelTools: [], actions, recordContracts, observers, preparers, transformerContracts, transformers, sdk, tasks: taskHost, storage, lifecycle, events: eventScope, preparations: lifecycle.group("prepare"), lifetime };
      initialized.push(entry);
      const commandIds = new Set<string>();
      const pluginTools = entry.topLevelTools;
      // Root entries and feature modules share registration; each module registers cleanup responsibility with plugin.lifetime during setup.
      const register = (contribution: ModuleContribution) => {
        for (const contract of contribution.transformerContracts ?? []) {
          if (!belongsTo(id, contract.id) || transformerContracts.some(item => item.id === contract.id))
            throw new Error(`Invalid or duplicate transformer contract: ${contract.id}`);
          transformerContracts.push(contract);
        }
        for (const transformer of contribution.transformers ?? []) {
          if (!transformer.id.trim() || transformers.some(item => item.contract === transformer.contract && item.id === transformer.id))
            throw new Error(`Empty or duplicate transformer ID in ${id}: ${transformer.id}`);
          transformers.push(transformer);
        }
        agentCatalog.register(
          id,
          sdk.context.assets,
          contribution.agentSkills ?? [],
          contribution.agentInstructions ?? [],
          contribution.resourceSkills ?? [],
          snapshot => sdk.reader(snapshot.ref, undefined, snapshot),
        );
        if (contribution.messagingProviders?.length) messaging.declare(id, contribution.messagingProviders, lifecycle.group("call"));
        if (contribution.webProviders?.length) webProviders.declare(id, contribution.webProviders, lifecycle.group("call"));
        if (contribution.usageProviders?.length || contribution.languageModelProviderPresets?.length)
          extensions.declare(id, contribution.usageProviders ?? [], contribution.languageModelProviderPresets ?? [], lifecycle.group("call"), dependencies.get(id));
        for (const call of contribution.calls ?? []) calls.declare(id, call, sdk, lifecycle.group("call"));
        for (const pluginEntry of contribution.entries ?? []) entries.declare(id, pluginEntry, lifecycle.group("call"));
        for (const command of contribution.headlessCommands ?? []) headlessCommands.declare(id, command, lifecycle.group("call"));
        for (const channel of contribution.channels ?? []) channels.declare(id, channel, sdk);
        for (const tool of contribution.topLevelTools ?? []) {
          pluginTools.push({ tool, sdk, runs: lifecycle.group("tool") });
        }
        for (const contract of contribution.events ?? []) events.declare(id, contract);
        for (const record of contribution.records ?? []) { sdk.declare(record); recordContracts.push(record); }
        for (const resource of contribution.resources ?? []) {
          const current = resource.template?.current ?? [];
          if (current.some(contract => !belongsTo(id, contract.id)))
            throw new Error(`Template data contracts must belong to resource plugin ${id}.`);
          if (new Set(current.map(contract => contract.id)).size !== current.length)
            throw new Error(`Duplicate template data contracts for ${resource.resource.kind}.`);
          for (const record of resource.records) { sdk.declare(record); recordContracts.push(record); }
          const calls = [...(resource.creation ? [resource.creation.contract] : []), ...(resource.actions ?? []).map(action => action.contract)];
          actions.push(...(resource.actions ?? []).map(action => action.contract));
          if (new Set(calls.map(call => call.id)).size !== calls.length) throw new Error(`Duplicate command contracts for ${resource.resource.kind}.`);
          for (const call of calls) {
            if (commandIds.has(call.id)) throw new Error(`Duplicate command contract: ${call.id}`);
            commandIds.add(call.id);
            if (!belongsTo(id, call.id) || call.resource.kind !== resource.resource.kind)
              throw new Error(`Invalid command ownership: ${call.id}`);
          }
          resources.push(adaptResource(resource, sdk, services, lifecycle.group("action")));
        }
        tools.push(...(contribution.tools ?? []).map(tool => adaptTool(tool, sdk, services)));
        observers.push(...contribution.observers ?? []); preparers.push(...contribution.preparers ?? []);
      };
      const setup = plugin.setup;
      const root = setup ? synchronous(() => setup.call(plugin, sdk.context)) : undefined;
      if (root) register(root);
      for (const module of [...root?.modules ?? [], ...plugin.modules ?? []]) {
        register(synchronous(() => module.setup(sdk.context)));
      }
      if (new Set(observers.map(observer => observer.id)).size !== observers.length) throw new Error(`Plugin ${id} declares duplicate observers.`);
      for (const resource of resources) if (!belongsTo(id, resource.kind))
        throw new Error(`Resource type ${resource.kind} is outside plugin namespace ${id}.`);
      validateToolContributions({ id, tools, topLevelTools: entry.topLevelTools });
      const ownContracts = new Map(toolContracts);
      for (const tool of tools) {
        const previous = ownContracts.get(tool.tool.id);
        if (previous && previous !== tool.tool) throw new Error(`Conflicting tool declaration: ${tool.tool.id}. Import the same public module.`);
        ownContracts.set(tool.tool.id, tool.tool);
      }
      const ownKinds = resources.map(resource => resource.kind), ownIds = tools.map(tool => tool.reference.id);
      for (const kind of ownKinds) if (kinds.has(kind) || ownKinds.indexOf(kind) !== ownKinds.lastIndexOf(kind)) throw new Error(`Duplicate resource type: ${kind}`);
      for (const key of ownIds) if (identities.has(key) || ownIds.indexOf(key) !== ownIds.lastIndexOf(key)) throw new Error(`Duplicate implementation: ${key}`);
      ownKinds.forEach(kind => kinds.add(kind)); ownIds.forEach(key => identities.add(key));
      tools.forEach(tool => toolContracts.set(tool.tool.id, tool.tool));
      eventScope.activate();
      collected.push(entry); manifest.push({ id, status: "loaded", resources: ownKinds, implementations: [] });
    } catch (error) {
      availability.fail(id, { stage: "setup", message: pluginErrorMessage(error) });
      if (entry) {
        extensions.removeOwners([id]);
        webProviders.removeOwners([id]);
        messaging.removeOwners([id]);
        calls.removeOwner(id); entries.removeOwner(id); headlessCommands.removeOwner(id); channels.removeOwner(id);
        entry.events.stop(); events.removeOwner(id);
        entry.lifecycle.stop();
        invalidEntries.add(entry);
      }
      (services.log ?? defaultLog)(id, "error", "Plugin failed to load and was disabled.", error);
      const diagnostic = availability.get(id)!;
      manifest.push({ id, status: "failed", error: diagnostic.message, diagnostic, resources: [], implementations: [] });
    }
  }
  async function dispose(entry: Collected) {
    entry.events.stop();
    await entry.lifecycle.close();
    await entry.lifetime.end();
    entry.sdk.disable();
    entry.storage.close();
  }
  let invalidated = true;
  while (invalidated) {
    invalidated = false;
    const boundaries = new Set<TransformerContract>([ModelProviderExchange, McpToolExchange, ...collected.flatMap(entry => entry.transformerContracts)]);
    const actionContracts = new Map(collected.flatMap(entry => entry.actions.map(action => [action.id, action] as const)));
    for (let i = collected.length - 1; i >= 0; i--) {
      const entry = collected[i]!;
      const invalid = entry.preparers.find(preparer => actionContracts.get(preparer.contract.id) !== preparer.contract);
      const id = entry.plugin.namespace.id;
      const missing = entry.transformers.find(stage => !boundaries.has(stage.contract));
      if (missing) availability.fail(id, { stage: "validation", message: `Transformer ${missing.id} must import the registered contract: ${missing.contract.id}.` });
      if (invalid) availability.fail(id, { stage: "validation",
        message: `Preparer ${invalid.id} must import the registered action declaration: ${invalid.contract.id}.` });
      const diagnostic = availability.get(id);
      if (!diagnostic) continue;
      const record = manifest.find(record => record.id === entry.plugin.namespace.id)!;
      record.status = "failed"; record.error = diagnostic.message; record.diagnostic = diagnostic; record.resources = [];
      (services.log ?? defaultLog)(id, "error", "Plugin was excluded from assembly.", diagnostic.message);
      entry.lifecycle.stop();
      calls.removeOwner(entry.plugin.namespace.id); entries.removeOwner(entry.plugin.namespace.id); channels.removeOwner(entry.plugin.namespace.id);
      entry.events.stop(); events.removeOwner(entry.plugin.namespace.id);
      invalidEntries.add(entry);
      collected.splice(i, 1); invalidated = true;
    }
  }
  extensions.removeOwners([...invalidEntries].map(entry => entry.plugin.namespace.id));
  webProviders.removeOwners([...invalidEntries].map(entry => entry.plugin.namespace.id));
  messaging.removeOwners([...invalidEntries].map(entry => entry.plugin.namespace.id));
  // setup and post-validation failures share one reverse cleanup pass so providers cannot bypass failed consumers still cleaning up.
  const failedCleanup = (async () => {
    await Promise.allSettled([...invalidEntries].map(entry => entry.lifecycle.close()));
    for (const entry of [...initialized].reverse()) if (invalidEntries.has(entry)) {
      try { await dispose(entry); }
      catch (error) { (services.log ?? defaultLog)(entry.plugin.namespace.id, "error", "Plugin cleanup failed.", error); }
    }
  })();
  const disposalOrder = [...collected].reverse();
  const index = (id: string) => plugins.findIndex(plugin => plugin.namespace.id === id);
  collected.sort((a, b) => index(a.plugin.namespace.id) - index(b.plugin.namespace.id));
  registry = new TransformerRegistry(collected.flatMap(entry => entry.transformers));
  const initialCatalogRefresh = new AbortController();
  void agentCatalog.refresh(initialCatalogRefresh.signal).catch(error => {
    if (!initialCatalogRefresh.signal.aborted)
      (services.log ?? defaultLog)("asterism.host", "error", "Initial skill catalog refresh failed.", error);
  });
  manifest.sort((a, b) => index(a.id) - index(b.id));
  const resolvedTools = resolveToolContributions(collected.map(entry => ({
    id: entry.plugin.namespace.id, tools: entry.tools, topLevelTools: entry.topLevelTools,
  })));
  topLevelTools = resolvedTools.topLevelTools;
  for (const record of manifest) record.implementations = resolvedTools.implementations.get(record.id) ?? [];
  const resources = new ResourceRegistry(collected.flatMap(entry => entry.resources));
  resourceRegistry = resources;
  const packages: PluginOutcome[] = candidates.map(item => {
    const diagnostic = item.diagnostic ?? (item.status === "ready" && item.id ? availability.get(item.id) : undefined);
    const status = item.status === "ready" ? diagnostic ? "failed" : "loaded" : item.status;
    return { ...item, status, diagnostic,
      renderer: status === "loaded" ? item.renderer : null, stylesheet: status === "loaded" ? item.stylesheet : null };
  });
  type Notification = { sessionId: string; snapshot: SessionSnapshot; records: SessionRecord[]; completed: SessionRecord[]; cursorChanged: boolean };
  const notifications: Notification[] = [];
  const touched = new Set<string>();
  const observers = collected.flatMap(entry => entry.observers);
  const presence = new ResourcePresence();
  /** Object lifetimes exist only for resources declaring attach; parent signals come from the owning plugin lifetime. */
  const objectScopes = new Map<string, LifetimeScope>();
  const retiring = new Map<string, { resource: ResourceSnapshot; done: Promise<void> }>();
  const ending = new Set<Promise<void>>();
  const attach = (resource: ResourceSnapshot) => {
    const owner = collected.find(entry => entry.resources.some(item => item.kind === resource.ref.kind));
    const backend = owner?.resources.find(item => item.kind === resource.ref.kind);
    if (!owner || !backend?.attach) return;
    const log = (message: string, error: unknown) => (services.log ?? defaultLog)(owner.plugin.namespace.id, "error", message, error);
    const scope = new LifetimeScope(log, owner.lifetime.signal);
    objectScopes.set(resource.ref.id, scope);
    try { backend.attach(resource, scope); }
    catch (error) { log(`Resource ${resource.ref.kind} attach failed.`, error); }
  };
  /** Presence changes immediately; captured users retain the old instance until their requests finish. */
  const detach = (resources: readonly ResourceSnapshot[]): Promise<void> => {
    const work = Promise.all(resources.map(resource => {
      const ref = resource.ref;
      const scope = objectScopes.get(ref.id);
      objectScopes.delete(ref.id);
      const cancel = () => Promise.allSettled(collected.map(entry => entry.lifecycle.cancel(object => object.id === ref.id)));
      // Stop owned producers immediately; borrowed tool calls keep their captured instances until holds drain.
      const owned = Promise.allSettled(collected.map(entry => entry.lifecycle.cancel(object => object.id === ref.id, ["task", "model"])));
      const done = (async () => {
        await owned;
        await services.holds.released(ref.id);
        await cancel();
        await scope?.end();
      })().finally(() => {
        retiring.delete(ref.id);
        services.sessions.retirementChanged(ref.sessionId);
      });
      retiring.set(ref.id, { resource, done });
      services.sessions.progressChanged(ref.sessionId);
      return done;
    })).then(() => {});
    ending.add(work); void work.finally(() => ending.delete(work));
    return work;
  };
  const publishPresence = (sessionId: string, change: { appeared: readonly ResourceSnapshot[]; disappeared: readonly ResourceSnapshot[] }): Promise<void> => {
    if (!change.appeared.length && !change.disappeared.length) return Promise.resolve();
    // End frontend channels as soon as objects leave the current set, then end object lifetimes to release external instances.
    if (change.disappeared.length) channels.release(sessionId, change.disappeared.map(resource => resource.ref.id));
    events.publish(ResourcePresenceChanged, null, { sessionId,
      appeared: change.appeared.map(resource => resource.ref.id), disappeared: change.disappeared.map(resource => resource.ref.id) });
    const detached = change.disappeared.length ? detach(change.disappeared) : Promise.resolve();
    for (const resource of change.appeared) attach(resource);
    return detached;
  };
  const notifyPresence = (sessionId: string, snapshot: SessionSnapshot) =>
    void publishPresence(sessionId, presence.update(sessionId, snapshot.resources.all()));
  let dispatching = false;
  let closed = false;
  let closing: Promise<void> | undefined;
  const registeredRecords = new Map<string, RecordContract>(
    collected.flatMap(entry => entry.recordContracts.map(contract => [contract.id, contract] as const)),
  );
  return {
    calls, entries, headlessCommands, channels,
    transformers: directoryOfTransforms,
    events,
    recordContract: id => registeredRecords.get(id),
    configure(command) {
      if (closed) throw new PluginApiError("unavailable", "Plugins are closing.");
      if (command.type !== "read") {
        const entry = collected.find(entry => entry.plugin.namespace.id === command.id);
        if (!entry) throw new PluginApiError("not_found", "The plugin is not loaded.");
        if (command.type === "save") entry.storage.saveConfiguration(command.value);
        else entry.storage.resetConfiguration();
      }
      return collected.flatMap(entry => {
        const settings = entry.storage.configuration(entry.plugin.namespace.id);
        return settings ? [settings] : [];
      });
    },
    activity(sessionId) {
      const model = collected.map(entry => entry.sdk.activity(sessionId));
      const activity = collected.map(entry => entry.lifecycle.activity(sessionId));
      return { busy: [...new Set(activity.flatMap(run => run.busy))],
        live: model.flatMap(run => run.live) };
    },
    retiring: sessionId => [...retiring.values()].filter(entry => entry.resource.ref.sessionId === sessionId).map(entry => entry.resource),
    resources, tools: new ToolRegistry(resolvedTools.tools), manifest: Object.freeze(manifest.map(entry => Object.freeze(entry))),
    packages: Object.freeze(packages.map(entry => Object.freeze(entry))),
    initialize() {
      for (const session of services.sessions.list()) notifyPresence(session.id, sessionSnapshot(services.sessions.view(session.id)));
    },
    async release(sessionId) {
      await Promise.allSettled(collected.map(entry => entry.lifecycle.cancel(object => object.sessionId === sessionId)));
      await publishPresence(sessionId, { appeared: [], disappeared: presence.forget(sessionId) });
      await Promise.allSettled([...retiring.values()].filter(entry => entry.resource.ref.sessionId === sessionId).map(entry => entry.done));
    },
    restore(sessionId) {
      notifyPresence(sessionId, sessionSnapshot(services.sessions.view(sessionId)));
    },
    afterCommit(sessionId, { records: nodes, completed = [], cursorChanged }, publish) {
      touched.add(sessionId);
      const observed = (nodes.length > 0 && observers.some(observer => observer.committed))
        || (completed.length > 0 && observers.some(observer => observer.completed))
        // Always compare resource presence on cursor changes; observers and frontend channels both depend on disappearance notifications.
        || cursorChanged;
      if (observed) {
        // Snapshots are fixed at this commit; subsequently queued commits do not rewrite them.
        const sequences = services.sessions.sequences(sessionId, nodes);
        const completedSequences = services.sessions.sequences(sessionId, completed);
        notifications.push({ sessionId, records: nodes.map((node, index) => toRecord(node, sequences[index]!)), cursorChanged,
          completed: completed.map((node, index) => toRecord(node, completedSequences[index]!)),
          snapshot: sessionSnapshot(services.sessions.view(sessionId)) });
      }
      if (dispatching) return;
      dispatching = true;
      try {
        while (notifications.length) {
          const event = notifications.shift()!;
          if (event.cursorChanged) notifyPresence(event.sessionId, event.snapshot);
          for (const entry of collected) for (const observer of entry.observers) {
            const session = entry.sdk.context.session(event.sessionId);
            const run = (name: string, call: () => undefined) => {
              try { synchronous(call); }
              catch (error) { (services.log ?? defaultLog)(entry.plugin.namespace.id, "error", `Observer ${observer.id} ${name} callback failed.`, error); }
            };
            if (event.records.length && observer.committed) run("committed", () => observer.committed!({ records: event.records, snapshot: event.snapshot, session }));
            if (event.completed.length && observer.completed) run("completed", () => observer.completed!({ records: event.completed, snapshot: event.snapshot, session }));
            if (event.cursorChanged && observer.cursorChanged) run("cursorChanged", () => observer.cursorChanged!({ snapshot: event.snapshot, session }));
          }
        }
      } finally {
        dispatching = false;
        const ids = [...touched];
        touched.clear();
        for (const id of ids) publish(id);
      }
    },
    async prepare(kind, command, context) {
      if (closed) throw new PluginApiError("unavailable", "Plugins are closing.");
      const controller = resources.controller(kind), ref = { sessionId: context.sessionId, id: context.objectId, kind };
      if (!controller?.parseCommand) throw new PluginApiError("invalid_argument", "This resource has no actions.");
      let current = controller.parseCommand(command);
      current.content = context.content;
      for (const entry of collected) for (const preparer of entry.preparers) {
        if (preparer.contract.resource.kind !== kind || preparer.contract.id !== current.id) continue;
        const scope = { active: true, provisional: !services.refOf(ref.id, ref.sessionId), content: context.content };
        let result;
        try { result = await entry.preparations.start(async signal => {
          signal.throwIfAborted();
          const result = await preparer.prepare(current.value, { signal, object: entry.sdk.reader(ref, scope), content: entry.sdk.reader(ref, scope).content });
          signal.throwIfAborted();
          return result;
        }, { object: ref, signal: context.signal, affectsHistory: false }).done; }
        finally { scope.active = false; }
        if (result.action === "reject") throw new PluginApiError("rejected", result.message, result.code, result.display);
        if (result.action === "replace") {
          current = { ...controller.parseCommand({ id: current.id, input: result.input }), content: context.content };
        }
      }
      return controller.prepareCommand ? controller.prepareCommand(current, ref, context.signal) : current;
    },
    close() {
      if (closing) return closing;
      closed = true;
      initialCatalogRefresh.abort();
      registry = undefined;
      extensions.removeOwners(collected.map(entry => entry.plugin.namespace.id));
      webProviders.removeOwners(collected.map(entry => entry.plugin.namespace.id));
      messaging.removeOwners(collected.map(entry => entry.plugin.namespace.id));
      for (const entry of collected) entry.events.stop();
      for (const lifecycle of lifecycles) lifecycle.stop();
      services.shared.activities.close();
      events.close();
      channels.close();
      closing = (async () => {
        await Promise.allSettled(lifecycles.map(lifecycle => lifecycle.close()));
        await failedCleanup;
        // Exit and archival share object lifetime cleanup; objects end before their owning plugin lifetimes.
        const scopes = [...objectScopes.values()];
        objectScopes.clear();
        await Promise.allSettled([...scopes.map(scope => scope.end()), ...ending]);
        for (const entry of disposalOrder) await dispose(entry);
      })();
      return closing;
    },
  };
}
