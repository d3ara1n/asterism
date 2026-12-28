import { Component, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  RendererCallsProvider, RendererEntriesProvider, RendererIslandPanelProvider, RendererIslandProvider, RendererPreferencesProvider, RendererResourceNavigationProvider, useRendererCalls, useRendererEntries, useRendererApplication,
  type RendererInputOptions, type RendererIsland, type RendererIslandSpec, type RendererIslandNavigation, type RendererCalls, type RendererEntries, type RendererReceipt, type RendererResourceIdentity, type RendererResourceNavigation,
} from "@asterism-app/sdk/renderer";
import { pluginOf, resourceCall, type ResourceRef, type FileRef, type ContentRef, type ActionContract, type Json } from "@asterism-app/sdk/contracts";
import { AppWindow, ExternalLink, FileDown, FolderOpen, LocateFixed } from "lucide-react";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { objectsMessages } from "../../messages/objects";
import { pluginsMessages as messages } from "../../messages/plugins";
import { useModuleViews } from "../../modules/views";
import { channels, runtime } from "../../runtime";
import { useI18n } from "../../shared/i18n";
import { operationSucceeded, toast } from "../../shared/toast";
import { IslandPanel, panelIslandWidth } from "../../shared/weave/IslandPanel";
import { useIsland, type IslandApi, type IslandSpec } from "../../shared/weave/Weave";
import { contentCommand, contentReader, previewThumbnail } from "../creation/content";
import { locateWorkbenchObject, WorkbenchStoreContext, type WorkbenchStore } from "../workbench/context";
import type { IslandView } from "@asterism-app/runtime/shared/workbench";
import type { ViewRegistry } from "../../modules/registry";
import { pluginPreferences } from "../creation/preferences";

function resourceContent({ sessionId, id }: ResourceRef) {
  return contentReader(() => ({ sessionId, objectId: id }));
}

function locationSource(resource: ResourceRef, file: { ref: FileRef } | { content: ContentRef }) {
  return "content" in file ? { content: resourceContent(resource), ref: file.content } : { file: file.ref };
}

/** Host spec for a plugin island; restore tags it as rebuildable from that view. */
function pluginIslandSpec(pluginId: string, spec: RendererIslandSpec, restore?: IslandView): IslandSpec {
  return { key: `plugin-island:${pluginId}:${spec.key}`, label: spec.label, description: spec.description, icon: spec.icon,
    width: spec.size === "content" ? { min: 560, grow: 2 } : panelIslandWidth, origin: spec.origin, restore,
    render: navigation => <PluginIslandContent pluginId={pluginId} spec={spec} navigation={navigation} /> };
}

/** restore tags the first island opened through this adapter: a resource opener shows its location there. */
function pluginIsland(island: IslandApi, pluginId: string, { restore, owned, ownerObjectId }: {
  restore?: IslandView; owned?: Set<string>; ownerObjectId?: string;
}): RendererIsland {
  const prefix = `plugin-island:${pluginId}:`;
  let tag = restore;
  return {
    has: key => island.has(prefix + key),
    bindKey: key => island.key?.startsWith(prefix) ? island.bindKey(prefix + key) : false,
    open: async (spec, options) => {
      const next = pluginIslandSpec(pluginId, spec, tag); tag = undefined;
      if (ownerObjectId !== undefined) next.ownerObjectId = ownerObjectId;
      const opened = await island.open(next, options);
      if (opened?.opened) owned?.add(opened.id);
      return opened !== null;
    },
    close: options => island.close(options),
    closeOwned: options => island.closeOwned(options),
    guard: guard => island.guard(guard),
    onCancel: action => island.onCancel(action),
  };
}

function subscribeWorkbenchResource(
  workbenches: WorkbenchStore | null | undefined,
  target: { sessionId: string; id: string },
  listener: () => void,
): () => void {
  if (!workbenches) return () => {};
  const snapshotOf = () => {
    const view = workbenches.get();
    if (view?.session.id !== target.sessionId) return null;
    const cursor = view.controller.getSnapshot().data?.cursor ?? null;
    const object = view.session.objects.find(item => item.id === target.id && !item.retiring) ?? null;
    return { cursor, object };
  };
  let prev = snapshotOf();
  let controller = workbenches.get()?.controller ?? null;
  let unsubscribeController = () => {};
  const notify = () => {
    const next = snapshotOf();
    if (!next) {
      prev = null;
      return;
    }
    if (!prev || prev.cursor !== next.cursor || prev.object !== next.object) {
      prev = next;
      listener();
    }
  };
  const syncController = () => {
    const nextController = workbenches.get()?.controller ?? null;
    if (nextController === controller) return;
    unsubscribeController();
    controller = nextController;
    unsubscribeController = controller ? controller.subscribe(notify) : () => {};
  };
  if (controller) unsubscribeController = controller.subscribe(notify);
  const unsubscribeWorkbench = workbenches.subscribe(() => {
    syncController();
    notify();
  });
  return () => {
    unsubscribeWorkbench();
    unsubscribeController();
  };
}

