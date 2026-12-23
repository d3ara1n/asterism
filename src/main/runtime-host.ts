import { MessageChannelMain, utilityProcess, type MessagePortMain, type ProxyConfig, type UtilityProcess, type WebFrameMain } from "electron";
import { applicationBrand } from "@asterism-app/runtime/shared/application.ts";
import { observeProcess } from "./logging.ts";
import { runtimeMessageSchema, systemResumeMessage, type Command, type CommandResult, type RuntimeStatus } from "@asterism-app/runtime/shared/contracts.ts";
import type { TranslationCatalog } from "@asterism-app/runtime/shared/i18n.ts";
import type { ReminderEvent } from "./desktop-reminders.ts";
import { RuntimeRequests } from "./requests.ts";
import { handleProxyRequest } from "./proxy.ts";
import { WebSurfaceHost } from "./web-surfaces.ts";
import type { WebSurfaceRequestMessage } from "@asterism-app/runtime/shared/web-surfaces.ts";
import type { StartupStage } from "@asterism-app/runtime/shared/startup.ts";
import type { PluginStorageFailure } from "@asterism-app/runtime/shared/recovery.ts";
import type { MediaRequest } from "@asterism-app/runtime/shared/media.ts";
import type { MediaOpen } from "../shared/media-port.ts";
import { mediaResponse } from "./media-response.ts";

/**
 * Task process supervision and control: startup, exit reporting, and shutdown stay in the main process.
 * Renderer commands use direct ports. Native media responses stream over independent per-request ports.
 * Requests have no deadline; the task process becomes unavailable only when it exits or fails as a process.
 */
export class RuntimeHost {
  private child: UtilityProcess | null = null;
  private requests: RuntimeRequests | null = null;
  private status: RuntimeStatus = "starting";
  private readonly webSurfaces: WebSurfaceHost | null;
  constructor(private readonly onStatus: (status: RuntimeStatus) => void,
    private readonly onStage: (stage: StartupStage, detail?: string) => void = () => {},
    private readonly onReminder: (event: ReminderEvent) => void = () => {},
    private readonly onTranslations: (catalogs: readonly TranslationCatalog[]) => void = () => {},
    getTargetFrame?: () => WebFrameMain | null,
    getProxyConfig?: () => ProxyConfig | null) {
    this.webSurfaces = getTargetFrame
      ? new WebSurfaceHost({
          getTargetFrame,
          getProxyConfig,
          emitEvent: message => {
            try { this.child?.postMessage(message); } catch { /* Runtime child has exited. */ }
          },
        })
      : null;
  }
  private setStatus(status: RuntimeStatus): void { this.status = status; this.onStatus(status); }
  get ready(): boolean { return this.status === "ready" && this.child !== null; }

