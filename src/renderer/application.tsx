import { StrictMode, useEffect, type ReactNode } from "react";
import { MarkdownAnimationProvider, useReducedMotion } from "@asterism-app/ui/markdown";
import { useAppearance } from "./features/appearance/state";
import { ApplicationFilesProvider } from "./features/files/ApplicationFilesProvider";
import { rendererFiles } from "./files";
import { RendererEventsProvider, RendererCallsProvider, RendererEntriesProvider, RendererCardHeaderProvider, type HtmlPreviewMount } from "@asterism-app/sdk/renderer";
import { CardHeaderContribution } from "./features/workbench/card-header";
import { EventClient } from "@asterism-app/runtime/shared/event-client";
import { CallClient, EntryClient } from "@asterism-app/runtime/shared/call-client";
import { HostI18nProvider, setLanguageCatalogs } from "./shared/i18n";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { MotionConfig, preloadFeatures } from "motion/react";
import { TooltipProvider } from "@asterism-app/ui/ui/tooltip";
import { CodeViewWorkerProvider } from "@asterism-app/ui/code-view";
import { ModuleViewsProvider } from "./modules/views";
import { HostConfigsProvider } from "./modules/configs";
import { App } from "./app/App";

import type { Root } from "react-dom/client";

import { ApplicationController } from "./app/controller";

import { ViewRegistry } from "./modules/registry";
import { workbenchRecordViews } from "./features/workbench/records";
import { loadPluginRenderers } from "./modules/plugins";
import { pluginPreferences } from "./features/creation/preferences";
import { preparePlugin } from "./app/startup";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import { PluginSettingsProvider, settingsPageKey, type RegisteredSettingsPage, type RegisteredSessionEntry } from "./modules/settings";
import type { RegisteredMainView } from "./features/plugins/PluginMainView";
import { PluginCommandsProvider, type RegisteredCommandGroup } from "./modules/commands";
import { getI18n, useI18n } from "./shared/i18n";
import { toast } from "./shared/toast";
import { startupMessages } from "../shared/error-display";
import { AfterCommit, type StartupSplash } from "./app/startup-splash";

import { runtime, webPreview } from "./runtime";
import { host, hostCapabilities, isDynamicIsland } from "./host";
import { DynamicIslandController } from "./app/dynamic-island";
import { DynamicIsland } from "./features/dynamic-island/DynamicIsland";
import { desktopLiveSurface } from "./live-surface";
import { contentInput, contentScopeId } from "./features/creation/content";

function MarkdownAppearance({ children }: { children: ReactNode }) {
  const { streamingAnimation } = useAppearance();
  const reducedMotion = useReducedMotion();
  return <MarkdownAnimationProvider value={reducedMotion ? "none" : streamingAnimation}>{children}</MarkdownAnimationProvider>;
}

/** Present plugin storage failures after the home page mounts. */
function StartupNotification() {
  const i18n = useI18n();
  useEffect(() => {
    void host.startup.initialized().then(({ failures }) => {
      for (const failure of failures) toast.error(i18n.text({ ...startupMessages.pluginStorageFailed, values: failure }),
        { id: `plugin-storage:${failure.id}`, duration: Infinity, closeButton: true });
    }).catch(error => console.error("Startup notifications could not be read.", error));
  }, [i18n]);
  return null;
}
/**
 * Load the workbench and plugins under the startup splash; the application controller stays subscribed from the initial read onward.
 * The splash hands over once the complete workbench tree has committed.
 */
