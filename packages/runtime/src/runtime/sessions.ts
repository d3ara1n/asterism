import { planSessionSleep, SessionSleepPolicy } from "./session-sleep.ts";
import { createSharedServices } from "./shared-services.ts";
import { ModelProviderExchange, SessionTitleAssigned, type Presentation, type Source, resourceCall, resourceTitleSchema, jsonSchema, type ActionContract, type CreationContract, type ResourceCall, type ResourceCreationResult, type Json, type ModelInputPart, type FileRef, SessionTitleChanged, SystemResumed } from "@asterism-app/sdk/contracts";
import { type ResourceRef, type PluginDefinition, type ResourceCreationOptions, type ResourceActionOptions, type ManualSource, type PreparedCreation, type InteractionHandle, type InteractionScope, type SessionProgressSnapshot, type SessionProgressWatch, PluginApiError } from "@asterism-app/sdk/runtime";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import type { ConfigurationService } from "../configuration/service.ts";
import { AgentCapabilities } from "../execution/capabilities.ts";
import type { ModelAdapter } from "../model/contract.ts";
import { inputReferences } from "../model/input.ts";
import { loadPlugins } from "../plugins/loader.ts";
import type { ParsedCall } from "../plugins/commands.ts";
import type { SessionHost, SessionHostWriter as SessionWriter } from "../plugins/host.ts";
import type { PluginManifest, LoadedPlugins, PreparedPluginStorage } from "../plugins/loader.ts";
import { createLanguageModelServices } from "../plugins/models.ts";
import { createResourceId } from "../resources/id.ts";
import type { ResourceRegistry } from "../resources/registry.ts";
import { SessionDataStore } from "../session/data.ts";
import { FolderStore } from "../session/folders.ts";
import { workbenchRecordIds, type FoldedObject } from "../session/fold.ts";
import { SessionError, SessionTree } from "../session/tree.ts";
import { createSessionManagement } from "./session-management.ts";
import type { ModelSettings } from "../shared/model.ts";
import { sessionCommandSchema, type SessionChanged, type SessionCommand, type SessionData, type SessionProgress, type SessionReply, type SessionNode } from "../shared/session.ts";
import { diffLive } from "../shared/live-patch.ts";
import type { ToolRegistry } from "../tools/registry.ts";
import { sessionPluginError } from "./plugin-errors.ts";
import { objectIslandId, sessionIslandsSchema } from "../shared/workbench.ts";
import { SessionWorkbench } from "./workbench.ts";
import { ContentStore, type ContentLease, type ContentTarget } from "./content-store.ts";
import { applicationStorage } from "../shared/application.ts";
import { EventBus } from "../plugins/events.ts";
import { TemplateStore } from "./templates.ts";
import { ResourceHolds } from "./resource-holds.ts";
import type { PluginCandidate, PluginOutcome } from "../shared/plugin-startup.ts";
import { noUsageRecorder, type UsageRecorder } from "../telemetry/types.ts";

/** One concrete renderer connection owns its admitted watches. */
export interface SessionWatchOwner { readonly active: boolean }

export interface SessionServiceOptions {
  onChanged?: (event: SessionChanged) => void;
  adapterFactory?: (settings: ModelSettings) => ModelAdapter;
  plugins?: readonly PluginDefinition[];
  configurationChanged?: (pluginId: string) => void;
  preparedStorage?: PreparedPluginStorage;
  manualSources?: (packages: readonly PluginOutcome[]) => readonly ManualSource[];
  packages?: readonly PluginCandidate[];
  pluginDependencies?: ReadonlyMap<string, readonly string[]>;
  packageRoots?: ReadonlyMap<string, string>;
  /** User skill directories; tests leave this empty to stay isolated from the real user profile. */
  skillDirectories?: readonly string[];
  /** Usage ledger for model requests and plugin-reported usage; omitted hosts record nothing. */
  usageLedger?: UsageRecorder;
  /** Optional desktop host bridge for offscreen web surfaces. */
  webSurfaces?: import("./web-surfaces-client.ts").WebSurfaceClient;
}


/**
 * Session application entry: compose built-in domain interfaces and provide session trees, workbench events, layout, and notifications.
 * Resource controllers own behavior, including agent submission, execution, and configuration; sessions route commands by object type.
 */
