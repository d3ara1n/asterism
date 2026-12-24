import { clientUuid } from "@asterism-app/runtime/shared/client-uuid.ts";
import type { Json } from "@asterism-app/sdk/contracts";
import { applicationVersion, appearanceVersion } from "@asterism-app/runtime/shared/application";
import { prepareWebAppearance } from "@asterism-app/runtime/storage/migrations/appearance";
import type { DesktopBridge, RuntimeStatus } from "@asterism-app/runtime/shared/contracts";
import type { DesktopPlatform, DesktopWindowState } from "@asterism-app/runtime/shared/desktop";
import { resolveLanguage } from "@asterism-app/runtime/shared/i18n";
import { languagePreferenceSchema, type LanguageState } from "@asterism-app/runtime/shared/language";
import { defaultNetworkPreference } from "@asterism-app/runtime/shared/network";
import { defaultNotificationPreference } from "@asterism-app/runtime/shared/notifications";
import { appearancePatchSchema, defaultAppearance, parseAppearance, type Appearance } from "../shared/theme";
import { preferenceWriteSchema, uiStateSchemas } from "@asterism-app/runtime/shared/ui-state";
import { defaultWebServerAuthState, defaultWebServerPreference } from "@asterism-app/runtime/shared/web-server";

export const isDesktopHost = typeof window !== "undefined" && typeof window.host !== "undefined";
export const isDynamicIsland = isDesktopHost && !!window.host.dynamicIsland && location.hash === "#dynamic-island";
if (typeof document !== "undefined") {
  document.documentElement.dataset.host = isDesktopHost ? "desktop" : "web";
}

/** Feature capabilities exposed by the active host shell; Web sessions keep desktop-only OS actions hidden or degraded. */
export const hostCapabilities = {
  desktop: isDesktopHost,
  liveSurface: isDesktopHost && !isDynamicIsland,
  htmlPreview: isDesktopHost && !isDynamicIsland,
  pathForFile: isDesktopHost && !isDynamicIsland,
  openLocalFile: isDesktopHost && !isDynamicIsland,
  showLocalFile: isDesktopHost && !isDynamicIsland,
  oauth: isDesktopHost,
  network: isDesktopHost,
  notifications: isDesktopHost,
  webServer: isDesktopHost,
  updates: isDesktopHost,
  crashReports: isDesktopHost,
  userFeedback: isDesktopHost,
  openLogs: isDesktopHost,
  openRecoveryPoints: isDesktopHost,
  restart: isDesktopHost,
} as const;

const webStorageKeys = {
  appearance: "asterism.web.appearance",
  language: "asterism.web.language",
  preferences: "asterism.web.preferences",
} as const;

