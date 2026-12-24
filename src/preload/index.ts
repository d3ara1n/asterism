import { contextBridge, ipcRenderer, sharedTexture, webUtils } from "electron";
import { hookupIpc } from "@sentry/electron/preload-namespaced";
import { languageGetChannel, languageSetChannel, languageChangedChannel, languagePreferenceSchema, languageStateSchema } from "@asterism-app/runtime/shared/language.ts";
import { desktopBridgeKey } from "@asterism-app/runtime/shared/core.ts";
import { desktopWindowChangedChannel, desktopWindowGetChannel, desktopWindowShowChannel, desktopWindowStateSchema, desktopUnsavedChangesChannel, unsavedChangesSchema } from "@asterism-app/runtime/shared/desktop.ts";
import { openLocalFileChannel, showLocalFileChannel, showLocalFileSchema, openLogsChannel, openRecoveryPointsChannel, localFilePathSchema, statusChannel, runtimeStatusSchema, type DesktopBridge } from "@asterism-app/runtime/shared/contracts.ts";
import { htmlPreviewMountChannel, htmlPreviewMountInputSchema, htmlPreviewMountOutputSchema, htmlPreviewSandboxUrl, htmlPreviewUnmountChannel, htmlPreviewUnmountInputSchema } from "@asterism-app/runtime/shared/html-preview.ts";
import { connectionPortMessage, connectionRequestChannel } from "@asterism-app/runtime/shared/connection.ts";
import { dynamicIslandStateSchema, islandChannel, islandResourceSchema } from "@asterism-app/runtime/shared/dynamic-island.ts";
import { liveSurfaceFrameMessage } from "@asterism-app/runtime/shared/live-surface.ts";
import { fileSaveChannel, fileSaveCommandSchema, fileSaveReplySchema } from "@asterism-app/runtime/shared/file-save.ts";
import { appearanceChangedChannel, appearanceGetChannel, appearancePatchSchema, appearanceSetChannel, parseAppearance } from "../shared/theme.ts";
import { preferencesGetChannel, preferencesChangedChannel, preferencesSetChannel, preferenceWriteSchema, uiStateSchemas } from "@asterism-app/runtime/shared/ui-state.ts";
import { startupGetChannel, startupChangedChannel, startupRestartChannel, startupDataDirectoryChannel, startupStateSchema, startupRecoveryChannel, startupRecoveryPointChannel, startupInitializedChannel, startupNotificationsSchema } from "@asterism-app/runtime/shared/startup.ts";
import { recoveryActionSchema } from "@asterism-app/runtime/shared/recovery.ts";
import { rendererFailureChannel } from "@asterism-app/runtime/shared/renderer-failure.ts";
import { updateEditionSchema } from "@asterism-app/runtime/shared/whats-new.ts";
import { updatesEditionChannel, updatesGetChannel, updatesSetChannel, updatesCheckChannel, updatesInstallChannel, updatesChangedChannel, updateStateSchema } from "@asterism-app/runtime/shared/updates.ts";
import { networkGetChannel, networkSetChannel, networkChangedChannel, networkPreferenceSchema, networkStateSchema } from "@asterism-app/runtime/shared/network.ts";
import {
  notificationsChangedChannel, notificationsConsumeOpenSessionChannel, notificationsGetChannel,
  notificationsOpenSessionChannel, notificationsSessionVisibleChannel, notificationsSetChannel,
  notificationPreferenceSchema, notificationStateSchema, visibleSessionSchema,
} from "@asterism-app/runtime/shared/notifications.ts";
import {
  webServerChangedChannel, webServerClearPasswordChannel, webServerDisconnectChannel, webServerGetChannel,
  webServerPreferenceSchema, webServerRevokeAllSessionsChannel, webServerRevokeSessionChannel, webServerSessionIdSchema,
  webServerSetChannel, webServerSetPasswordChannel, webServerSetPasswordInputSchema, webServerStateSchema,
} from "@asterism-app/runtime/shared/web-server.ts";
import { crashReportsArgument, crashReportsGetChannel, crashReportsSetChannel, crashReportsStateSchema } from "@asterism-app/runtime/shared/crash-reports.ts";
import { userFeedbackChannel } from "@asterism-app/runtime/shared/user-feedback.ts";