async function invokeWorkbenchAction<I, O extends Json>(
  workbenches: WorkbenchStore | null | undefined,
  target: { sessionId: string; id: string },
  contract: ActionContract<I, O>,
  input: NoInfer<I> & Json,
  options?: RendererInputOptions,
): Promise<RendererReceipt> {
  const workbench = workbenches?.get();
  if (workbench?.session.id !== target.sessionId) {
    return {
      ok: false,
      error: { code: "unavailable", message: "The session is no longer open." },
    };
  }
  return contentCommand(
    options?.content,
    { kind: "resource", sessionId: target.sessionId, objectId: target.id, resourceKind: contract.resource.kind, contractId: contract.id },
    contentScopeId => workbench.controller.execute({
      type: "resource.command",
      sessionId: target.sessionId,
      objectId: target.id,
      command: resourceCall(contract, input),
      contentScopeId,
    }),
  );
}

/**
 * Rebuild a restored resource island: run the resource's opener against a capturing island and take the island it opens.
 * Null when the resource is absent, cannot open locations, or opens nothing.
 */
export async function resolveResourceIsland(registry: ViewRegistry, calls: RendererCalls,
  object: { id: string; kind: string } | undefined, sessionId: string, view: Extract<IslandView, { kind: "resource" }>,
  workbenches?: WorkbenchStore | null): Promise<IslandSpec | null> {
  const descriptor = object && registry.resource(object.kind);
  if (!object || !descriptor?.open) return null;
  const pluginId = pluginOf(object.kind)!;
  let captured: IslandSpec | null = null;
  const capture: RendererIsland = {
    has: () => false, bindKey: () => false,
    open: async spec => { captured ??= pluginIslandSpec(pluginId, spec, view); return true; },
    close: async () => false, closeOwned: async () => true, guard: () => () => {}, onCancel: () => () => {},
  };
  const resource = { sessionId, id: object.id, kind: object.kind };
  try {
    await descriptor.open(view.location, {
      resource,
      calls,
      content: resourceContent(resource), island: capture,
      invoke: (contract, input, openOptions) => invokeWorkbenchAction(workbenches, resource, contract, input, openOptions),
      openChannel: contract => channels.open(contract, resource),
      locate: async () => false,
      subscribe: listener => subscribeWorkbenchResource(workbenches, { sessionId, id: object.id }, listener),
    });
  } catch (error) {
    console.error("Restored resource island could not be opened.", error);
    return null;
  }
  return captured;
}

