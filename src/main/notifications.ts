import { app, ipcMain, Notification, type BrowserWindow, type NotificationConstructorOptions } from "electron";
import Store from "electron-store";
import { applicationBrand, applicationStorage, preferenceVersion } from "@asterism-app/runtime/shared/application.ts";
import type { DesktopPlatform } from "@asterism-app/runtime/shared/desktop.ts";
import { hostCatalog } from "@asterism-app/runtime/shared/host-catalog.ts";
import { MessageFormatter, type TranslationCatalog } from "@asterism-app/runtime/shared/i18n.ts";
import {
  defaultNotificationPreference, notificationPreferenceSchema, notificationStatusMessages,
  notificationsChangedChannel, notificationsConsumeOpenSessionChannel, notificationsGetChannel,
  notificationsOpenSessionChannel, notificationsSessionVisibleChannel, notificationsSetChannel,
  visibleSessionSchema, type NotificationMode, type NotificationPreference, type NotificationState, type RuntimeNotice,
} from "@asterism-app/runtime/shared/notifications.ts";

export interface NotificationHandle {
  show(): void;
  close(): void;
  onClick(listener: () => void): void;
  onClose(listener: () => void): void;
}

export interface NotificationPreferenceStorage {
  get(): NotificationPreference;
  set(preference: NotificationPreference): void;
}

export interface DesktopNotificationsOptions {
  platform?: DesktopPlatform;
  isSupported?: () => boolean;
  readLocale: () => string;
  isWindowVisible: () => boolean;
  openMainWindow: () => void;
  iconPath?: string;
  createNotification?: (options: NotificationConstructorOptions) => NotificationHandle;
  storage?: NotificationPreferenceStorage;
  catalogs?: readonly TranslationCatalog[];
}

export function noticeAllowed(mode: NotificationMode, kind: RuntimeNotice["noticeKind"]): boolean {
  if (mode === "off") return false;
  if (mode === "attention") return kind === "attention" || kind === "error";
  return true;
}

function formatNoticeWithFormatter(notice: RuntimeNotice, formatter: MessageFormatter): { title: string; body: string } {
  const title = notice.sessionTitle.trim() || applicationBrand.en;
  let resourceTitle: string;
  try {
    resourceTitle = formatter.text(notice.title).trim();
  } catch {
    resourceTitle = (typeof notice.title === "string" ? notice.title : notice.title.defaultMessage).trim();
  }
  const statusLabel = formatter.text(notificationStatusMessages[notice.noticeKind]);
  return { title, body: resourceTitle ? `${resourceTitle} · ${statusLabel}` : statusLabel };
}

export function formatDesktopNotice(
  notice: RuntimeNotice,
  locale: string,
  sharedCatalogs: readonly TranslationCatalog[] = [],
): { title: string; body: string } {
  const formatter = new MessageFormatter(locale, [hostCatalog, ...sharedCatalogs, ...(notice.translations ?? [])]);
  return formatNoticeWithFormatter(notice, formatter);
}

export function desktopNotificationOptions(
  platform: DesktopPlatform,
  payload: { title: string; body: string },
  icon?: string,
): NotificationConstructorOptions {
  if (platform === "darwin") {
    // macOS automatically uses the application bundle icon; passing an explicit icon adds a secondary attachment thumbnail.
    return { title: payload.title, body: payload.body };
  }
  if (platform === "linux") {
    return { title: payload.title, body: payload.body, urgency: "normal", ...(icon ? { icon } : {}) };
  }
  return { title: payload.title, body: payload.body, ...(icon ? { icon } : {}) };
}

function defaultNotificationFactory(options: NotificationConstructorOptions): NotificationHandle {
  const instance = new Notification(options);
  return {
    show: () => instance.show(),
    close: () => instance.close(),
    onClick: listener => { instance.on("click", listener); },
    onClose: listener => { instance.on("close", listener); },
  };
}