const crashReportsActive = process.argv.includes(crashReportsArgument);
if (crashReportsActive) hookupIpc();

let connectionRequested = false;
// Hand ports directly to the page without cloning business messages again through contextBridge. The main process accepts trusted main-frame requests only.
ipcRenderer.on(connectionRequestChannel, event => {
  window.postMessage({ type: connectionPortMessage }, "*", event.ports.length ? [event.ports[0]!] : []);
});
// Transfer zero-copy GPU SharedTexture VideoFrames across contextIsolation directly into the main world.
if (sharedTexture && typeof sharedTexture.setSharedTextureReceiver === "function") {
  sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture }, surfaceId, width, height) => {
    try {
      const frame = importedSharedTexture.getVideoFrame();
      window.postMessage({ type: liveSurfaceFrameMessage, surfaceId, width, height, frame }, "*", [frame]);
    } catch {
      /* Ignore frame delivery failures during renderer teardown. */
    } finally {
      try { importedSharedTexture.release(); } catch { /* already released */ }
    }
  });
}
const bridge: DesktopBridge = {
  dynamicIsland: process.platform === "darwin" || process.platform === "win32" ? {
    async get() { return dynamicIslandStateSchema.parse(await ipcRenderer.invoke(islandChannel.read)); },
    onChanged(listener) {
      const receive = (_: Electron.IpcRendererEvent, raw: unknown) => listener(dynamicIslandStateSchema.parse(raw));
      ipcRenderer.on(islandChannel.changed, receive);
      return () => ipcRenderer.removeListener(islandChannel.changed, receive);
    },
    async enable(value) { await ipcRenderer.invoke(islandChannel.enable, value); },
    async pin(pin, pinned) { await ipcRenderer.invoke(islandChannel.pin, pin, pinned); },
    view: resource => ipcRenderer.send(islandChannel.view, resource),
    drag: change => ipcRenderer.send(islandChannel.drag, change),
    onOffset(listener) {
      const receive = (_: Electron.IpcRendererEvent, offset: number) => listener(offset);
      ipcRenderer.on(islandChannel.offset, receive);
      return () => ipcRenderer.removeListener(islandChannel.offset, receive);
    },
    surface: state => ipcRenderer.send(islandChannel.surface, state),
    open: resource => ipcRenderer.send(islandChannel.open, resource),
    async consumeOpen() { return islandResourceSchema.nullable().parse(await ipcRenderer.invoke(islandChannel.consume)); },
    onOpen(listener) {
      const receive = (_: Electron.IpcRendererEvent, raw: unknown) => listener(islandResourceSchema.parse(raw));
      ipcRenderer.on(islandChannel.open, receive);
      return () => ipcRenderer.removeListener(islandChannel.open, receive);
    },
  } : undefined,
  async sendUserFeedback(message, contactEmail) { await ipcRenderer.invoke(userFeedbackChannel, message, contactEmail); },
  crashReports: {
    active: crashReportsActive,
    async get() { return crashReportsStateSchema.parse(await ipcRenderer.invoke(crashReportsGetChannel)); },
    async set(change) { return crashReportsStateSchema.parse(await ipcRenderer.invoke(crashReportsSetChannel, change)); },
  },
  network: {
    async get() { return networkStateSchema.parse(await ipcRenderer.invoke(networkGetChannel)); },
    async set(value) { return networkStateSchema.parse(await ipcRenderer.invoke(networkSetChannel, networkPreferenceSchema.parse(value))); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = networkStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(networkChangedChannel, handler);
      return () => ipcRenderer.removeListener(networkChangedChannel, handler);
    },
  },
  notifications: {
    async get() { return notificationStateSchema.parse(await ipcRenderer.invoke(notificationsGetChannel)); },
    async set(value) { return notificationStateSchema.parse(await ipcRenderer.invoke(notificationsSetChannel, notificationPreferenceSchema.parse(value))); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = notificationStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(notificationsChangedChannel, handler);
      return () => ipcRenderer.removeListener(notificationsChangedChannel, handler);
    },
    async consumeOpenSession() { return visibleSessionSchema.parse(await ipcRenderer.invoke(notificationsConsumeOpenSessionChannel)); },
    onOpenSession(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        if (typeof raw === "string" && raw.length > 0) listener(raw);
      };
      ipcRenderer.on(notificationsOpenSessionChannel, handler);
      return () => ipcRenderer.removeListener(notificationsOpenSessionChannel, handler);
    },
    setVisibleSession: sessionId => ipcRenderer.send(notificationsSessionVisibleChannel, visibleSessionSchema.parse(sessionId)),
  },
  webServer: {
    async get() { return webServerStateSchema.parse(await ipcRenderer.invoke(webServerGetChannel)); },
    async set(value) { return webServerStateSchema.parse(await ipcRenderer.invoke(webServerSetChannel, webServerPreferenceSchema.parse(value))); },
    async disconnectClients() { return webServerStateSchema.parse(await ipcRenderer.invoke(webServerDisconnectChannel)); },
    async setPassword(input) {
      return webServerStateSchema.parse(await ipcRenderer.invoke(webServerSetPasswordChannel, webServerSetPasswordInputSchema.parse(input)));
    },
    async clearPassword() { return webServerStateSchema.parse(await ipcRenderer.invoke(webServerClearPasswordChannel)); },
    async revokeSession(sessionId) {
      return webServerStateSchema.parse(await ipcRenderer.invoke(webServerRevokeSessionChannel, webServerSessionIdSchema.parse(sessionId)));
    },
    async revokeAllSessions() { return webServerStateSchema.parse(await ipcRenderer.invoke(webServerRevokeAllSessionsChannel)); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = webServerStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(webServerChangedChannel, handler);
      return () => ipcRenderer.removeListener(webServerChangedChannel, handler);
    },
  },
  updates: {
    async edition() { return updateEditionSchema.nullable().parse(await ipcRenderer.invoke(updatesEditionChannel)); },
    async get() { return updateStateSchema.parse(await ipcRenderer.invoke(updatesGetChannel)); },
    async set(value) { return updateStateSchema.parse(await ipcRenderer.invoke(updatesSetChannel, value)); },
    async check() { return updateStateSchema.parse(await ipcRenderer.invoke(updatesCheckChannel)); },
    async install() { await ipcRenderer.invoke(updatesInstallChannel); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = updateStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(updatesChangedChannel, handler);
      return () => ipcRenderer.removeListener(updatesChangedChannel, handler);
    },
  },
  startup: {
    async initialized() {
      return startupNotificationsSchema.parse(await ipcRenderer.invoke(startupInitializedChannel));
    },
    async recover(action) {
      const result: unknown = await ipcRenderer.invoke(startupRecoveryChannel, recoveryActionSchema.parse(action));
      return typeof result === "string" ? result : undefined;
    },
    async openRecoveryPoint(id) {
      const result: unknown = await ipcRenderer.invoke(startupRecoveryPointChannel, id);
      return typeof result === "string" ? result : "The recovery point could not be opened.";
    },
    async get() { return startupStateSchema.parse(await ipcRenderer.invoke(startupGetChannel)); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = startupStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(startupChangedChannel, handler);
      return () => ipcRenderer.removeListener(startupChangedChannel, handler);
    },
    async restart() { await ipcRenderer.invoke(startupRestartChannel); },
    async openDataDirectory() {
      const result: unknown = await ipcRenderer.invoke(startupDataDirectoryChannel);
      return typeof result === "string" ? result : "The data folder could not be opened.";
    },
  },
  language: {
    async get() { return languageStateSchema.parse(await ipcRenderer.invoke(languageGetChannel)); },
    async set(preference) { return languageStateSchema.parse(await ipcRenderer.invoke(languageSetChannel, languagePreferenceSchema.parse(preference))); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = languageStateSchema.safeParse(raw); if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(languageChangedChannel, handler);
      return () => ipcRenderer.removeListener(languageChangedChannel, handler);
    },
  },
  appearance: {
    async get() { return parseAppearance(await ipcRenderer.invoke(appearanceGetChannel), process.platform); },
    async set(patch) { return parseAppearance(await ipcRenderer.invoke(appearanceSetChannel, appearancePatchSchema.parse(patch)), process.platform); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => listener(parseAppearance(raw, process.platform));
      ipcRenderer.on(appearanceChangedChannel, handler);
      return () => ipcRenderer.removeListener(appearanceChangedChannel, handler);
    },
  },
  preferences: {
    onChanged(listener) {
      const receive = (_: Electron.IpcRendererEvent, raw: unknown) => {
        const { key, value } = preferenceWriteSchema.parse(raw);
        listener(key, value);
      };
      ipcRenderer.on(preferencesChangedChannel, receive);
      return () => ipcRenderer.removeListener(preferencesChangedChannel, receive);
    },
    async read() {
      const raw = await ipcRenderer.invoke(preferencesGetChannel).catch(() => ({}));
      const parsed = uiStateSchemas.preferences.safeParse(raw);
      return parsed.success ? parsed.data : {};
    },
    async write(key, value) {
      const parsed = preferenceWriteSchema.safeParse({ key, value });
      if (!parsed.success) return false;
      return (await ipcRenderer.invoke(preferencesSetChannel, parsed.data).catch(() => false)) === true;
    },
  },
  async openLocalFile(path) {
    const result: unknown = await ipcRenderer.invoke(openLocalFileChannel, localFilePathSchema.parse(path));
    return typeof result === "string" ? result : "The local file could not be opened.";
  },
  async showLocalFile(path, directory) {
    const result: unknown = await ipcRenderer.invoke(showLocalFileChannel, showLocalFileSchema.parse({ path, directory }));
    return typeof result === "string" ? result : "The file could not be shown in the file manager.";
  },
  async saveFile(command) {
    return fileSaveReplySchema.parse(await ipcRenderer.invoke(fileSaveChannel, fileSaveCommandSchema.parse(command)));
  },
  async openLogs() {
    const result: unknown = await ipcRenderer.invoke(openLogsChannel);
    return typeof result === "string" ? result : "The log folder could not be opened.";
  },
  async openRecoveryPoints() {
    const result: unknown = await ipcRenderer.invoke(openRecoveryPointsChannel);
    return typeof result === "string" ? result : "The recovery points folder could not be opened.";
  },
  reportFailure: failure => ipcRenderer.send(rendererFailureChannel, failure),
  pathForFile: file => webUtils.getPathForFile(file),
  htmlPreview: {
    sandboxUrl: htmlPreviewSandboxUrl,
    async mountDirectory(root, entry) {
      return htmlPreviewMountOutputSchema.parse(
        await ipcRenderer.invoke(htmlPreviewMountChannel, htmlPreviewMountInputSchema.parse({ root, entry })),
      );
    },
    async unmountDirectory(token) {
      await ipcRenderer.invoke(htmlPreviewUnmountChannel, htmlPreviewUnmountInputSchema.parse({ token }));
    },
  },
  platform: process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux",
  window: {
    setUnsavedChanges: titles => ipcRenderer.send(desktopUnsavedChangesChannel, unsavedChangesSchema.parse(titles)),
    show: () => ipcRenderer.send(desktopWindowShowChannel),
    async get() { return desktopWindowStateSchema.parse(await ipcRenderer.invoke(desktopWindowGetChannel)); },
    onChanged(listener) {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = desktopWindowStateSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(desktopWindowChangedChannel, handler);
      return () => ipcRenderer.removeListener(desktopWindowChangedChannel, handler);
    },
  },
  connectRuntime() {
    if (connectionRequested) return;
    connectionRequested = true;
    ipcRenderer.send(connectionRequestChannel);
  },
  onStatus(listener) {
    const handler = (_event: Electron.IpcRendererEvent, raw: unknown) => {
      const status = runtimeStatusSchema.safeParse(raw);
      if (status.success) listener(status.data);
    };
    ipcRenderer.on(statusChannel, handler);
    return () => ipcRenderer.removeListener(statusChannel, handler);
  },
};
contextBridge.exposeInMainWorld(desktopBridgeKey, bridge);
