import { ApplicationService } from "./service.ts";
import { dispatch } from "./dispatch.ts";
import { systemResumeMessage } from "../shared/contracts.ts";
import { ResourceNoticeRaised, SystemResumed, type UiText } from "@asterism-app/sdk/contracts";
import type { TranslationCatalog } from "../shared/i18n.ts";
import type { RuntimeNotice } from "../shared/notifications.ts";
import { importPackages, packageCandidates, runtimeDependencies, rendererImportMap } from "../plugins/packages.ts";
import { readPluginBuild } from "../plugins/artifacts.ts";
import runtimeHostModules from "virtual:asterism/runtime-host-modules";
import { userSkillDirectory } from "../plugins/agent-catalog.ts";
import { DatabaseVersionError } from "./storage.ts";
import { RendererConnection } from "./connection.ts";
import type { RendererFrame, RuntimeFrame } from "../shared/connection.ts";
import { z } from "zod";
import { pluginStorageFailureSchema } from "../shared/recovery.ts";
import { setGlobalDispatcher } from "undici";
import { ProxyClient } from "./proxy-client.ts";
import { createNetworkDispatcher } from "./network.ts";
import { utilityCrashReports } from "./crash-reports.ts";

const reportCrash = utilityCrashReports("runtime");

// Task processes accept application data roots only from the main process, never renderer file paths.
const port = process.parentPort;
if (!port) throw new Error("The task runtime must be started as an Electron utility process.");
let service: ApplicationService;
const proxy = new ProxyClient(message => port.postMessage(message));
const network = createNetworkDispatcher(url => proxy.resolve(url));
setGlobalDispatcher(network.dispatcher);
port.on("message", ({ data }) => proxy.receive(data));
/** Direct renderer connections handed off by the main process; main-process-assigned numbers support explicit disconnection. */
const connections = new Map<string, RendererConnection>();
const broadcast = (frame: RuntimeFrame) => { for (const connection of connections.values()) connection.send(frame); };
try {
  const root = process.argv[2];
  if (!root) throw new Error("Application data directory is required.");
  // Plugins whose storage could not be upgraded during pre-window preparation skip setup for this startup.
  const storageFailures = new Map(z.array(pluginStorageFailureSchema).parse(JSON.parse(process.argv[3] ?? "[]")).map(item => [item.id, item.error]));
  const started = performance.now();
  // Import the build captured during data preparation; list and source changes belong to the next startup.
  port.postMessage({ kind: "startup", stage: "plugins" });
  const pluginBuild = process.argv[4];
  if (!pluginBuild) throw new Error("The task runtime requires a prepared plugin build.");
  const packages = await importPackages(readPluginBuild(pluginBuild), runtimeHostModules, {
    storageFailures, progress: detail => port.postMessage({ kind: "startup", stage: "plugins", detail }),
  });
  console.info(`Plugin package preparation completed in ${Math.round(performance.now() - started)} ms.`);
  for (const item of packages) if (item.diagnostic) console.error(`Plugin package ${item.root} failed during ${item.diagnostic.stage}: ${item.diagnostic.message}`);
  port.postMessage({ kind: "startup", stage: "workspace" });
  const loadedCatalogs = packages.flatMap(item => item.catalogs ?? []);
  service = new ApplicationService(root, { catalogs: loadedCatalogs,
    packages: packageCandidates(packages), rendererImportMap: rendererImportMap(packages), packageEntries: packages.map(item => item.entry),
    skillDirectories: [userSkillDirectory()],
    packageRoots: new Map(packages.flatMap(item => item.manifest ? [[item.manifest.id, item.root] as const] : [])),
    manualSources: packages.flatMap(item => item.status === "ready" && item.manifest
      ? (item.manualSources ?? []).map(source => ({ ...source, pluginId: item.manifest!.id })) : []),
    plugins: packages.flatMap(item => item.definition ? [item.definition] : []),
    pluginDependencies: runtimeDependencies(packages),
    preparedStorage: { failures: storageFailures,
      declarations: new Map(packages.flatMap(item => item.manifest && item.preparedStorage ? [[item.manifest.id, item.preparedStorage] as const] : [])) },
    onConfigurationChanged: () => broadcast({ kind: "configuration.changed" }),
    onSessionChanged: event => broadcast({ kind: "session", event }),
    onPluginConfigurationChanged: id => broadcast({ kind: "plugin-configuration.changed", id }),
    onTelemetryChanged: () => broadcast({ kind: "telemetry.changed" }) });
  const translationsFor = (title: UiText): TranslationCatalog[] => {
    if (typeof title === "string") return [];
    const matched: TranslationCatalog[] = [];
    for (const catalog of loadedCatalogs) {
      if (catalog.owner !== title.owner) continue;
      const text = catalog.messages[title.id];
      if (typeof text === "string") matched.push({ ...catalog, messages: { [title.id]: text } });
    }
    return matched;
  };
  const noticeQueue = service.sessions.events.listen(ResourceNoticeRaised, {}, ({ event }) => {
    const resource = event.source?.resource;
    if (!resource) return;
    const data = ResourceNoticeRaised.schema.safeParse(event.data);
    if (!data.success) return;
    let sessionTitle = "";
    try { sessionTitle = service.sessions.tree.title(resource.sessionId); } catch { /* Session may have been archived or removed. */ }
    const translations = translationsFor(data.data.title);
    const message: RuntimeNotice = {
      kind: "notice",
      sessionId: resource.sessionId,
      sessionTitle,
      resourceId: resource.id,
      resourceKind: resource.kind,
      title: data.data.title,
      noticeKind: data.data.kind,
      ...(translations.length ? { translations } : {}),
    };
    port.postMessage(message);
  });
  const disconnect = (id: string) => { const connection = connections.get(id); connections.delete(id); connection?.close(); };
  port.on("message", ({ data, ports }) => {
    if (data?.kind === "shutdown") {
      noticeQueue.end({ reason: "closed" });
      for (const id of [...connections.keys()]) disconnect(id);
      void (async () => {
        let exitCode = 0;
        try { await service.close(); }
        catch (error) { console.error("Task runtime cleanup failed.", error); exitCode = 1; }
        proxy.close();
        try { await network.close(); }
        catch (error) { console.error("Task runtime network cleanup failed.", error); exitCode = 1; }
        process.exit(exitCode);
      })();
      return;
    }
    if (data?.kind === systemResumeMessage) { service.sessions.events.publish(SystemResumed, null, {}); return; }
    if (data?.kind === "connection.open" && typeof data.id === "string" && ports[0]) {
      disconnect(data.id);
      const endpoint = ports[0];
      const connection = new RendererConnection(service, {
        post: message => endpoint.postMessage(message),
        onMessage: listener => endpoint.on("message", event => listener(event.data as RendererFrame)),
        close: () => endpoint.close(),
      }, () => { if (connections.get(data.id) === connection) connections.delete(data.id); });
      // Destroying renderer pages closes their ports and ends connections.
      endpoint.on("close", () => connection.close());
      connections.set(data.id, connection);
      endpoint.start();
      return;
    }
    if (data?.kind === "connection.close" && typeof data.id === "string") { disconnect(data.id); return; }
    const response = dispatch(service, data);
    if (response) port.postMessage(response);
  });
  console.info(`Task runtime initialization completed in ${Math.round(performance.now() - started)} ms.`);
  port.postMessage({ kind: "ready" });
} catch (error) {
  proxy.close();
  await network.close();
  console.error("Task runtime initialization failed.", error);
  if (!(error instanceof DatabaseVersionError)) await reportCrash(error);
  port.postMessage(error instanceof DatabaseVersionError
    ? { kind: "fatal", reason: "database_version", message: error.message, directory: error.directory }
    : { kind: "fatal", reason: "unknown", message: "The workspace could not be opened. Check the application logs." });
  process.exitCode = 1;
}