function detectBrowserPlatform(): DesktopPlatform {
  if (typeof navigator === "undefined") return "linux";
  const value = `${(navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? ""} ${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (value.includes("mac")) return "darwin";
  if (value.includes("win")) return "win32";
  return "linux";
}

function readStorageJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try { window.localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Browser storage may be unavailable in restricted contexts. */ }
}

const webStatusListeners = new Set<(status: RuntimeStatus) => void>();
let webStatus: RuntimeStatus = "starting";

/** Published by src/renderer/runtime.ts for WebSocket connection lifecycle updates in browser mode. */
export function publishWebRuntimeStatus(status: RuntimeStatus): void {
  if (webStatus === status) return;
  webStatus = status;
  for (const listener of webStatusListeners) listener(status);
}

function createWebHostBridge(): DesktopBridge {
  const platform = detectBrowserPlatform();
  prepareWebAppearance(readStorageJson(webStorageKeys.appearance), value => writeStorageJson(webStorageKeys.appearance, value));
  const languageListeners = new Set<(state: LanguageState) => void>();
  const appearanceListeners = new Set<(appearance: Appearance) => void>();
  const windowListeners = new Set<(state: DesktopWindowState) => void>();
  const fileSaves = new Map<string, { filename: string; chunks: Uint8Array[] }>();
  let unsavedTitles: string[] = [];

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", event => {
      if (!unsavedTitles.length) return;
      event.preventDefault();
      event.returnValue = "";
    });
  }

  const readBrowserLanguage = (): LanguageState => {
    const stored = readStorageJson(webStorageKeys.language);
    const parsed = languagePreferenceSchema.safeParse(stored);
    const preference = parsed.success ? parsed.data : "system";
    const preferred = typeof navigator !== "undefined"
      ? (navigator.languages?.length ? [...navigator.languages] : navigator.language ? [navigator.language] : [])
      : [];
    return { preference, ...resolveLanguage(preference, preferred) };
  };

  const readBrowserAppearance = (): Appearance => {
    const stored = readStorageJson(webStorageKeys.appearance);
    return stored === undefined ? defaultAppearance(platform) : parseAppearance(stored, platform);
  };

  const readBrowserPreferences = (): Record<string, Json> => {
    const parsed = uiStateSchemas.preferences.safeParse(readStorageJson(webStorageKeys.preferences));
    return parsed.success ? parsed.data : {};
  };

  const windowState: DesktopWindowState = { titleBar: "native", fullScreen: false, exiting: false };

  return {
    platform,
    startup: {
      async get() { return { status: "ready" }; },
      onChanged() { return () => {}; },
      async initialized() { return { failures: [] }; },
      async recover() { return "Recovery is only available in the desktop application."; },
      async openRecoveryPoint() { return "Recovery points are only available in the desktop application."; },
      async restart() {},
      async openDataDirectory() { return "Opening the data directory is only available in the desktop application."; },
    },
    updates: {
      async edition() { return null; },
      async get() { return { version: applicationVersion, enabled: false, includePrerelease: false, status: "idle", availableVersion: null, releaseUrl: null, progress: 0, error: null }; },
      async set() { return { version: applicationVersion, enabled: false, includePrerelease: false, status: "idle", availableVersion: null, releaseUrl: null, progress: 0, error: null }; },
      async check() { return { version: applicationVersion, enabled: false, includePrerelease: false, status: "idle", availableVersion: null, releaseUrl: null, progress: 0, error: null }; },
      async install() {},
      onChanged() { return () => {}; },
    },
    crashReports: {
      active: false,
      async get() { return { enabled: false, minidumps: false, restartRequired: false, minidumpsRestartRequired: false }; },
      async set() { return { enabled: false, minidumps: false, restartRequired: false, minidumpsRestartRequired: false }; },
    },
    async sendUserFeedback() {
      throw new Error("Feedback submission is only available in the desktop application.");
    },
    network: {
      async get() { return { preference: defaultNetworkPreference, restartRequired: false }; },
      async set() { return { preference: defaultNetworkPreference, restartRequired: false }; },
      onChanged() { return () => {}; },
    },
    notifications: {
      async get() { return { preference: defaultNotificationPreference, supported: false }; },
      async set() { return { preference: defaultNotificationPreference, supported: false }; },
      onChanged() { return () => {}; },
      async consumeOpenSession() { return null; },
      onOpenSession() { return () => {}; },
      setVisibleSession() {},
    },
    webServer: {
      async get() {
        return {
          preference: defaultWebServerPreference,
          status: "running",
          endpoints: typeof location !== "undefined" ? [{ url: location.origin, scope: "network" }] : [],
          clientCount: 1,
          error: null,
          auth: defaultWebServerAuthState,
        };
      },
      async set() { throw new Error("Web access settings are only available in the desktop application."); },
      async disconnectClients() { throw new Error("Web access settings are only available in the desktop application."); },
      async setPassword() { throw new Error("Web access settings are only available in the desktop application."); },
      async clearPassword() { throw new Error("Web access settings are only available in the desktop application."); },
      async revokeSession() { throw new Error("Web access settings are only available in the desktop application."); },
      async revokeAllSessions() { throw new Error("Web access settings are only available in the desktop application."); },
      onChanged() { return () => {}; },
    },
    language: {
      async get() { return readBrowserLanguage(); },
      async set(raw) {
        const parsed = languagePreferenceSchema.parse(raw);
        writeStorageJson(webStorageKeys.language, parsed);
        const state = readBrowserLanguage();
        for (const listener of languageListeners) listener(state);
        return state;
      },
      onChanged(listener) {
        languageListeners.add(listener);
        return () => { languageListeners.delete(listener); };
      },
    },
    appearance: {
      async get() { return readBrowserAppearance(); },
      async set(patch) {
        const parsed = appearancePatchSchema.parse(patch);
        const next = parseAppearance({ ...readBrowserAppearance(), ...parsed }, platform);
        writeStorageJson(webStorageKeys.appearance, { ...next, version: appearanceVersion });
        for (const listener of appearanceListeners) listener(next);
        return next;
      },
      onChanged(listener) {
        appearanceListeners.add(listener);
        return () => { appearanceListeners.delete(listener); };
      },
    },
    preferences: {
      async read() { return readBrowserPreferences(); },
      async write(key, value) {
        const parsed = preferenceWriteSchema.safeParse({ key, value });
        if (!parsed.success) return false;
        const current = readBrowserPreferences();
        if (parsed.data.value === null) delete current[parsed.data.key];
        else current[parsed.data.key] = parsed.data.value;
        writeStorageJson(webStorageKeys.preferences, current);
        return true;
      },
    },
    window: {
      setUnsavedChanges(titles) { unsavedTitles = [...titles]; },
      show() {},
      async get() { return windowState; },
      onChanged(listener) {
        windowListeners.add(listener);
        return () => { windowListeners.delete(listener); };
      },
    },
    async openLocalFile() { return "Opening local files is only available in the desktop application."; },
    async showLocalFile() { return "Showing local files is only available in the desktop application."; },
    async saveFile(command) {
      if (command.type === "begin") {
        const id = clientUuid();
        fileSaves.set(id, { filename: command.filename, chunks: [] });
        return { kind: "opened", id };
      }
      if (command.type === "write") {
        const entry = fileSaves.get(command.id);
        if (!entry) throw new Error("The file save session is closed.");
        entry.chunks.push(new Uint8Array(command.data));
        return { kind: "done" };
      }
      if (command.type === "abort") {
        fileSaves.delete(command.id);
        return { kind: "done" };
      }
      const entry = fileSaves.get(command.id);
      fileSaves.delete(command.id);
      if (!entry) throw new Error("The file save session is closed.");
      const blob = new Blob(entry.chunks as BlobPart[]);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = entry.filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return { kind: "done" };
    },
    async openLogs() { return "Log directory access is only available in the desktop application."; },
    async openRecoveryPoints() { return "Recovery points are only available in the desktop application."; },
    reportFailure(failure) { console.error("Renderer failure reported in web session.", failure); },
    pathForFile() { return ""; },
    onStatus(listener) {
      webStatusListeners.add(listener);
      return () => { webStatusListeners.delete(listener); };
    },
    connectRuntime() {},
  };
}

export const host: DesktopBridge = isDesktopHost ? window.host : createWebHostBridge();
