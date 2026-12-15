import { app, ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import Store from "electron-store";
import * as Sentry from "@sentry/electron/main";
import { applicationStorage, preferenceVersion } from "@asterism-app/runtime/shared/application.ts";
import { crashReportsArgument, crashReportsChangeSchema, crashReportsGetChannel, crashReportsSetChannel, type CrashReportsState } from "@asterism-app/runtime/shared/crash-reports.ts";
import { crashReportEvent, reportedExitReasons } from "./crash-report-event.ts";
import { sentryDsn } from "./sentry-project.ts";

const integrations = new Set(["NormalizePaths", "EventFilters", "OnUncaughtException", "OnUnhandledRejection"]);
const consentId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;
type Preferences = { version: number; enabled: boolean; minidumpConsent?: string };

/** Check before startup creates logs or other files in the user data directory. Existing installs without a preference stay off. */
export function defaultsToBasicCrashReports(): boolean {
  return app.isPackaged && readdirSync(app.getPath("userData")).length === 0;
}

export class CrashReports {
  private store: Store<Preferences> | undefined;
  private enabled = false;
  private active = false;
  private minidumpConsent: string | undefined;
  private activeMinidumpConsent: string | undefined;

  /** After setting userData and obtaining the instance lock, but before creating windows or utility processes. */
  start(defaultEnabled = false): void {
    try {
      this.store = new Store({ cwd: app.getPath("userData"), name: applicationStorage.crashReportsStore,
        defaults: { version: preferenceVersion, enabled: defaultEnabled } });
      this.enabled = this.store.get("enabled") === true;
      if (!this.enabled) return;
      const consent = this.store.get("minidumpConsent");
      if (typeof consent === "string" && consentId.test(consent)) {
        this.minidumpConsent = consent;
        // Only read dumps from the current opt-in period, not the legacy store or a period the user ended.
        const path = join(app.getPath("userData"), applicationStorage.crashReportsDumpsDirectory, consent);
        try {
          mkdirSync(path, { recursive: true, mode: 0o700 });
          app.setPath("crashDumps", path);
          this.activeMinidumpConsent = consent;
        } catch (error) { console.error("Native crash dump collection could not be configured.", error); }
      }
      Sentry.init({
        dsn: sentryDsn, ipcMode: Sentry.IPCMode.Classic, environment: app.isPackaged ? "production" : "development",
        release: `asterism@${app.getVersion()}`, sendClientReports: false, maxBreadcrumbs: 0,
        dataCollection: { userInfo: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, cookies: false, stackFrameVariables: false, frameContextLines: 0 },
        integrations: defaults => defaults.filter(({ name }) => integrations.has(name) ||
          name === "SentryMinidump" && this.activeMinidumpConsent !== undefined),
        beforeSend: (event, hint) => {
          if (!this.enabled) return null;
          hint.attachments = event.platform === "native" && this.canSendMinidumps()
            ? hint.attachments?.filter(attachment => attachment.attachmentType === "event.minidump") : [];
          return crashReportEvent(event);
        },
        transport: options => {
          const transport = Sentry.makeElectronTransport(options);
          return {
            send: envelope => {
              if (!this.enabled || !envelope[1].some(([item]) => item.type === "event") ||
                !envelope[1].every(([item]) => item.type === "event" ||
                  this.canSendMinidumps() && item.type === "attachment" && item.attachment_type === "event.minidump")) {
                return Promise.resolve({});
              }
              delete envelope[0].trace;
              return transport.send(envelope);
            },
            flush: timeout => transport.flush(timeout),
          };
        },
      });
      this.active = true;
      app.on("render-process-gone", (_event, _contents, { reason }) => this.captureExit("renderer", reason));
      app.on("child-process-gone", (_event, { type, reason }) => this.captureExit(type.toLowerCase(), reason));
    } catch (error) {
      this.activeMinidumpConsent = undefined;
      console.error("Crash reporting could not be initialized.", error);
    }
  }

  private canSendMinidumps(): boolean {
    return this.enabled && this.activeMinidumpConsent !== undefined && this.minidumpConsent === this.activeMinidumpConsent;
  }

  private captureExit(process: string, reason: string): void {
    // When the minidump integration is active and allowed, let it report native crashes without duplicating them.
    if (this.enabled && !this.canSendMinidumps() && reportedExitReasons.has(reason)) {
      Sentry.captureEvent({ type: undefined, platform: "native", level: "fatal", tags: { "event.process": process, "exit.reason": reason } });
    }
  }

  arguments(): string[] { return this.active ? [crashReportsArgument] : []; }
  capture(error: unknown, stage: "startup" | "preload"): void {
    if (this.active && this.enabled) Sentry.captureException(error, { tags: { stage, "event.process": "browser" } });
  }
  async flush(): Promise<void> { if (this.active && this.enabled) await Sentry.flush(1_500); }

  private state(): CrashReportsState {
    return {
      enabled: this.enabled,
      restartRequired: this.enabled !== this.active,
      minidumps: this.minidumpConsent !== undefined,
      minidumpsRestartRequired: this.minidumpConsent !== this.activeMinidumpConsent,
    };
  }
  serve(trusted: (event: Electron.IpcMainInvokeEvent) => boolean): () => void {
    const authorize = (event: Electron.IpcMainInvokeEvent) => { if (!trusted(event)) throw new Error("Untrusted application frame."); };
    ipcMain.handle(crashReportsGetChannel, event => { authorize(event); return this.state(); });
    ipcMain.handle(crashReportsSetChannel, (event, raw: unknown) => {
      authorize(event);
      const change = crashReportsChangeSchema.parse(raw);
      if (!this.store) throw new Error("Crash reporting preference could not be saved.");
      const enabled = change.setting === "enabled" ? change.enabled : this.enabled;
      let consent = this.minidumpConsent;
      if (!enabled || (change.setting === "minidumps" && !change.enabled)) consent = undefined;
      else if (change.setting === "minidumps") consent ??= randomUUID();
      this.store.store = { version: preferenceVersion, enabled, ...(consent ? { minidumpConsent: consent } : {}) };
      this.enabled = enabled;
      this.minidumpConsent = consent;
      return this.state();
    });
    return () => { ipcMain.removeHandler(crashReportsGetChannel); ipcMain.removeHandler(crashReportsSetChannel); };
  }
}
