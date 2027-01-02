import { z } from "zod";
import { ResourceNoticeRaised, ResourcePresenceChanged, SystemResumed } from "@asterism-app/sdk/contracts";
import { bootRuntime, type BootedRuntime } from "@asterism-app/runtime/boot";
import { startLocalIpcServer, type LocalIpcServer } from "@asterism-app/runtime/ipc/server.ts";
import { dispatch } from "@asterism-app/runtime/runtime/dispatch.ts";
import { DatabaseVersionError } from "@asterism-app/runtime/runtime/storage.ts";
import { RendererConnection } from "@asterism-app/runtime/runtime/connection.ts";
import { ProxyClient } from "@asterism-app/runtime/runtime/proxy-client.ts";
import { WebSurfaceClient } from "@asterism-app/runtime/runtime/web-surfaces-client.ts";
import { createNetworkDispatcher } from "@asterism-app/runtime/runtime/network.ts";
import { systemResumeMessage } from "@asterism-app/runtime/shared/contracts.ts";
import type { RuntimeNotice } from "@asterism-app/runtime/shared/notifications.ts";
import type { RendererFrame, RuntimeFrame } from "@asterism-app/runtime/shared/connection.ts";
import { pluginStorageFailureSchema } from "@asterism-app/runtime/shared/recovery.ts";
import { utilityCrashReports } from "./crash-reports.ts";
import type { MediaOpen } from "../shared/media-port.ts";
import { serveDownload, serveMedia } from "./media-port.ts";
import { createRasterRenderer } from "./raster-process.ts";

const reportCrash = utilityCrashReports("runtime");

// Task processes accept application data roots only from the main process, never renderer file paths.
const port = process.parentPort;
if (!port) throw new Error("The task runtime must be started as an Electron utility process.");

let booted: BootedRuntime | undefined;
let ipcServer: LocalIpcServer | undefined;
const proxy = new ProxyClient(message => port.postMessage(message));
const webSurfaces = new WebSurfaceClient(message => port.postMessage(message));
port.on("message", ({ data }) => {
  if (webSurfaces.receive(data)) return;
  proxy.receive(data);
});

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
  const raster = createRasterRenderer(process.argv[5]!);

  booted = await bootRuntime(
    {
      dataDir: root,
      prepared: { pluginBuild, storageFailures },
      acquireLock: false,
    },
    {
      createNetwork: () => createNetworkDispatcher(url => proxy.resolve(url)),
      webSurfaces,
      interaction: "workspace",
      renderer: true,
      onPluginProgress: detail => port.postMessage({ kind: "startup", stage: "plugins", detail }),
      onConfigurationChanged: () => broadcast({ kind: "configuration.changed" }),
      onSessionChanged: event => {
        RendererConnection.broadcastSession(connections.values(), event);
        if (event.kind === "session.lifecycle" && booted?.service.sessions.tree.lifecycle(event.sessionId) === null)
          port.postMessage({ kind: "resource.disappeared", sessionId: event.sessionId, ids: null });
      },
      onPluginConfigurationChanged: id => broadcast({ kind: "plugin-configuration.changed", id }),
      onTelemetryChanged: () => broadcast({ kind: "telemetry.changed" }),
    },
  );
  console.info(`Plugin package preparation completed in ${Math.round(performance.now() - started)} ms.`);
  port.postMessage({ kind: "startup", stage: "workspace" });

  const { service, catalogs } = booted;
  try {
    ipcServer = await startLocalIpcServer(root, service);
  } catch (error) {
    console.error("Local IPC attach endpoint could not be started; desktop will continue without CLI attachment.", error);
  }

  const presenceQueue = service.sessions.events.listen(ResourcePresenceChanged, {}, ({ event }) => {
    const { sessionId, disappeared } = ResourcePresenceChanged.schema.parse(event.data);
    // Sleep releases live instances without removing their resources from the saved workbench.
    if (!disappeared.length || service.sessions.tree.lifecycle(sessionId) !== "active") return;
    const present = new Set(service.sessions.tree.workbench(sessionId).objects.map(object => object.id));
    const ids = disappeared.filter(id => !present.has(id));
    if (ids.length) port.postMessage({ kind: "resource.disappeared", sessionId, ids });
  });
  const noticeQueue = service.sessions.events.listen(ResourceNoticeRaised, {}, ({ event }) => {
    const resource = event.source?.resource;
    if (!resource) return;
    const data = ResourceNoticeRaised.schema.safeParse(event.data);
    if (!data.success) return;
    let sessionTitle = "";
    try { sessionTitle = service.sessions.tree.title(resource.sessionId); } catch { /* Session may have been archived or removed. */ }
    const message: RuntimeNotice = {
      kind: "notice",
      sessionId: resource.sessionId,
      sessionTitle,
      resourceId: resource.id,
      resourceKind: resource.kind,
      title: data.data.title,
      noticeKind: data.data.kind,
    };
    port.postMessage(message);
  });

  const disconnect = (id: string) => { const connection = connections.get(id); connections.delete(id); connection?.close(); };
  port.on("message", ({ data, ports }) => {
    if (data?.kind === "shutdown") {
      noticeQueue.end({ reason: "closed" });
      presenceQueue.end({ reason: "closed" });
      for (const id of [...connections.keys()]) disconnect(id);
      void (async () => {
        let exitCode = 0;
        if (ipcServer) {
          try { await ipcServer.close(); }
          catch (error) { console.error("Local IPC cleanup failed.", error); }
        }
        try { await booted?.close(); }
        catch (error) { console.error("Task runtime cleanup failed.", error); exitCode = 1; }
        webSurfaces.close();
        proxy.close();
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
      }, () => { if (connections.get(data.id) === connection) connections.delete(data.id); }, data.id, raster);
      // Destroying renderer pages closes their ports and ends connections.
      endpoint.on("close", () => connection.close());
      connections.set(data.id, connection);
      endpoint.start();
      return;
    }
    if (data?.kind === "connection.close" && typeof data.id === "string") { disconnect(data.id); return; }
    if (data?.kind === "media.open" && ports[0]) {
      const request: MediaOpen = data;
      const owner = connections.get(request.connectionId);
      if (request.download) serveDownload(ports[0], owner?.takeDownload(request.id));
      else serveMedia(ports[0], owner?.mediaSource(request.id), request);
      return;
    }
    const response = dispatch(service, data);
    if (response) port.postMessage(response);
  });
  console.info(`Task runtime initialization completed in ${Math.round(performance.now() - started)} ms.`);
  port.postMessage({ kind: "ready", translations: catalogs });
} catch (error) {
  if (ipcServer) await ipcServer.close().catch(() => {});
  if (booted) await booted.close().catch(() => {});
  webSurfaces.close();
  proxy.close();
  console.error("Task runtime initialization failed.", error);
  if (!(error instanceof DatabaseVersionError)) await reportCrash(error);
  port.postMessage(error instanceof DatabaseVersionError
    ? { kind: "fatal", reason: "database_version", message: error.message, directory: error.directory }
    : { kind: "fatal", reason: "unknown", message: "The workspace could not be opened. Check the application logs." });
  process.exitCode = 1;
}