/** Plugin UI errors affect only their own region; the host retains management access. */
export class SettingsBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error("Plugin view failed.", error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Communication initiated within the region is cancelled on unmount; independent backend business services remain owned by the plugin lifecycle. */
export function PluginCallScope({ children }: { children: ReactNode }) {
  const parent = useRendererCalls();
  const parentEntries = useRendererEntries();
  const pending = useRef(new Set<AbortController>());
  const calls = useMemo<RendererCalls>(() => ({ input: contract => parent.input(contract), invoke: (contract, input, options) => {
    const controller = new AbortController();
    const active = pending.current;
    active.add(controller);
    return parent.invoke(contract, input, { ...options, content: options.content,
      signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
    }).finally(() => active.delete(controller));
  } }), [parent]);
  const entries = useMemo<RendererEntries>(() => ({ input: contract => parentEntries.input(contract), invoke: (contract, input, options) => {
    const controller = new AbortController();
    const active = pending.current;
    active.add(controller);
    return parentEntries.invoke(contract, input, { ...options,
      signal: options?.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
    }).finally(() => active.delete(controller));
  } }), [parentEntries]);
  useEffect(() => {
    const active = pending.current;
    return () => { for (const controller of active) controller.abort(); active.clear(); };
  }, []);
  return <RendererCallsProvider value={calls}><RendererEntriesProvider value={entries}>{children}</RendererEntriesProvider></RendererCallsProvider>;
}

type ResourceRead = { ok: true; resource: RendererResourceIdentity | null } | Extract<RendererReceipt, { ok: false }>;

/** Identity follows the saved path even during sleep. Retiring objects are no longer on that path. */
export async function readResource(target: { sessionId: string; id: string }): Promise<ResourceRead> {
  const result = await runtime.session.execute({ type: "resources.read", sessionId: target.sessionId });
  if (!result.ok) return result.error.code === "not_found" ? { ok: true, resource: null } : { ok: false, error: result.error };
  if (result.reply.kind !== "resources") throw new Error("Resource navigation requires saved resource identities.");
  const object = result.reply.objects.find(object => object.id === target.id);
  return { ok: true, resource: object ? { ref: { sessionId: target.sessionId, id: object.id, kind: object.kind }, title: object.title } : null };
}

/**
 * Adapt the containing host island into a plugin island: identities are isolated by plugin, and the host standardizes width and shell.
 * Islands opened here belong to the containing island. page closes only the islands newly opened by this region when it unmounts, skipping guards because its content is invalid.
 */
export function PluginIslandProvider({ pluginId, page = false, ownerObjectId, children }: {
  pluginId: string; page?: boolean; ownerObjectId?: string; children: ReactNode;
}) {
  const island = useIsland();
  const registry = useModuleViews();
  const application = useRendererApplication();
  const calls = useRendererCalls();
  const i18n = useI18n();
  const workbenches = useContext(WorkbenchStoreContext);
  const opened = useRef(new Set<string>());
  const owned = page ? opened.current : undefined;
  const adapter = useMemo(() => pluginIsland(island, pluginId, { owned, ownerObjectId }), [island, pluginId, owned, ownerObjectId]);
  const navigation: RendererResourceNavigation = useMemo<RendererResourceNavigation>(() => {
    const locateResource = async (target: { sessionId: string; id: string }, options?: { focus?: boolean; expand?: boolean }): Promise<boolean> => {
      try {
        const read = await readResource(target);
        if (!read.ok) { operationSucceeded(read); return false; }
        if (!read.resource) { toast.error(i18n.text(objectsMessages.resourceMissing)); return false; }
        // The current workbench at handling time; a workbench showing another session cannot frame this card.
        const workbench = workbenches?.get();
        if (workbench?.session.id !== target.sessionId) { toast.error(i18n.text(objectsMessages.resourceLocateUnavailable)); return false; }
        await locateWorkbenchObject(workbench, target.id, options);
        return true;
      } catch (error) {
        console.error("Resource could not be located.", error);
        toast.error(i18n.text(failureDisplay(error, objectsMessages.resourceOpenFailed)));
        return false;
      }
    };
    return {
    async resolve(target) {
      const read = await readResource(target);
      if (!read.ok) throw Object.assign(new Error(read.error.message), read.error);
      return read.resource;
    },
    async thumbnail(target, location, signal) {
      const resolved = await navigation.resolve(target);
      if (!resolved) return null;
      signal.throwIfAborted();
      const resource = resolved.ref;
      const files = await registry.resource(resource.kind).locationFiles?.(location, { resource, calls, signal });
      return files?.file ? previewThumbnail(locationSource(resource, files.file), signal) : null;
    },
    async actions(target, location, options) {
      const read = await readResource(target);
      if (!read.ok) throw Object.assign(new Error(read.error.message), read.error);
      if (!read.resource) return [];
      const { ref: resource } = read.resource;
      const descriptor = registry.resource(resource.kind);
      const actions = [...(descriptor.actions?.(location, { resource, calls, application }) ?? [])];
      if (descriptor.locationFiles) {
        const { file, hostPath } = await descriptor.locationFiles(location, { resource, calls });
        if (file) actions.push({ id: "save-file", label: commonMessages.saveFileAs, icon: <FileDown />,
          run: async () => (await application.files.deliver(file.filename, locationSource(resource, file))) !== "cancelled" });
        if (hostPath && !hostPath.directory && application.capabilities?.openLocalFile !== false)
          actions.push({ id: "open-system", label: commonMessages.openWithSystem, icon: <ExternalLink />, run: () => application.openLocalFile(hostPath.path) });
        if (hostPath && application.capabilities?.showLocalFile !== false)
          actions.push({ id: "show-in-folder", label: commonMessages.showInFileManager, icon: <FolderOpen />, run: () => application.showLocalFile(hostPath.path, hostPath.directory) });
      }
      if (location === "" && options?.fragment !== undefined && descriptor.open) {
        actions.unshift(
          { id: "open", label: commonMessages.openInApp, icon: <AppWindow />,
            run: activation => navigation.open(target, location, { ...options, ...activation }) },
          { id: "locate", label: objectsMessages.locateResource, icon: <LocateFixed />, run: () => navigation.locate(target) },
        );
      } else if (location === "") actions.unshift({ id: "open", label: objectsMessages.locateResource, icon: <LocateFixed />, run: () => navigation.locate(target) });
      else if (descriptor.open) actions.unshift({ id: "open", label: commonMessages.openInApp, icon: <AppWindow />,
        run: activation => navigation.open(target, location, { ...options, ...activation }) });
      return actions.map(action => ({ ...action, async run(options) {
        try { return await action.run(options); }
        catch (error) {
          console.error("Resource location action failed.", error);
          toast.error(i18n.text(failureDisplay(error, commonMessages.locationActionFailed)));
          return false;
        }
      } }));
    },
    async open(target, location, options): Promise<boolean> {
      if (location === "" && options?.fragment === undefined) return locateResource(target, { focus: options?.focus });
      try {
        const read = await readResource(target);
        if (!read.ok) { operationSucceeded(read); return false; }
        if (!read.resource) { toast.error(i18n.text(objectsMessages.resourceMissing)); return false; }
        const { ref: resource } = read.resource;
        const descriptor = registry.resource(resource.kind);
        if (!descriptor.open) {
          if (location === "") return locateResource(target, { focus: options?.focus });
          toast.error(i18n.text(objectsMessages.resourceOpenUnsupported));
          return false;
        }
        const opened = await descriptor.open(location, { ...options, resource, calls, content: resourceContent(resource),
          invoke: (contract, input, openOptions) => invokeWorkbenchAction(workbenches, resource, contract, input, openOptions),
          openChannel: contract => channels.open(contract, resource),
          locate: locateOptions => locateResource(target, { focus: locateOptions?.focus ?? options?.focus, expand: true }),
          subscribe: listener => subscribeWorkbenchResource(workbenches, target, listener),
          island: pluginIsland(island, pluginOf(resource.kind)!, { restore: { kind: "resource", resourceId: resource.id, location }, owned }) });
        if (!opened) {
          if (location === "") return locateResource(target, { focus: options?.focus });
          toast.error(i18n.text(objectsMessages.resourceOpenFailed));
        }
        return opened;
      } catch (error) {
        console.error("Resource location could not be opened.", error);
        toast.error(i18n.text(failureDisplay(error, objectsMessages.resourceOpenFailed)));
        return false;
      }
    },
    locate(target) { return locateResource(target); },
    };
  }, [island, registry, calls, application, i18n, owned, workbenches]);
  useEffect(() => {
    if (!owned) return;
    // Home and the workbench share a host island and overlap during page transitions.
    // A departing region must not close islands restored by the incoming page.
    return () => {
      for (const target of owned) void island.closeOwned({ force: true, target });
      owned.clear();
    };
  }, [owned, island]);
  return <RendererIslandProvider value={adapter}>
    <RendererResourceNavigationProvider value={navigation}>
      <RendererIslandPanelProvider value={IslandPanel}>{children}</RendererIslandPanelProvider>
    </RendererResourceNavigationProvider>
  </RendererIslandProvider>;
}

/** Call the plugin's render during rendering so its errors reach the boundary. */
function Render({ render }: { render: () => ReactNode }) { return render(); }

/**
 * One composition for every mounted plugin region (Home entry, main view, settings page, island).
 * The boundary encloses the call scope, so a failed region also cancels the calls it started.
 */
export function PluginRegion({ pluginId, page = false, fallback, children }: { pluginId: string; page?: boolean; fallback: ReactNode; children: ReactNode }) {
  return <SettingsBoundary fallback={fallback}>
    <RendererPreferencesProvider value={pluginPreferences(pluginId)}>
      <PluginCallScope><PluginIslandProvider pluginId={pluginId} page={page}>{children}</PluginIslandProvider></PluginCallScope>
    </RendererPreferencesProvider>
  </SettingsBoundary>;
}

/** Plugin island content renders within the host Weave, outside the page that opened it, so it forms its own region. */
function PluginIslandContent({ pluginId, spec, navigation }: {
  pluginId: string; spec: RendererIslandSpec; navigation?: RendererIslandNavigation;
}) {
  const i18n = useI18n();
  return <PluginRegion pluginId={pluginId} fallback={<IslandPanel title={i18n.text(spec.label)}>
    <Alert variant="destructive"><AlertDescription>{i18n.text(messages.pageFailed)}</AlertDescription></Alert>
  </IslandPanel>}><Render render={() => spec.render(navigation)} /></PluginRegion>;
}
