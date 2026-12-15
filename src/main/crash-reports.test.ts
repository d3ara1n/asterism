import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ErrorEvent, init as initSentry } from "@sentry/electron/main";
import type { IpcMainInvokeEvent } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applicationStorage } from "@asterism-app/runtime/shared/application.ts";
import { crashReportsGetChannel, crashReportsSetChannel, type CrashReportsState } from "@asterism-app/runtime/shared/crash-reports.ts";
import { CrashReports, defaultsToBasicCrashReports } from "./crash-reports.ts";

const { app, handle, init, captureEvent, send } = vi.hoisted(() => ({
  app: { isPackaged: true, getPath: vi.fn(), getVersion: () => "0.1.0", setPath: vi.fn(), on: vi.fn() },
  handle: vi.fn(),
  init: vi.fn<typeof initSentry>(),
  captureEvent: vi.fn(),
  send: vi.fn(async (_envelope: unknown) => ({})),
}));
vi.mock("electron", () => {
  const ipcMain = { handle, on: vi.fn() };
  return { app, ipcMain, default: { app, ipcMain } };
});
vi.mock("@sentry/electron/main", () => ({
  init, captureEvent, IPCMode: { Classic: "classic" },
  makeElectronTransport: () => ({ send }),
}));

let directory: string;
beforeEach(() => {
  vi.clearAllMocks();
  directory = mkdtempSync(join(process.cwd(), ".crash-reports-test-"));
  app.getPath.mockReturnValue(directory);
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const trustedFrame = {} as IpcMainInvokeEvent;
function serve(reports: CrashReports) {
  reports.serve(event => event === trustedFrame);
  const handler = (channel: string) => handle.mock.calls.findLast(([name]) => name === channel)![1] as
    (event: IpcMainInvokeEvent, change?: unknown) => CrashReportsState;
  return {
    get: () => handler(crashReportsGetChannel)(trustedFrame),
    set: (setting: "enabled" | "minidumps", enabled: boolean) => handler(crashReportsSetChannel)(trustedFrame, { setting, enabled }),
  };
}

const nativeEvent: ErrorEvent = { type: undefined, platform: "native", tags: { "exit.reason": "oom" } };
const minidump = { filename: "crash.dmp", data: new Uint8Array([1]), attachmentType: "event.minidump" as const };
function currentSdk() {
  const options = init.mock.lastCall![0];
  const filter = options.beforeSend!;
  const transport = options.transport!({ url: "https://example.invalid", recordDroppedEvent: () => {} });
  return {
    collectsMinidumps() {
      const minidumpIntegration = { name: "SentryMinidump" };
      return typeof options.integrations === "function" && options.integrations([minidumpIntegration]).includes(minidumpIntegration);
    },
    attachments() {
      const hint = { attachments: [minidump, { filename: "log.txt", data: "workspace content" }] };
      filter(nativeEvent, hint);
      return hint.attachments;
    },
    send: (withDump: boolean) => transport.send([{ event_id: "test", sent_at: "2026-01-01T00:00:00Z" }, withDump ? [
      [{ type: "event" }, nativeEvent],
      [{ type: "attachment", attachment_type: "event.minidump", filename: minidump.filename, length: 1 }, minidump.data],
    ] : [[{ type: "event" }, nativeEvent]]]),
  };
}

describe("crash reporting preferences", () => {
  it("defaults on only for a fresh packaged installation", () => {
    expect(defaultsToBasicCrashReports()).toBe(true);
    app.isPackaged = false;
    try { expect(defaultsToBasicCrashReports()).toBe(false); }
    finally { app.isPackaged = true; }
    writeFileSync(join(directory, applicationStorage.configurationFile), "{}");
    expect(defaultsToBasicCrashReports()).toBe(false);
  });

  it("preserves the old basic setting without carrying over permission to send dumps", async () => {
    const path = join(directory, `${applicationStorage.crashReportsStore}.json`);
    writeFileSync(path, JSON.stringify({ version: 1, enabled: false }));
    new CrashReports().start();
    expect(init).not.toHaveBeenCalled();

    writeFileSync(path, JSON.stringify({ version: 1, enabled: true }));
    const reports = new CrashReports();
    reports.start();
    expect(serve(reports).get()).toMatchObject({ enabled: true, minidumps: false });
    expect(app.setPath).not.toHaveBeenCalled();
    const sdk = currentSdk();
    expect(sdk.collectsMinidumps()).toBe(false);
    expect(sdk.attachments()).toEqual([]);
    await sdk.send(true);
    expect(send).not.toHaveBeenCalled();

    // OOMs remain reportable when Crashpad is off, without forwarding process details.
    const onGone = app.on.mock.calls.find(([event]) => event === "render-process-gone")![1];
    onGone({}, {}, { reason: "clean-exit" });
    onGone({}, {}, { reason: "oom", exitCode: 123 });
    expect(captureEvent.mock.calls).toEqual([[{ ...nativeEvent, level: "fatal", tags: { "event.process": "renderer", "exit.reason": "oom" } }]]);
    await sdk.send(false);
    expect(send).toHaveBeenCalledOnce();
  });

  it("waits for restart before allowing dumps, and stops both uploads when the master switch is disabled", async () => {
    const initial = new CrashReports();
    initial.start(true);
    const first = serve(initial);
    expect(first.set("minidumps", true).minidumpsRestartRequired).toBe(true);
    await currentSdk().send(true);
    expect(send).not.toHaveBeenCalled();

    handle.mockClear();
    const restarted = new CrashReports();
    restarted.start();
    const prefs = serve(restarted);
    const approvedDirectory = app.setPath.mock.lastCall![1];
    const sdk = currentSdk();
    expect(sdk.collectsMinidumps()).toBe(true);
    expect(sdk.attachments()).toEqual([minidump]);
    await sdk.send(true);
    expect(send).toHaveBeenCalledOnce();

    expect(prefs.set("minidumps", false)).toMatchObject({ enabled: true, minidumps: false, minidumpsRestartRequired: true });
    await sdk.send(true);
    expect(send).toHaveBeenCalledOnce();
    await sdk.send(false);
    expect(send).toHaveBeenCalledTimes(2);

    prefs.set("minidumps", true);
    expect(prefs.set("enabled", false)).toMatchObject({ enabled: false, minidumps: false });
    await sdk.send(false);
    expect(send).toHaveBeenCalledTimes(2);

    prefs.set("enabled", true);
    prefs.set("minidumps", true);
    new CrashReports().start();
    expect(app.setPath.mock.lastCall![1]).not.toBe(approvedDirectory);
  });
});