  start(entry: string, root: string, storageFailures: readonly PluginStorageFailure[], pluginBuild: string, extraArguments: string[] = []): Promise<void> {
    if (this.status !== "starting") return Promise.reject(new Error("Task runtime startup was cancelled."));
    let child: UtilityProcess;
    try {
      child = utilityProcess.fork(entry, [root, JSON.stringify(storageFailures), pluginBuild, process.execPath, ...extraArguments], {
        serviceName: `${applicationBrand.en} task runtime`, stdio: "pipe",
        execArgv: [],
      });
    } catch (error) {
      this.setStatus("unavailable");
      return Promise.reject(error);
    }
    this.child = child;
    observeProcess(child, "runtime", root);
    const requests = this.requests = new RuntimeRequests(message => child.postMessage(message));
    return new Promise((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimeout(timeout);
        requests.close();
        this.setStatus("unavailable");
        child.kill();
        reject(error);
      };
      // The total deadline covers build, import, and synchronous assembly; progress messages do not extend it.
      const timeout = setTimeout(() => fail(Object.assign(new Error("Task runtime initialization timed out after 60 seconds."), { reason: "timeout" })), 60_000);
      child.on("error", () => {
        console.error("Task runtime encountered a fatal process error.");
        fail(new Error("Task runtime encountered a fatal process error."));
      });
      child.on("message", raw => {
        if (raw?.kind === "proxy.request") {
          void handleProxyRequest(raw).then(response => {
            if (response && this.child === child) {
              try { child.postMessage(response); } catch { /* The child has exited. */ }
            }
          });
          return;
        }
        if (raw?.kind === "web-surface.request" && this.webSurfaces) {
          void this.webSurfaces.handleRequest(raw as WebSurfaceRequestMessage).then(response => {
            if (this.child === child) {
              try { child.postMessage(response); } catch { /* The child has exited. */ }
            }
          });
          return;
        }
        if (raw?.kind === "response") { requests.receive(raw); return; }
        const parsed = runtimeMessageSchema.safeParse(raw);
        if (!parsed.success) return;
        if (parsed.data.kind === "startup") {
          if (this.status === "starting") this.onStage(parsed.data.stage, parsed.data.detail);
        } else if (parsed.data.kind === "ready") {
          clearTimeout(timeout);
          if (this.status !== "starting") return;
          if (parsed.data.translations?.length) this.onTranslations(parsed.data.translations);
          this.setStatus("ready");
          resolve();
        } else if (parsed.data.kind === "notice" || parsed.data.kind === "resource.disappeared") {
          this.onReminder(parsed.data);
        } else if (parsed.data.kind === "fatal") {
          fail(Object.assign(new Error(parsed.data.message), { reason: parsed.data.reason, directory: parsed.data.directory }));
        }
      });
      child.once("exit", code => {
        clearTimeout(timeout);
        this.child = null;
        requests.close();
        void this.webSurfaces?.closeAll();
        if (this.status !== "stopping" || code !== 0) this.setStatus("unavailable");
        reject(new Error("Task runtime exited with code " + code));
      });
    });
  }

  resume(): void {
    if (this.ready) this.child!.postMessage({ kind: systemResumeMessage });
  }

  execute(command: Command): Promise<CommandResult> {
    if (!this.ready || !this.requests) return Promise.resolve({
      ok: false, error: { code: "unavailable", message: `The workspace is unavailable. Restart ${applicationBrand.en} to reopen it.` },
    });
    return this.requests.execute(command);
  }

  /** Hand one end of the renderer's direct connection to the task process; return false if unavailable so the caller closes the other end. */
  connect(id: string, port: MessagePortMain): boolean {
    if (!this.ready) return false;
    try { this.child!.postMessage({ kind: "connection.open", id }, [port]); return true; }
    catch { this.setStatus("unavailable"); return false; }
  }
  disconnect(id: string): void {
    if (!this.ready) return;
    try { this.child!.postMessage({ kind: "connection.close", id }); } catch { /* The child has exited. */ }
  }

  async media(connectionId: string, id: string, request: MediaRequest): Promise<Response> {
    if (!this.ready) return new Response(null, { status: 503 });
    request.signal?.throwIfAborted();
    const { port1, port2 } = new MessageChannelMain();
    const { method, range, signal, download } = request;
    try {
      this.child!.postMessage({ kind: "media.open", connectionId, id, method, range, download } satisfies MediaOpen, [port2]);
    } catch (error) {
      port1.close();
      port2.close();
      throw error;
    }
    return mediaResponse(port1, signal);
  }

  stop(): Promise<void> {
    this.setStatus("stopping");
    this.requests?.close(`${applicationBrand.en} is shutting down.`);
    void this.webSurfaces?.closeAll();
    const child = this.child;
    if (!child) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const exited = (code: number) => {
        if (code === 0) resolve();
        else reject(new Error("Task runtime cleanup failed with exit code " + code));
      };
      child.once("exit", exited);
      try { child.postMessage({ kind: "shutdown" }); }
      catch (error) { child.removeListener("exit", exited); reject(error); }
    });
  }
}