export async function startApplication(root: Root, splash: StartupSplash, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const events = new EventClient(runtime.events);
  const calls = new CallClient(runtime.calls, {
    input: contract => contentInput({ kind: "call", contractId: contract.id }),
    scope: (input, contract) => contentScopeId(input, { kind: "call", contractId: contract.id }),
  });
  const entries = new EntryClient(runtime.calls, {
    input: contract => contentInput({ kind: "entry", contractId: contract.id }),
    scope: (input, contract) => contentScopeId(input, { kind: "entry", contractId: contract.id }),
  });
  const controller = new ApplicationController({ execute: runtime.execute, session: runtime.session, onStatus: host.onStatus,
    dynamicIsland: host.dynamicIsland }, events, calls);
  const stopEventStatus = host.onStatus(status => { if (status !== "ready") { events.disconnect(); calls.disconnect(); entries.disconnect(); } });
  signal.addEventListener("abort", () => { events.close(); calls.close(); entries.close(); stopEventStatus(); }, { once: true });
  const stopController = controller.connect({ read: false });
  signal.addEventListener("abort", stopController, { once: true });
  // Plugin views load only at startup; built-in views are merged afterward, and duplicate contracts cause the plugin's views to be ignored.
  await controller.refresh();
  signal.throwIfAborted();
  const initial = controller.getSnapshot();
  if (!initial.snapshot || initial.error) throw new Error(initial.error ? getI18n().text(initial.error) : "The workspace could not be read.");
  setLanguageCatalogs(initial.snapshot.catalogs ?? []);
  splash.stage(startupMessages.plugins);
  const names = new Map(initial.snapshot.rendererPlugins.map(p => [p.id, pluginName(p)] as const));
  const plugins = initial.snapshot.rendererPlugins;
  const accepted = [workbenchRecordViews];
  const pages = new Map<string, RegisteredSettingsPage>();
  const sessionEntries: RegisteredSessionEntry[] = [];
  const mainViews: RegisteredMainView[] = [];
  const commandGroups: RegisteredCommandGroup[] = [];
  const cleanup: (() => Promise<void>)[] = [];
  signal.addEventListener("abort", () => { void (async () => {
    for (const close of cleanup.reverse()) {
      try { await close(); } catch (error) { console.error("Renderer plugin cleanup failed.", error); }
    }
  })(); }, { once: true });
  const [rendererPlugins] = await Promise.all([
    loadPluginRenderers(plugins, { signal, importMap: initial.snapshot.rendererImportMap,
      progress: id => splash.stage(startupMessages.plugins, id), async accept(plugin, id) {
        new ViewRegistry([...accepted, ...plugin.modules ?? []]);
        // Workbench services (for example terminal image responders) must not start a second time.
        const surface = isDynamicIsland ? {
          modules: plugin.modules?.map(module => ({ ...module, prepare: module.prepareIsland })),
        } : plugin;
        const prepared = await preparePlugin(surface, events, signal, undefined, close => cleanup.push(close), calls, entries);
        accepted.push(...plugin.modules ?? []);
        const name = names.get(id) ?? id;
        for (const page of plugin.settings ?? []) pages.set(settingsPageKey(id, page.id), { ...page, pluginId: id, pluginName: name });
        for (const entry of plugin.entries ?? []) sessionEntries.push({ ...entry, id: entry.contract.id, title: entry.contract.title, pluginId: id, pluginName: name });
        for (const view of plugin.mainViews ?? []) mainViews.push({ ...view, pluginId: id, key: `plugin-main-view:${JSON.stringify([id, view.id])}` });
        for (const group of plugin.commands ?? []) commandGroups.push({ ...group, pluginId: id, pluginName: name });
        return prepared.diagnostics;
      } }),
    preloadFeatures(),
  ]);
  const moduleViews = new ViewRegistry(accepted);
  const bridge = hostCapabilities.htmlPreview && host.htmlPreview;
  const htmlPreview = bridge ? {
    sandboxUrl: bridge.sandboxUrl,
    mountDirectory(root: string, entry: string, signal?: AbortSignal): Promise<HtmlPreviewMount> {
      return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const opening = bridge.mountDirectory(root, entry);
        let closing: Promise<void> | undefined;
        const dispose = () => {
          signal?.removeEventListener("abort", cancel);
          // IPC cannot cancel an opening. Release its token even if it arrives after cancellation.
          return closing ??= opening.then(({ token }) => bridge.unmountDirectory(token), () => {}).catch(error => {
            console.error("Closing HTML preview failed.", error);
          });
        };
        const cancel = () => {
          void dispose();
          reject(signal?.reason);
        };
        signal?.addEventListener("abort", cancel, { once: true });
        void opening.then(({ url }) => resolve({ url, dispose }), error => {
          signal?.removeEventListener("abort", cancel);
          reject(error);
        });
      });
    },
  } : undefined;
  const applicationServices = {
    platform: host.platform,
    capabilities: {
      pickDirectory: true,
      pathForFile: hostCapabilities.pathForFile,
      openLocalFile: hostCapabilities.openLocalFile,
      showLocalFile: hostCapabilities.showLocalFile,
      liveSurface: hostCapabilities.liveSurface,
      htmlPreview: hostCapabilities.htmlPreview,
      oauth: hostCapabilities.oauth,
      dynamicIsland: !!host.dynamicIsland,
    },
    liveSurface: hostCapabilities.liveSurface ? desktopLiveSurface : undefined,
    htmlPreview,
    directoryPreview: htmlPreview ?? webPreview,
    preferences: pluginPreferences,
    files: rendererFiles,
    pathForFile(file: File) {
      try { return host.pathForFile(file) || null; }
      catch { return null; }
    },
    async openLocalFile(path: string) {
      const error = await host.openLocalFile(path);
      if (error) throw new Error(error);
    },
    async showLocalFile(path: string, directory: boolean) {
      const error = await host.showLocalFile(path, directory);
      if (error) throw new Error(error);
    },
  };
  signal.throwIfAborted();
  root.render(
    <StrictMode>
      <HostI18nProvider>
        <ErrorBoundary>
          <MotionConfig reducedMotion="user">
            <TooltipProvider>
              <CodeViewWorkerProvider>
              <MarkdownAppearance>
              <RendererCardHeaderProvider value={CardHeaderContribution}>
                <RendererEventsProvider value={events}>
                  <RendererCallsProvider value={calls}>
                    <RendererEntriesProvider value={entries}>
                    <HostConfigsProvider>
                      <ModuleViewsProvider registry={moduleViews}>
                        <ApplicationFilesProvider services={applicationServices}>
                          <PluginSettingsProvider value={{ pages, sessionEntries, renderers: rendererPlugins.outcomes }}>
                            <DynamicIslandController.Provider value={controller}>
                              {isDynamicIsland ? <DynamicIsland controller={controller} /> : <>
                                <PluginCommandsProvider groups={commandGroups}><App controller={controller} mainViews={mainViews} /></PluginCommandsProvider>
                                <StartupNotification />
                              </>}
                            </DynamicIslandController.Provider>
                          </PluginSettingsProvider>
                        </ApplicationFilesProvider>
                      </ModuleViewsProvider>
                    </HostConfigsProvider>
                    </RendererEntriesProvider>
                  </RendererCallsProvider>
                </RendererEventsProvider>
              </RendererCardHeaderProvider>
              </MarkdownAppearance>
              </CodeViewWorkerProvider>
            </TooltipProvider>
          </MotionConfig>
        </ErrorBoundary>
        {/* Outside the boundary so a crash fallback also completes the handoff. */}
        <AfterCommit run={splash.handoff} />
      </HostI18nProvider>
    </StrictMode>,
  );
}