function defaultPreferenceStorage(): NotificationPreferenceStorage {
  const store = new Store<{ version: number; preference: NotificationPreference }>({
    cwd: app.getPath("userData"),
    name: applicationStorage.notificationsStore,
    defaults: { version: preferenceVersion, preference: defaultNotificationPreference },
  });
  return {
    get() {
      const parsed = notificationPreferenceSchema.safeParse(store.get("preference"));
      return parsed.success ? parsed.data : defaultNotificationPreference;
    },
    set(preference) {
      store.set("preference", preference);
    },
  };
}

function noticeKey(sessionId: string, resourceId: string): string {
  return `${sessionId}\0${resourceId}`;
}

/**
 * Main-process OS notification coordinator driven directly by runtime ResourceNoticeRaised events,
 * so background sessions still notify when the main window is closed to the tray or dock.
 */
export class DesktopNotifications {
  private readonly platform: DesktopPlatform;
  private readonly isSupported: () => boolean;
  private readonly readLocale: () => string;
  private readonly isWindowVisible: () => boolean;
  private readonly openMainWindow: () => void;
  private readonly iconPath?: string;
  private readonly createNotification: (options: NotificationConstructorOptions) => NotificationHandle;
  private readonly storage: NotificationPreferenceStorage;
  private readonly active = new Map<string, { sessionId: string; handle: NotificationHandle }>();
  private catalogs: readonly TranslationCatalog[];
  private cachedFormatter: { locale: string; formatter: MessageFormatter } | null = null;
  private visibleSessionId: string | null = null;
  private openingSessionId: string | null = null;
  private pendingOpenSession: string | null = null;
  private attachedWindow: Pick<BrowserWindow, "isDestroyed" | "webContents"> | null = null;