export class SessionService {
  readonly calls: LoadedPlugins["calls"];
  readonly entries: LoadedPlugins["entries"];
  readonly headlessCommands: LoadedPlugins["headlessCommands"];
  readonly channels: LoadedPlugins["channels"];
  readonly events = new EventBus();
  private readonly watching = new Map<string, {
    owners: Map<SessionWatchOwner, "open" | "watch">;
    progress: SessionProgress;
  }>();
  private readonly progressWatchers = new Map<string, Set<{ owner: { active: boolean }; listener: (progress: SessionProgressSnapshot) => void }>>();
  private readonly workspaceInteractionProviders = new Set<symbol>();
  private readonly sessionInteractionProviders = new Map<string, Set<symbol>>();
  private readonly interactionLostListeners = new Map<string, Set<() => void>>();
  private readonly localWatchOwner: SessionWatchOwner = { active: true };
  private readonly updates = new Map<string, { nodes: SessionNode[]; completed: Map<string, SessionNode>; objects: Set<string>; workbench: boolean; layout: boolean }>();
  private closed = false;
  private readonly shared: ReturnType<typeof createSharedServices>;
  private readonly changed: (event: SessionChanged) => void;
  readonly tree: SessionTree;
  readonly content: ContentStore;
  readonly templates: TemplateStore;
  private readonly workbench: SessionWorkbench;
  private readonly resources: ResourceRegistry;
  private readonly tools: ToolRegistry;
  readonly plugins: readonly PluginManifest[];
  readonly packages: readonly PluginOutcome[] = [];
  readonly configurePlugins: LoadedPlugins["configure"];
  private readonly closeModelTransports: () => void;
  private readonly closePlugins: () => Promise<void>;
  private readonly releasePlugins: LoadedPlugins["release"];
  private readonly restorePlugins: LoadedPlugins["restore"];
  /** Entry pending: sleep or archive cleanup in progress; watch waits for it and the same session cannot reenter. */
  private readonly deactivations = new Map<string, Promise<void>>();
  private cancelArchiveDeadline?: () => void;
  /** Assigned after plugins initialize, because sleep candidates depend on plugin activity. */
  private sleepPolicy: SessionSleepPolicy | undefined;
  private readonly prepare: LoadedPlugins["prepare"];
  private readonly afterCommit: LoadedPlugins["afterCommit"];
  private readonly pluginActivity: LoadedPlugins["activity"];
  private readonly retiring: LoadedPlugins["retiring"];
  private readonly holds: ResourceHolds;
  constructor(private readonly db: DatabaseSync, dataRoot: string, private readonly configuration: ConfigurationService, options: SessionServiceOptions = {}) {
    this.changed = options.onChanged ?? (() => {});
    this.tree = new SessionTree(db);
    // Expired sessions remain unmounted at startup, rather than briefly exposing their resources.
    for (const id of planSessionSleep(this.tree.active().filter(session => !session.keepAwake), configuration.sessionLifecycle().sleepDays, Date.now()).due) this.tree.sleep(id);
    this.events.declarePublic(SessionTitleChanged);
    this.events.declarePublic(SystemResumed);
    this.shared = createSharedServices({ db, dataRoot, configuration, events: this.events, usageLedger: options.usageLedger ?? noUsageRecorder,
      webSurfaces: options.webSurfaces,
      manualSources: () => options.manualSources?.(this.packages) ?? [], packageRoots: options.packageRoots ?? new Map(), skillDirectories: options.skillDirectories ?? [] });
    this.refreshArchive(false);
    this.content = new ContentStore(db, join(dataRoot, applicationStorage.contentDirectory));
    this.content.collectStartup();
    this.holds = new ResourceHolds(sessionId => this.workbenchChanged(sessionId));
    const host: SessionHost = {
      initialize: (owner, key, prepare, options) => this.initializeSession(owner, key, prepare, options),
      list: () => {
        if (this.writesClosed) throw new PluginApiError("unavailable", "The session service is closed.");
        return this.tree.active();
      },
      archived: () => {
        if (this.writesClosed) throw new PluginApiError("unavailable", "The session service is closed.");
        return this.tree.archived();
      },
      sleeping: () => {
        if (this.writesClosed) throw new PluginApiError("unavailable", "The session service is closed.");
        return this.tree.sleeping();
      },
      create: (sessionId, contract, input, options) => this.createFromPlugin(sessionId, contract, input, options),
      invoke: (sessionId, contract, target, input, options) => this.invokeFromPlugin(sessionId, contract, target, input, options),
      link: (sessionId, receiver, resource, linked) => this.setLink(sessionId, receiver, resource, linked),
      remove: (sessionId, resource) => this.removeResource(sessionId, resource),
      rename: (sessionId, resource, title) => this.renameResource(sessionId, resource, title),
      view: sessionId => this.tree.view(sessionId),
      sequences: (sessionId, nodes) => this.tree.sequences(sessionId, nodes),
      timeline: sessionId => this.tree.timeline(sessionId),
      workbench: sessionId => this.tree.workbench(sessionId),
      available: sessionId => { this.tree.requireAvailable(sessionId); },
      title: sessionId => this.tree.requireAvailable(sessionId).title,
      setTitle: (sessionId, text, source, detail) => this.assignTitle(sessionId, text, source, detail),
      commit: (sessionId, work, objectId) => this.commit(sessionId, work, { objectId }),
      idle: (sessionId, objectId) => {
        const activity = this.pluginActivity(sessionId);
        return !activity.busy.some(id => id !== objectId)
          && this.retiring(sessionId).length === 0
          && !this.resources.controllers().some(controller => controller.activity?.(sessionId).busy.some(id => id !== objectId));
      },
      progressChanged: sessionId => this.progressChanged(sessionId),
      retirementChanged: sessionId => {
        this.workbenchChanged(sessionId);
        this.progressChanged(sessionId);
      },
      viewChanged: (sessionId, objectId) => {
        if (this.committing?.sessionId === sessionId) { this.committing.objects.add(objectId); return; }
        if (!this.watching.has(sessionId)) return;
        this.pendingUpdate(sessionId).objects.add(objectId);
        this.notify(sessionId);
      },
      linked: (sessionId, objectId) => {
        const folded = this.tree.workbench(sessionId);
        const ids = new Set(folded.links.filter(link => link.receiverId === objectId).map(link => link.resourceId));
        return folded.objects.filter(object => ids.has(object.id));
      },
      capabilities: (linked, policy, caller, interactive, resourcePolicy) => new AgentCapabilities(
        this.resources, this.tools, linked, policy, caller, interactive, resourcePolicy,
        caller ? () => this.tree.workbench(caller.ref.sessionId).links : undefined,
      ),
    };
    const refOf = (objectId: string, sessionId?: string): ResourceRef | null => this.tree.resourceRef(objectId, sessionId);
    const ledger = options.usageLedger ?? noUsageRecorder;
    const languageModels = createLanguageModelServices(configuration, options.adapterFactory, record => ledger.recordModelUsage(record),
      () => modules.transformers.capture(ModelProviderExchange));
    this.closeModelTransports = languageModels.close;
    const folders = new FolderStore(db);
    let modules!: LoadedPlugins;
    const sessionManagement = createSessionManagement({
      tree: this.tree,
      folders,
      recordContract: id => modules?.recordContract(id),
      isBusy: sessionId => !this.settled(sessionId),
      isWatching: sessionId => this.watching.has(sessionId),
      disposalWarnings: sessionId => this.disposalWarnings({ sessionId }).map(({ resource, title, warning }) => ({
        objectId: resource.id, title, warning,
      })),
      openSession: sessionId => this.openSession(sessionId),
      archiveSession: async sessionId => {
        await this.deactivate(sessionId, "archive");
        this.refreshSleep();
      },
      restoreSession: sessionId => this.restoreSession(sessionId),
      stateChanged: (sessionId, opts) => {
        if (opts?.refreshSleep) this.refreshSleep();
        this.changed({ kind: "session.lifecycle", sessionId });
      },
      watchProgress: (sessionId, listener, opts) => this.watchProgress(sessionId, listener, opts),
      registerInteraction: (scope, opts) => this.registerInteraction(scope, opts),
      isInteractive: sessionId => this.isInteractive(sessionId),
      checkOpen: () => {
        if (this.writesClosed) throw new PluginApiError("unavailable", "The session service is closed.");
      },
    });
    modules = loadPlugins(options.plugins ?? [], { holds: this.holds, events: this.events, extensionsDirectory: join(dataRoot, applicationStorage.pluginDataDirectory), data: new SessionDataStore(db), content: this.content, refOf,
      configurationChanged: options.configurationChanged, preparedStorage: options.preparedStorage,
      pluginDependencies: options.pluginDependencies, packages: options.packages, sessions: host, sessionManagement, languageModels, shared: this.shared, isInteractive: sessionId => this.isInteractive(sessionId), onInteractionLost: (sessionId, listener) => this.onInteractionLost(sessionId, listener) });
    this.resources = modules.resources;
    this.shared.agentCatalog.bindResources(refs => {
      const workbenches = new Map<string, ReturnType<SessionTree["workbench"]> | null>();
      const snapshots: import("@asterism-app/sdk/contracts").ResourceSnapshot[] = [];
      for (const ref of refs) {
        const actual = this.tree.resourceRef(ref.id, ref.sessionId);
        if (!actual || actual.sessionId !== ref.sessionId || actual.kind !== ref.kind) continue;
        let state = workbenches.get(ref.sessionId);
        if (state === undefined) {
          try { state = this.tree.workbench(ref.sessionId); }
          catch { state = null; }
          workbenches.set(ref.sessionId, state);
        }
        const folded = state?.objects.find(item => item.id === ref.id);
        if (folded) snapshots.push({ ref: { ...actual }, title: folded.title, data: structuredClone(folded.data) });
      }
      return snapshots;
    });
    this.calls = modules.calls;
    this.entries = modules.entries;
    this.headlessCommands = modules.headlessCommands;
    this.channels = modules.channels;
    this.tools = modules.tools;
    this.plugins = modules.manifest;
    this.packages = modules.packages;
    this.configurePlugins = modules.configure;
    this.closePlugins = modules.close;
    this.releasePlugins = modules.release;
    this.restorePlugins = modules.restore;
    this.afterCommit = modules.afterCommit;
    this.prepare = modules.prepare;
    this.pluginActivity = modules.activity;
    this.retiring = modules.retiring;
    this.workbench = new SessionWorkbench(db, this.tree, this.resources, this.content);
    this.templates = new TemplateStore(db, this.tree, this.workbench, this.content, this.resources);
    modules.initialize();
    for (const session of this.tree.active()) if (this.settled(session.id)) this.tree.releaseCache(session.id);
    this.sleepPolicy = new SessionSleepPolicy({
      deadlines: this.shared.deadlines,
      sleepDays: () => this.configuration.sessionLifecycle().sleepDays,
      candidates: () => this.tree.active().filter(session => !session.keepAwake && !this.isOpen(session.id) && !this.deactivations.has(session.id)),
      settled: sessionId => this.settled(sessionId),
      sleep: sessionId => this.deactivate(sessionId, "sleep"),
      failed: error => console.error("Automatic session sleep failed.", error),
    });
    this.sleepPolicy.refresh();
  }
  /** Reconcile persisted sleep intervals at startup, on preference changes, and when the next one expires. */
  refreshArchive(notify = true): void {
    if (this.closed) return;
    this.cancelArchiveDeadline?.();
    const { archived, nextAt } = this.tree.archiveSleeping(Date.now(), this.configuration.sessionLifecycle().archiveDays);
    this.cancelArchiveDeadline = nextAt === null ? undefined : this.shared.deadlines.schedule(nextAt, () => this.refreshArchive());
    if (notify) for (const sessionId of archived) this.changed({ kind: "session.lifecycle", sessionId });
  }
  /** Inputs to the sleep deadline changed: open state, keep-awake, creation, or the configured threshold. */
  refreshSleep(): void { this.sleepPolicy?.refresh(); }
  get running(): boolean { return this.tree.active().some(session => !this.settled(session.id)); }
  disposalWarnings(scope?: { sessionId: string; objectIds?: readonly string[] }) {
    return this.resources.disposalWarnings(scope).flatMap(({ resource, warning }) => {
      // Instances awaiting lifetime cleanup may already have left the current workbench.
      if (this.tree.lifecycle(resource.sessionId) !== "active") return [];
      const object = this.tree.workbench(resource.sessionId).objects.find(object => object.id === resource.id && object.kind === resource.kind);
      return object ? [{ resource, title: object.title, warning }] : [];
    });
  }
  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = work(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  /** Session entries and template starts both change the catalog. Announce only
   * committed sessions, independently of titles, records and active watches. */
  private commitCreation(sessionId: string, initialize: () => void) {
    this.commit(sessionId, initialize, { workbench: true });
    this.refreshSleep();
    this.changed({ kind: "session.lifecycle", sessionId });
  }
  /** Single-writer synchronous commit interval: parent lookup, event recording, and cursor updates cannot interleave. */
  private committing: { sessionId: string; writer: SessionWriter; objects: Set<string>; completed: Set<string> } | null = null;
  private writesClosed = false;
  private commit<T>(sessionId: string, work: (writer: SessionWriter) => T,
    scope: { objectId?: string; workbench?: boolean; layout?: boolean } = {}): T {
    if (this.writesClosed) throw new SessionError("unavailable", "The session service is closed.");
    if (this.committing) {
      if (this.committing.sessionId !== sessionId) throw new SessionError("conflict", "A commit cannot write another session.");
      const completed = new Set(this.committing.completed);
      this.db.exec("SAVEPOINT nested_session_commit");
      try {
        const result = work(this.committing.writer);
        this.db.exec("RELEASE nested_session_commit");
        if (scope.objectId) this.committing.objects.add(scope.objectId);
        return result;
      } catch (error) {
        this.db.exec("ROLLBACK TO nested_session_commit; RELEASE nested_session_commit");
        this.committing.completed.clear();
        for (const id of completed) this.committing.completed.add(id);
        throw error;
      }
    }
    const head = this.tree.head(sessionId), before = this.tree.position(sessionId), titleBefore = this.tree.titleOf(sessionId);
    const completed = new Set<string>();
    const writer: SessionWriter = {
      append: node => this.tree.appendToTimeline(sessionId, node).id,
      complete: (id, finish) => { this.tree.complete(sessionId, id, finish); completed.add(id); },
      nodes: () => this.tree.nodes(sessionId),
    };
    const objects = new Set<string>();
    if (scope.objectId) objects.add(scope.objectId);
    const result = this.transaction(() => {
      this.committing = { sessionId, writer, objects, completed };
      try {
        const result = work(writer);
        // Resolve presence and links at the final cursor before committing and dispatching observers.
        this.tree.workbench(sessionId);
        return result;
      }
      finally { this.committing = null; }
    });
    // Titles use actual values after the outermost commit succeeds; rolled-back commits never reach here.
    const title = this.tree.titleOf(sessionId);
    if (!this.closed && title !== null && title !== titleBefore) this.events.publish(SessionTitleChanged, null, { sessionId, title });
    // Hand off to the plugin dispatch queue after commit; observer commits queue and each session notifies the UI once after draining.
    const records = this.tree.since(sessionId, head), appended = new Set(records.map(node => node.id));
    const change = { records, completed: [...completed].filter(id => !appended.has(id)).map(id => this.tree.node(sessionId, id)),
      cursorChanged: before !== this.tree.position(sessionId) };
    if (!this.closed && (change.records.length > 0 || change.completed.length > 0)) this.changed({ kind: "session.committed", sessionId });
    const resourcesChanged = change.records.some(node => workbenchRecordIds.includes(node.contract));
    if (this.watching.has(sessionId)) {
      const update = this.pendingUpdate(sessionId);
      update.nodes.push(...change.records);
      for (const node of change.completed) update.completed.set(node.id, node);
      for (const objectId of objects) update.objects.add(objectId);
      for (const node of [...change.records, ...change.completed]) {
        if (node.source?.resource) update.objects.add(node.source.resource.id);
      }
      update.workbench ||= !!scope.workbench || resourcesChanged;
      update.layout ||= !!scope.layout;
    } else if (!this.closed && (resourcesChanged || (scope.workbench && change.cursorChanged))) {
      this.changed({ kind: "session.resources", sessionId });
    }
    if (this.closed) this.notify(sessionId);
    else this.afterCommit(sessionId, change, id => this.notify(id));
    return result;
  }
  /** History movement waits for timeline-dependent work and retirement; captured requests retain resources independently. */
  private settled(sessionId: string): boolean {
    if (!this.pluginActivity || !this.retiring || !this.resources) return true;
    const activity = this.pluginActivity(sessionId);
    return ![...this.pendingCreations.values()].some(value => value.sessionId === sessionId)
      && ![...this.pendingActions.values()].some(ref => ref.sessionId === sessionId)
      && activity.busy.length === 0
      && this.retiring(sessionId).length === 0
      && this.resources.controllers().every(controller => (controller.activity?.(sessionId).busy.length ?? 0) === 0);
  }
  private workbenchChanged(sessionId: string): void {
    if (this.closed || !this.watching.has(sessionId)) return;
    this.pendingUpdate(sessionId).workbench = true;
    this.notify(sessionId);
  }
  private notify(sessionId: string): void {
    const update = this.updates.get(sessionId);
    this.updates.delete(sessionId);
    if (!this.watching.has(sessionId)) {
      if (this.settled(sessionId)) this.tree.releaseCache(sessionId);
      return;
    }
    if (!update || this.closed) return;
    const title = this.tree.title(sessionId);
    this.changed({ kind: "session.changed", sessionId, nodes: update.nodes, title, cursor: this.tree.cursor(sessionId),
      ...(update.completed.size ? { completed: [...update.completed.values()] } : {}),
      objects: update.workbench ? [] : [...update.objects].flatMap(id => {
        const object = this.workbench.object(sessionId, id);
        return object ? [object] : [];
      }),
      ...(update.workbench ? { workbench: this.workbench.project(sessionId, title, this.retiring(sessionId), this.holds.links(sessionId)) } : {}),
      ...(update.layout && !update.workbench ? { layout: this.workbench.layout(sessionId) } : {}),
    });
  }
  private pendingUpdate(sessionId: string) {
    let update = this.updates.get(sessionId);
    if (!update) { update = { nodes: [], completed: new Map(), objects: new Set<string>(), workbench: false, layout: false }; this.updates.set(sessionId, update); }
    return update;
  }
  private progress(sessionId: string): SessionProgress {
    const resources = this.resources.controllers().map(controller => controller.activity?.(sessionId) ?? { busy: [], live: [] });
    const plugin = this.pluginActivity(sessionId);
    return {
      busyObjectIds: [...new Set([...resources.flatMap(a => a.busy), ...plugin.busy,
        ...[...this.pendingActions.values()].filter(ref => ref.sessionId === sessionId).map(ref => ref.id)])],
      timelineBusy: [...this.pendingCreations.values()].some(item => item.sessionId === sessionId)
        || this.retiring(sessionId).length > 0,
      // During input, tool arguments travel only as argumentsText; the frontend derives previews.
      live: [...resources.flatMap(a => a.live), ...plugin.live] };
  }
  private progressChanged(sessionId: string): void {
    if (this.sleepPolicy?.isWaiting(sessionId) && this.settled(sessionId)) this.sleepPolicy.refresh();
    if (!this.watching.has(sessionId) && this.settled(sessionId)) this.tree.releaseCache(sessionId);
    const watch = this.watching.get(sessionId);
    if (!watch || this.closed) return;
    const previous = watch.progress;
    const progress = this.progress(sessionId);
    // Deliver streaming text as block deltas: appends send only tails and unchanged blocks are not resent.
    const live = diffLive(previous.live, progress.live);
    if (!live && previous.timelineBusy === progress.timelineBusy
      && previous.busyObjectIds.length === progress.busyObjectIds.length
      && previous.busyObjectIds.every(id => progress.busyObjectIds.includes(id))) return;
    watch.progress = progress;
    this.changed({ kind: "session.progress", sessionId, busyObjectIds: progress.busyObjectIds, timelineBusy: progress.timelineBusy, live });
    const watchers = this.progressWatchers.get(sessionId);
    if (watchers?.size) {
      const snapshot: SessionProgressSnapshot = { sessionId, ...structuredClone(progress) };
      for (const entry of [...watchers]) {
        if (!entry.owner.active) continue;
        try { entry.listener(structuredClone(snapshot)); }
        catch (error) { console.error("Session progress watcher failed.", error); }
      }
    }
  }
  current(sessionId: string): SessionData {
    const view = this.tree.view(sessionId);
    const nodes = [...view.index({ scope: "session" })];
    const pending = nodes.filter(node => node.pending).map(info => this.tree.node(sessionId, info.id));
    const cursor = this.tree.cursor(sessionId);
    const title = this.tree.title(sessionId);
    return { sessionId, title, cursor, nodes, pending, progress: this.progress(sessionId),
      workbench: this.workbench.project(sessionId, title, this.retiring(sessionId), this.holds.links(sessionId)) };
  }
  /** Resource command entry: prepare outside transactions, then before rechecks current-path membership within the execution commit transaction. */
  private async invoke(sessionId: string, objectId: string, raw: ResourceCall, inputScopeId?: string): Promise<void> {
    const resource = this.object(sessionId, objectId);
    const controller = this.resources.controller(resource.kind);
    if (!controller?.execute) throw new SessionError("invalid_request", "This resource has no actions.");
    const content = this.content.fork(inputScopeId, { kind: "resource", sessionId, objectId, resourceKind: resource.kind, contractId: raw.id });
    await this.invokeResource({ sessionId, id: objectId, kind: resource.kind }, raw, content);
  }
  /** Frontend and backend actions share preparation and object queues; this content hold covers preparation, queuing, and actual execution. */
  private async invokeResource(ref: ResourceRef, raw: ResourceCall, content: ContentLease,
    options: { signal?: AbortSignal; check?(): void } = {}): Promise<void> {
    const pending = Symbol();
    const abortContent = () => content.controller.abort();
    options.signal?.addEventListener("abort", abortContent, { once: true });
    try {
      options.signal?.throwIfAborted(); options.check?.();
      const resource = this.requireRef(ref.sessionId, ref);
      const controller = this.resources.controller(ref.kind);
      if (!controller?.execute) throw new SessionError("invalid_request", "This resource has no actions.");
      controller.assertActionEntry?.(ref.id);
      this.pendingActions.set(pending, ref);
      this.progressChanged(ref.sessionId);
      const command = await this.prepareCommand(ref.kind, raw, { sessionId: ref.sessionId, objectId: ref.id, content }, options.signal);
      options.signal?.throwIfAborted(); options.check?.();
      await controller.execute({ sessionId: ref.sessionId, resource, signal: options.signal }, command, () => {
        options.check?.(); this.requireRef(ref.sessionId, ref, true);
      });
    } finally {
      options.signal?.removeEventListener("abort", abortContent);
      try { await content.close(); }
      finally {
        this.pendingActions.delete(pending);
        this.progressChanged(ref.sessionId);
      }
    }
  }
  private async invokeFromPlugin(sessionId: string, contract: ActionContract<unknown>, target: ResourceRef, input: Json,
    options: ResourceActionOptions & { owner: string; check(): void }): Promise<void> {
    options.check(); options.signal?.throwIfAborted();
    this.requireRef(sessionId, target);
    if (!this.resources.controller(target.kind)?.actionContracts?.includes(contract))
      throw new PluginApiError("invalid_argument", "Use the registered action contract instance for this resource.");
    const value = jsonSchema.parse(input);
    const lease = this.content.scope({ kind: "resource", sessionId, objectId: target.id, resourceKind: target.kind, contractId: contract.id });
    try {
      this.content.retain(lease, value, options.content, options.owner);
      await this.invokeResource(target, { id: contract.id, input: value }, lease, options);
    } finally { await lease.close(); }
  }
  private async prepareCommand(kind: string, raw: ResourceCall, context: { sessionId: string; objectId: string; content?: ContentLease }, request?: AbortSignal): Promise<ParsedCall> {
    const deadline = new AbortController();
    const timeout = setTimeout(() => deadline.abort(new Error("Action preparation timed out.")), 10_000);
    const signal = request ? AbortSignal.any([request, deadline.signal]) : deadline.signal;
    try { return await this.prepare(kind, raw, { ...context, signal }); }
    catch (error) {
      if (error instanceof PluginApiError) throw sessionPluginError(error);
      throw new SessionError("unavailable", "A plugin could not prepare this command.");
    }
    finally { clearTimeout(timeout); }
  }
  private object(sessionId: string, objectId: string): FoldedObject {
    const object = this.tree.workbench(sessionId).objects.find(o => o.id === objectId);
    if (!object) throw new SessionError("not_found", "Object not found on the current session path.");
    return object;
  }
  private requireRef(sessionId: string, ref: ResourceRef, finishingAction = false): FoldedObject {
    if (this.closed && !finishingAction) throw new SessionError("unavailable", "The session service is closed.");
    if (ref.sessionId !== sessionId) throw new SessionError("invalid_request", "The resource belongs to another session.");
    const object = this.object(sessionId, ref.id);
    if (object.kind !== ref.kind) throw new SessionError("invalid_request", "The resource type does not match its reference.");
    return object;
  }
  /** Frontend and plugins share identity, finalization, and transaction checks. */
  private setLink(sessionId: string, receiver: ResourceRef, resource: ResourceRef, linked: boolean): void {
    this.commit(sessionId, () => {
      this.requireRef(sessionId, receiver); this.requireRef(sessionId, resource);
      this.workbench.mutate({ type: "link.set", sessionId, receiverId: receiver.id, resourceId: resource.id, linked });
    });
  }
  private removeResource(sessionId: string, ref: ResourceRef): void {
    this.commit(sessionId, () => {
      const target = this.requireRef(sessionId, ref);
      if ([...this.pendingActions.values()].some(item => item.sessionId === sessionId && item.id === target.id)
        || this.pluginActivity(sessionId).busy.includes(target.id)
        || this.resources.controllers().some(controller => controller.activity?.(sessionId).busy.includes(target.id)))
        throw new SessionError("conflict", "Wait for this resource to settle before removing it.");
      this.workbench.mutate({ type: "object.remove", sessionId, objectId: ref.id });
    });
  }
  private assignTitle(sessionId: string, text: string, source: Source, detail?: Presentation): void {
    const data = SessionTitleAssigned.schema.parse({ title: text.replace(/\s+/gu, " ").trim(), ...(detail ? { detail } : {}) });
    this.commit(sessionId, writer => {
      writer.append({ contract: SessionTitleAssigned.id, data, source, model: null, recipient: null });
      this.tree.setTitle(sessionId, data.title);
    });
  }

  private renameResource(sessionId: string, ref: ResourceRef, text: string): string {
    const parsed = resourceTitleSchema.safeParse(text);
    if (!parsed.success) throw new SessionError("invalid_request", "The resource title must contain non-whitespace text and be at most 160 characters.");
    const title = parsed.data.trim();
    this.commit(sessionId, () => {
      this.requireRef(sessionId, ref);
      this.workbench.mutate({ type: "object.rename", sessionId, objectId: ref.id, title });
    });
    return title;
  }
  private readonly pendingActions = new Map<symbol, ResourceRef>();
  private readonly pendingCreations = new Map<symbol, { sessionId: string; controller: AbortController; done: Promise<ResourceCreationResult> }>();
  private createResource(sessionId: string, kind: string, call: ResourceCall, content: ContentLease,
    options: { signal?: AbortSignal; position?: { x: number; y: number }; linkTo?: ResourceRef; resources?: readonly ResourceRef[]; check?(): void } = {}): Promise<ResourceCreationResult> {
    const controller = new AbortController();
    const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    const key = Symbol();
    const abortContent = () => content.controller.abort();
    signal.addEventListener("abort", abortContent, { once: true });
    // Register first to prevent cursor movement during asynchronous preparation; successful commits always append to the current timeline.
    let resolve!: (ref: ResourceCreationResult) => void, reject!: (error: unknown) => void;
    const done = new Promise<ResourceCreationResult>((accept, fail) => { resolve = accept; reject = fail; });
    const pending = { sessionId, controller, done };
    this.pendingCreations.set(key, pending);
    this.progressChanged(sessionId);
    void (async () => {
      try {
        if (this.closed) throw new SessionError("unavailable", "The session service is closed.");
        this.tree.cursor(sessionId);
        signal.throwIfAborted(); options.check?.();
        const backend = this.resources.controller(kind);
        if (!backend?.prepareCreate || !backend.create) throw new SessionError("invalid_request", "This resource type cannot be created.");
        const input = await backend.prepareCreate(call, signal, content);
        return this.commit(sessionId, () => {
          signal.throwIfAborted(); options.check?.();
          if (this.closed) throw new SessionError("unavailable", "The session service is closed.");
          if (options.linkTo) this.requireRef(sessionId, options.linkTo);
          for (const resource of options.resources ?? []) this.requireRef(sessionId, resource);
          const id = this.workbench.create(sessionId, kind, input, options.position ?? this.workbench.placement(sessionId, kind, options.linkTo?.id), content);
          const ref = { sessionId, id, kind };
          if (options.linkTo) this.setLink(sessionId, options.linkTo, ref, true);
          for (const resource of options.resources ?? []) this.setLink(sessionId, ref, resource, true);
          return { ...ref, title: this.requireRef(sessionId, ref).title };
        });
      } finally {
        signal.removeEventListener("abort", abortContent);
        await content.close();
        this.pendingCreations.delete(key);
        this.progressChanged(sessionId);
      }
    })().then(resolve, reject);
    return done;
  }
  private async createFromPlugin(sessionId: string, contract: CreationContract<unknown>, input: Json,
    options: ResourceCreationOptions & { owner: string; check(): void }): Promise<ResourceCreationResult> {
    options.check();
    if (this.resources.controller(contract.resource.kind)?.creationContract !== contract)
      throw new PluginApiError("invalid_argument", "Use the registered creation contract instance.");
    const value = jsonSchema.parse(input);
    const lease = this.content.scope({ kind: "resource", sessionId, resourceKind: contract.resource.kind, contractId: contract.id });
    try {
      this.content.retain(lease, value, options.content, options.owner);
      return await this.createResource(sessionId, contract.resource.kind, { id: contract.id, input: value }, lease, options);
    } finally { await lease.close(); }
  }
  /** Renderer file consumption resolves through the same FileRef rules as plugin consumers. */
  openFile(ref: FileRef, signal: AbortSignal): AsyncIterable<Uint8Array> {
    return this.resources.openFile(ref, { refOf: (id, sessionId) => this.tree.resourceRef(id, sessionId), workbench: id => this.tree.workbench(id) }, signal);
  }
  isInteractive(sessionId: string): boolean {
    return this.workspaceInteractionProviders.size > 0 || (this.sessionInteractionProviders.get(sessionId)?.size ?? 0) > 0;
  }
  onInteractionLost(sessionId: string, listener: () => void): () => void {
    if (!this.isInteractive(sessionId)) {
      try { listener(); } catch { /* Listener errors are isolated. */ }
      return () => {};
    }
    const set = this.interactionLostListeners.get(sessionId) ?? new Set<() => void>();
    set.add(listener);
    this.interactionLostListeners.set(sessionId, set);
    return () => {
      const current = this.interactionLostListeners.get(sessionId);
      if (!current) return;
      current.delete(listener);
      if (!current.size) this.interactionLostListeners.delete(sessionId);
    };
  }
  private notifyInteractionLost(sessionId: string): void {
    if (this.isInteractive(sessionId)) return;
    const listeners = this.interactionLostListeners.get(sessionId);
    if (!listeners) return;
    this.interactionLostListeners.delete(sessionId);
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* Listener errors are isolated. */ }
    }
  }
  private openSession(sessionId: string, watchOwner?: SessionWatchOwner): void {
    const woke = this.tree.open(sessionId);
    this.sleepPolicy?.opened(sessionId);
    // Register observers before restored objects can publish activity.
    if (watchOwner) this.addWatch(sessionId, watchOwner, "open", { busyObjectIds: [], timelineBusy: false, live: [] });
    if (woke) {
      this.refreshArchive();
      this.restorePlugins(sessionId);
      this.changed({ kind: "session.lifecycle", sessionId, reactivated: true });
    }
    this.refreshSleep();
  }
  private restoreSession(sessionId: string): void {
    this.tree.restore(sessionId);
    this.restorePlugins(sessionId);
    this.refreshSleep();
    this.changed({ kind: "session.lifecycle", sessionId, reactivated: true });
  }
  private isOpen(sessionId: string): boolean {
    const watch = this.watching.get(sessionId);
    return !!watch && [...watch.owners.values()].includes("open");
  }
  private addWatch(sessionId: string, owner: SessionWatchOwner, mode: "open" | "watch", initial: SessionProgress): void {
    let watch = this.watching.get(sessionId);
    if (!watch) this.watching.set(sessionId, watch = { owners: new Map(), progress: initial });
    watch.owners.set(owner, mode);
  }
  private assertActiveSession(sessionId: string): void {
    const state = this.tree.lifecycle(sessionId);
    if (!state) throw new PluginApiError("not_found", "Session not found.");
    if (state !== "active") throw new PluginApiError("unavailable", "Session is not active.");
  }
  watchProgress(
    sessionId: string,
    listener: (progress: SessionProgressSnapshot) => void,
    options?: { readonly signal?: AbortSignal },
  ): SessionProgressWatch {
    if (this.closed) throw new PluginApiError("unavailable", "The session service is closed.");
    this.assertActiveSession(sessionId);
    const currentProgress = this.progress(sessionId);
    const current: SessionProgressSnapshot = { sessionId, ...structuredClone(currentProgress) };
    if (options?.signal?.aborted) {
      return { current, close() {} };
    }
    const owner = { active: true };
    const entry = { owner, listener };
    this.addWatch(sessionId, owner, "watch", currentProgress);
    const watchers = this.progressWatchers.get(sessionId) ?? new Set();
    watchers.add(entry);
    this.progressWatchers.set(sessionId, watchers);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      owner.active = false;
      options?.signal?.removeEventListener("abort", close);
      const set = this.progressWatchers.get(sessionId);
      if (set) {
        set.delete(entry);
        if (!set.size) this.progressWatchers.delete(sessionId);
      }
      this.unwatch(sessionId, owner);
    };
    options?.signal?.addEventListener("abort", close, { once: true });
    return { current, close };
  }
  registerInteraction(scope: InteractionScope, options?: { readonly signal?: AbortSignal }): InteractionHandle {
    if (this.closed) throw new PluginApiError("unavailable", "The session service is closed.");
    if (scope.kind === "session") this.assertActiveSession(scope.sessionId);
    if (options?.signal?.aborted) return { close() {} };
    const token = Symbol("interaction-provider");
    if (scope.kind === "workspace") {
      this.workspaceInteractionProviders.add(token);
    } else {
      const providers = this.sessionInteractionProviders.get(scope.sessionId) ?? new Set<symbol>();
      providers.add(token);
      this.sessionInteractionProviders.set(scope.sessionId, providers);
    }
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      options?.signal?.removeEventListener("abort", close);
      if (scope.kind === "workspace") {
        this.workspaceInteractionProviders.delete(token);
        if (!this.workspaceInteractionProviders.size) {
          for (const sessionId of [...this.interactionLostListeners.keys()]) this.notifyInteractionLost(sessionId);
        }
      } else {
        const set = this.sessionInteractionProviders.get(scope.sessionId);
        if (set) {
          set.delete(token);
          if (!set.size) this.sessionInteractionProviders.delete(scope.sessionId);
        }
        this.notifyInteractionLost(scope.sessionId);
      }
    };
    options?.signal?.addEventListener("abort", close, { once: true });
    return { close };
  }
  /** Disconnect releases only this connection's established watches; pending admission checks its active flag. */
  releaseWatches(owner: SessionWatchOwner): void {
    for (const sessionId of this.watching.keys()) this.unwatch(sessionId, owner);
  }
  isWatching(sessionId: string, owner: SessionWatchOwner): boolean {
    return this.watching.get(sessionId)?.owners.has(owner) ?? false;
  }
  private unwatch(sessionId: string, owner: SessionWatchOwner): void {
    const owners = this.watching.get(sessionId)?.owners;
    if (!owners) return;
    const mode = owners.get(owner);
    if (!owners.delete(owner)) return;
    if (mode === "open") this.refreshSleep();
    if (owners.size) return;
    this.watching.delete(sessionId);
    if (this.settled(sessionId)) this.tree.releaseCache(sessionId);
  }
  async execute(raw: unknown, watchOwner: SessionWatchOwner = this.localWatchOwner): Promise<SessionReply> {
    if (this.closed) throw new SessionError("unavailable", "The session service is closed.");
    const parsed = sessionCommandSchema.safeParse(raw);
    if (!parsed.success) throw new SessionError("invalid_request", "Invalid session command.");
    const command = parsed.data;
    switch (command.type) {
      case "template.source": return { kind: "template.source", objects: this.templates.source(command.sessionId) };
      case "template.save": return { kind: "template.saved", templateId: this.transaction(() =>
        this.templates.save(command.sessionId, command.title, command.objectIds, command.folderId)) };
      case "template.replace":
        this.transaction(() => this.templates.replace(command.templateId, command.sessionId, command.objectIds));
        return { kind: "template.saved", templateId: command.templateId };
      case "template.rename":
        this.transaction(() => this.templates.rename(command.templateId, command.title));
        return { kind: "template.renamed" };
      case "template.delete":
        this.transaction(() => this.templates.delete(command.templateId));
        return { kind: "template.deleted" };
      case "template.start": {
        const sessionId = randomUUID();
        const started = performance.now();
        const progress = (stage: string) => {
          console.info(`Template start. sessionId=${sessionId} stage=${stage} elapsedMs=${Math.round(performance.now() - started)}`);
        };
        progress("started");
        try {
          this.commitCreation(sessionId, () => this.templates.instantiate(command.templateId, sessionId, progress));
          progress("completed");
          return { kind: "accepted", sessionId };
        } catch (error) {
          progress("failed");
          throw error;
        }
      }
      case "resources.read": return { kind: "resources", objects: this.tree.savedResources(command.sessionId) };
      case "preview": return { kind: "preview", preview: this.tree.preview(command.sessionId) };
      case "records.read": {
        const nodes = this.tree.readStoredNodes(command.sessionId, command.ids);
        return { kind: "records", nodes: command.ids.map(id => nodes.get(id)!) };
      }
      case "open":
      case "watch":
      case "unwatch": {
        // Resume all watch changes in command order, even when there is no cleanup to await.
        await this.deactivations.get(command.sessionId);
        if (command.type === "unwatch") {
          this.unwatch(command.sessionId, watchOwner);
          return { kind: "accepted", sessionId: command.sessionId };
        }
        if (this.closed || !watchOwner.active) throw new SessionError("unavailable", "The watch connection is closed.");
        if (command.type === "open") this.openSession(command.sessionId, watchOwner);
        const data = this.current(command.sessionId);
        if (command.type === "watch") this.addWatch(command.sessionId, watchOwner, "watch", data.progress);
        this.watching.get(command.sessionId)!.progress = data.progress;
        this.changed({ kind: "session.snapshot", sessionId: command.sessionId, data });
        return { kind: "accepted", sessionId: command.sessionId };
      }
      case "select":
        if (!this.settled(command.sessionId)) throw new SessionError("conflict", "Wait for all captured resources to settle before moving through history.");
        this.commit(command.sessionId, () => this.tree.select(command.sessionId, command.nodeId), { workbench: true });
        return { kind: "accepted", sessionId: command.sessionId };
      case "disposal.warnings": {
        if (this.tree.lifecycle(command.sessionId) === "sleeping") return { kind: "warnings", warnings: [] };
        return { kind: "warnings", warnings: this.disposalWarnings(command).map(({ resource, title, warning }) =>
          ({ objectId: resource.id, title, warning })) };
      }
      case "archive":
        await this.deactivate(command.sessionId, "archive");
        this.refreshSleep();
        return { kind: "accepted", sessionId: command.sessionId };
      case "restore":
        this.restoreSession(command.sessionId);
        return { kind: "accepted", sessionId: command.sessionId };
      case "rename":
        try { this.assignTitle(command.sessionId, command.title, null); }
        catch (error) {
          if (error instanceof PluginApiError) throw sessionPluginError(error);
          throw error;
        }
        return { kind: "accepted", sessionId: command.sessionId };
      case "resource.command": {
        const resource = this.object(command.sessionId, command.objectId);
        const controller = this.resources.controller(resource.kind);
        if (!controller?.execute) throw new SessionError("invalid_request", "This resource has no actions.");
        await this.invoke(command.sessionId, command.objectId, command.command, command.contentScopeId);
        return { kind: "accepted", sessionId: command.sessionId };
      }
      case "resource.create": {
        this.tree.cursor(command.sessionId);
        const abort = new AbortController();
        const requestKey = command.requestId ? `${command.sessionId}/${command.requestId}` : undefined;
        if (requestKey && this.creating.has(requestKey)) throw new SessionError("conflict", "This creation request is already running.");
        const content = this.content.fork(command.contentScopeId, { kind: "resource", sessionId: command.sessionId, resourceKind: command.kind, contractId: command.creation.id });
        if (requestKey) this.creating.set(requestKey, abort);
        try {
          const linkTo = command.linkToId ? (() => {
            const target = this.object(command.sessionId, command.linkToId);
            return { sessionId: command.sessionId, id: target.id, kind: target.kind };
          })() : undefined;
          const resource = await this.createResource(command.sessionId, command.kind, { ...command.creation, input: command.input }, content,
            { signal: abort.signal, position: command.position, linkTo });
          return { kind: "resource.created", sessionId: command.sessionId, objectId: resource.id };
        } catch (error) {
          if (abort.signal.aborted) throw new SessionError("conflict", "The creation was cancelled.");
          throw error;
        } finally {
          if (requestKey) this.creating.delete(requestKey);
          await content.close();
        }
      }
      case "resource.create.cancel":
        this.creating.get(`${command.sessionId}/${command.requestId}`)?.abort();
        return { kind: "accepted", sessionId: command.sessionId };
      default: {
        if (command.type === "object.remove") {
          const target = this.object(command.sessionId, command.objectId);
          this.removeResource(command.sessionId, { sessionId: command.sessionId, id: target.id, kind: target.kind });
        } else if (command.type === "object.rename") {
          const target = this.object(command.sessionId, command.objectId);
          this.renameResource(command.sessionId, { sessionId: command.sessionId, id: target.id, kind: target.kind }, command.title);
        } else if (command.type === "link.set") {
          const receiver = this.object(command.sessionId, command.receiverId), resource = this.object(command.sessionId, command.resourceId);
          this.setLink(command.sessionId, { sessionId: command.sessionId, id: receiver.id, kind: receiver.kind },
            { sessionId: command.sessionId, id: resource.id, kind: resource.kind }, command.linked);
        } else this.commit(command.sessionId, () => this.workbench.mutate(command), { layout: true });
        return { kind: "accepted", sessionId: command.sessionId };
      }
    }
  }
  /** In-flight session assembly is deduplicated by the contributing plugin and retry key. */
  private starting = new Map<string, Promise<string>>();
  /** Creation request under preparation; cancellation aborts preparation only, without rolling back committed transactions. */
  private creating = new Map<string, AbortController>();
  /** Input binds only assembled contracts without creating objects early or granting access to other resources. */
  openContentInput(target: ContentTarget): ContentLease {
    if (this.closed) throw new SessionError("unavailable", "The session service is closed.");
    if (target.kind === "call") return this.content.scope(this.calls.contentTarget(target.contractId));
    if (target.kind === "entry") return this.content.scope(this.entries.contentTarget(target.contractId));
    const controller = this.resources.controller(target.resourceKind);
    if (target.objectId) {
      if (!target.sessionId || this.object(target.sessionId, target.objectId).kind !== target.resourceKind
        || !controller?.actionContracts?.some(action => action.id === target.contractId))
        throw new SessionError("invalid_request", "The content input does not match this object action.");
    } else {
      if (controller?.creationContract?.id !== target.contractId) throw new SessionError("invalid_request", "Unknown content creation contract.");
      if (target.sessionId) this.tree.cursor(target.sessionId);
    }
    return this.content.scope(target);
  }
  /** Plugin-scoped retry keys recover committed sessions without repeating preparation or initialization. */
  private initializeSession(owner: string, key: string, prepare: Parameters<SessionHost["initialize"]>[2], options: Parameters<SessionHost["initialize"]>[3]): Promise<string> {
    if (!key.trim()) throw new PluginApiError("invalid_argument", "A session creation key is required.");
    const receipt = JSON.stringify([owner, key]);
    const pending = this.starting.get(receipt);
    if (pending) return pending;
    const run = this.initializeSessionOnce(owner, receipt, prepare, options).finally(() => this.starting.delete(receipt));
    this.starting.set(receipt, run);
    return run;
  }
  private async initializeSessionOnce(owner: string, key: string, prepare: Parameters<SessionHost["initialize"]>[2], options: Parameters<SessionHost["initialize"]>[3]): Promise<string> {
    const prior = this.db.prepare("SELECT session_id FROM session_submissions WHERE id = ?").get(key) as { session_id: string } | undefined;
    if (prior) return prior.session_id;
    const { signal } = options;
    signal.throwIfAborted();
    const sessionId = randomUUID();
    const prepared = new Map<PreparedCreation, { id: string; kind: string; input: Json; content: ContentLease }>();
    const holds: { close(): Promise<void> }[] = [];
    const initialContent = this.content.scope();
    let active = true;
    /** Each prepared input owns a content scope holding the references it carries from the caller's reader. */
    const stage = (resourceKind: string, contractId: string, value: Json) => {
      if (!active) throw new PluginApiError("unavailable", "Session preparation has ended.");
      signal.throwIfAborted();
      const input = jsonSchema.parse(value);
      const content = this.content.scope({ kind: "resource", resourceKind, contractId });
      holds.push(content);
      this.content.retain(content, input, options.content, owner);
      return { input, content };
    };
    try {
      const initialization = await prepare({ signal, prepare: async (contract, value) => {
        const controller = this.resources.controller(contract.resource.kind);
        if (controller?.creationContract !== contract || !controller.prepareCreate)
          throw new PluginApiError("invalid_argument", "Use the registered resource creation contract.");
        const { input, content } = stage(contract.resource.kind, contract.id, value);
        const parsed = await controller.prepareCreate({ id: contract.id, input }, signal, content);
        const token = {} as PreparedCreation;
        prepared.set(token, { id: createResourceId(), kind: contract.resource.kind, input: parsed, content });
        return token;
      }, prepareAction: async <I, O extends Json>(token: PreparedCreation, contract: ActionContract<I, O>, value: NoInfer<I> & Json): Promise<O> => {
        const resource = prepared.get(token);
        if (!resource || resource.kind !== contract.resource.kind
          || !this.resources.controller(resource.kind)?.actionContracts?.includes(contract))
          throw new PluginApiError("invalid_argument", "Use a registered action for this prepared resource.");
        const { input, content } = stage(resource.kind, contract.id, value);
        const parsed = await this.prepare(resource.kind, { id: contract.id, input }, { sessionId, objectId: resource.id, signal, content });
        return parsed.value as O;
      } });
      active = false;
      signal.throwIfAborted();
      if (this.closed) throw new PluginApiError("unavailable", "The session service is closed.");
      const title = resourceTitleSchema.parse(initialization.title).trim();
      this.commitCreation(sessionId, () => {
        this.tree.create(title, sessionId, options.folderId);
        initialization.initialize(sessionId, {
          create: token => {
            const value = prepared.get(token);
            if (!value) throw new PluginApiError("invalid_argument", "The resource was not prepared in this session creation attempt.");
            prepared.delete(token);
            const id = this.workbench.createWith(sessionId, value.kind, value.id, value.input, this.workbench.placement(sessionId, value.kind), value.content);
            return { sessionId, id, kind: value.kind, title: this.object(sessionId, id).title };
          },
          link: (receiverId, resourceId) => {
            try {
              this.workbench.mutate({ type: "link.set", sessionId, receiverId, resourceId, linked: true });
            } catch (error) {
              if (error instanceof SessionError) {
                throw new PluginApiError(error.code === "not_found" ? "not_found" : "invalid_argument", error.message);
              }
              throw error;
            }
          },
          setInitialLayout: layout => {
            const live = new Set(this.tree.workbench(sessionId).objects.map(object => object.id));
            const seen = new Set<string>();
            const raw: { id: string; owner: null; size: number | null; view: { kind: "object"; objectId: string } }[] = [];
            for (const entry of layout.islands) {
              if (!live.has(entry.objectId)) throw new PluginApiError("invalid_argument", "Initial layout references an unknown session object.");
              if (seen.has(entry.objectId)) continue;
              seen.add(entry.objectId);
              raw.push({ id: objectIslandId(entry.objectId), owner: null, size: entry.size ?? null, view: { kind: "object", objectId: entry.objectId } });
            }
            const parsed = sessionIslandsSchema.safeParse(raw);
            if (!parsed.success) throw new PluginApiError("invalid_argument", "Initial island layout is invalid.");
            if (layout.focusedObjectId != null && !seen.has(layout.focusedObjectId)) {
              throw new PluginApiError("invalid_argument", "Initial focused object must be included in initial islands.");
            }
            const focusedIslandId = layout.focusedObjectId ? objectIslandId(layout.focusedObjectId) : null;
            const canvasVisible = parsed.data.length === 0 ? true : (layout.canvasVisible ?? true);
            this.workbench.mutate({ type: "islands.set", sessionId, islands: parsed.data, focusedIslandId, canvasVisible });
          },
        }, initialContent);
        this.db.prepare("INSERT INTO session_submissions (id, session_id) VALUES (?, ?)").run(key, sessionId);
      });
      return sessionId;
    } finally {
      active = false;
      await Promise.all([...holds, initialContent].map(hold => hold.close()));
    }
  }
  /** Both reasons end object lifetimes; only archival starts the recycle-bin retention period. */
  private async deactivate(sessionId: string, reason: "sleep" | "archive"): Promise<void> {
    if (this.deactivations.has(sessionId)) throw new SessionError("conflict", "This session is already being deactivated.");
    const state = this.tree.lifecycle(sessionId);
    if (!state || (reason === "sleep" && state === "sleeping")) throw new SessionError("not_found", "Session not found.");
    if (state === "sleeping") {
      this.tree.archive(sessionId);
      this.refreshArchive();
      this.changed({ kind: "session.lifecycle", sessionId });
      return;
    }
    const work = this.releaseSession(sessionId, reason).finally(() => this.deactivations.delete(sessionId));
    this.deactivations.set(sessionId, work);
    return work;
  }
  private async releaseSession(sessionId: string, reason: "sleep" | "archive"): Promise<void> {
    this.watching.delete(sessionId);
    const watchers = this.progressWatchers.get(sessionId);
    if (watchers) {
      for (const entry of watchers) entry.owner.active = false;
      this.progressWatchers.delete(sessionId);
    }
    this.sessionInteractionProviders.delete(sessionId);
    this.notifyInteractionLost(sessionId);
    this.updates.delete(sessionId);
    for (const [key, controller] of this.creating) if (key.startsWith(`${sessionId}/`)) controller.abort();
    const creations = [...this.pendingCreations.values()].filter(pending => pending.sessionId === sessionId);
    for (const pending of creations) pending.controller.abort();
    await Promise.allSettled(creations.map(pending => pending.done));
    await this.releasePlugins(sessionId);
    if (reason === "archive") this.tree.archive(sessionId);
    else { this.tree.sleep(sessionId); this.refreshArchive(); }
    this.changed({ kind: "session.lifecycle", sessionId });
  }
  async close(): Promise<void> {
    this.closed = true;
    for (const watchers of this.progressWatchers.values()) {
      for (const entry of watchers) entry.owner.active = false;
    }
    this.progressWatchers.clear();
    this.workspaceInteractionProviders.clear();
    this.sessionInteractionProviders.clear();
    for (const sessionId of [...this.interactionLostListeners.keys()]) this.notifyInteractionLost(sessionId);
    this.interactionLostListeners.clear();
    this.sleepPolicy?.close();
    this.cancelArchiveDeadline?.();
    for (const pending of this.pendingCreations.values()) pending.controller.abort();
    // Archive/sleep release still uses plugin presence and shared services. Join every accepted release before closing them.
    const deactivated = this.deactivations.size ? await Promise.allSettled(this.deactivations.values()) : [];
    const errors = deactivated.flatMap(result => result.status === "rejected" ? [result.reason] : []);
    try { await this.closePlugins(); } catch (error) { errors.push(error); }
    this.closeModelTransports();
    try { await this.shared.close(); } catch (error) { errors.push(error); }
    // Failed/cancelled business work is a terminal outcome, not a shutdown failure.
    await Promise.allSettled([...this.pendingCreations.values()].map(pending => pending.done));
    await Promise.allSettled([...this.starting.values()]);
    try { await this.content.close(); } catch (error) { errors.push(error); }
    this.writesClosed = true;
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, "Session cleanup failed.");
  }
}