  constructor(options: DesktopNotificationsOptions) {
    this.platform = options.platform ?? (process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux");
    this.isSupported = options.isSupported ?? (() => Notification.isSupported());
    this.readLocale = options.readLocale;
    this.isWindowVisible = options.isWindowVisible;
    this.openMainWindow = options.openMainWindow;
    this.iconPath = options.iconPath;
    this.createNotification = options.createNotification ?? defaultNotificationFactory;
    this.storage = options.storage ?? defaultPreferenceStorage();
    this.catalogs = options.catalogs ?? [];
  }

  setCatalogs(catalogs: readonly TranslationCatalog[]): void {
    this.catalogs = catalogs;
    this.cachedFormatter = null;
  }

  private formatterFor(locale: string, extra?: readonly TranslationCatalog[]): MessageFormatter {
    if (extra?.length) {
      return new MessageFormatter(locale, [hostCatalog, ...this.catalogs, ...extra]);
    }
    if (this.cachedFormatter?.locale !== locale) {
      this.cachedFormatter = { locale, formatter: new MessageFormatter(locale, [hostCatalog, ...this.catalogs]) };
    }
    return this.cachedFormatter.formatter;
  }

  get(): NotificationState {
    return { preference: this.storage.get(), supported: this.isSupported() };
  }

  set(preference: NotificationPreference): NotificationState {
    const parsed = notificationPreferenceSchema.parse(preference);
    this.storage.set(parsed);
    if (parsed.mode === "off") this.closeAll();
    return this.get();
  }

  notify(notice: RuntimeNotice): boolean {
    if (!this.isSupported()) return false;
    if (!noticeAllowed(this.storage.get().mode, notice.noticeKind)) return false;
    if (this.isWindowVisible()) return false;
    const payload = formatNoticeWithFormatter(notice, this.formatterFor(this.readLocale(), notice.translations));
    const options = desktopNotificationOptions(this.platform, payload, this.iconPath);
    const key = noticeKey(notice.sessionId, notice.resourceId);
    const previous = this.active.get(key);
    if (previous) {
      this.active.delete(key);
      try { previous.handle.close(); } catch { /* Best-effort replacement cleanup. */ }
    }
    let handle: NotificationHandle;
    try {
      handle = this.createNotification(options);
    } catch (error) {
      console.error("Desktop notification could not be created.", error);
      return false;
    }
    this.active.set(key, { sessionId: notice.sessionId, handle });
    handle.onClose(() => {
      if (this.active.get(key)?.handle === handle) this.active.delete(key);
    });
    handle.onClick(() => {
      if (this.active.get(key)?.handle === handle) this.active.delete(key);
      this.clearSession(notice.sessionId);
      this.requestOpenSession(notice.sessionId);
    });
    try {
      handle.show();
      return true;
    } catch (error) {
      if (this.active.get(key)?.handle === handle) this.active.delete(key);
      console.error("Desktop notification could not be shown.", error);
      return false;
    }
  }

  setVisibleSession(sessionId: string | null): void {
    if (sessionId === this.openingSessionId) this.openingSessionId = null;
    this.visibleSessionId = sessionId;
    if (sessionId !== null && this.isWindowVisible()) this.clearSession(sessionId);
  }

  windowFocused(): void {
    if (this.openingSessionId !== null && this.openingSessionId !== this.visibleSessionId) {
      this.openingSessionId = null;
      return;
    }
    this.openingSessionId = null;
    if (this.visibleSessionId !== null) this.clearSession(this.visibleSessionId);
  }

  clearSession(sessionId: string): void {
    for (const [key, entry] of [...this.active.entries()]) {
      if (entry.sessionId !== sessionId) continue;
      this.active.delete(key);
      try { entry.handle.close(); } catch { /* Best-effort dismissal. */ }
    }
  }

  closeAll(): void {
    for (const [key, entry] of [...this.active.entries()]) {
      this.active.delete(key);
      try { entry.handle.close(); } catch { /* Best-effort dismissal. */ }
    }
  }

  attachRenderer(window: Pick<BrowserWindow, "isDestroyed" | "webContents">): string | null {
    this.attachedWindow = window;
    const pending = this.pendingOpenSession;
    this.pendingOpenSession = null;
    return pending;
  }

  detachRenderer(): void {
    this.attachedWindow = null;
    this.visibleSessionId = null;
    this.openingSessionId = null;
  }

  private requestOpenSession(sessionId: string): void {
    this.openingSessionId = sessionId;
    if (this.attachedWindow && !this.attachedWindow.isDestroyed()) {
      this.pendingOpenSession = null;
      this.attachedWindow.webContents.send(notificationsOpenSessionChannel, sessionId);
    } else {
      this.pendingOpenSession = sessionId;
    }
    this.openMainWindow();
  }

  serve(window: BrowserWindow, trusted: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean): () => void {
    for (const channel of [notificationsGetChannel, notificationsSetChannel, notificationsConsumeOpenSessionChannel]) {
      ipcMain.removeHandler(channel);
    }
    ipcMain.handle(notificationsGetChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.get();
    });
    ipcMain.handle(notificationsSetChannel, (event, raw: unknown) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      const state = this.set(notificationPreferenceSchema.parse(raw));
      if (!window.isDestroyed()) window.webContents.send(notificationsChangedChannel, state);
      return state;
    });
    ipcMain.handle(notificationsConsumeOpenSessionChannel, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.attachRenderer(window);
    });
    const onVisibleSession = (event: Electron.IpcMainEvent, raw: unknown) => {
      if (!trusted(event)) return;
      const parsed = visibleSessionSchema.safeParse(raw);
      if (parsed.success) this.setVisibleSession(parsed.data);
    };
    const contents = window.webContents;
    const onFocus = () => this.windowFocused();
    const onNavigate = () => this.detachRenderer();
    const onCrash = () => this.detachRenderer();
    ipcMain.on(notificationsSessionVisibleChannel, onVisibleSession);
    window.on("focus", onFocus);
    contents.on("did-navigate", onNavigate);
    contents.on("render-process-gone", onCrash);
    return () => {
      ipcMain.removeHandler(notificationsGetChannel);
      ipcMain.removeHandler(notificationsSetChannel);
      ipcMain.removeHandler(notificationsConsumeOpenSessionChannel);
      ipcMain.removeListener(notificationsSessionVisibleChannel, onVisibleSession);
      if (!window.isDestroyed()) window.off("focus", onFocus);
      if (!contents.isDestroyed()) {
        contents.off("did-navigate", onNavigate);
        contents.off("render-process-gone", onCrash);
      }
      this.detachRenderer();
    };
  }
}
