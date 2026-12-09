import { describe, expect, it, vi } from "vitest";
import type { NotificationConstructorOptions } from "electron";
import {
  DesktopNotifications, desktopNotificationOptions, formatDesktopNotice, noticeAllowed,
  type NotificationHandle,
} from "./notifications.ts";
import {
  defaultNotificationPreference, notificationsOpenSessionChannel,
  type NotificationPreference, type RuntimeNotice,
} from "../shared/notifications.ts";

interface FakeHandle extends NotificationHandle {
  options: NotificationConstructorOptions;
  shown: number;
  closed: number;
  triggerClick(): void;
  triggerClose(): void;
}

function createHarness(overrides: {
  platform?: "darwin" | "win32" | "linux";
  supported?: boolean;
  locale?: string;
  visible?: boolean;
  preference?: NotificationPreference;
  iconPath?: string;
} = {}) {
  let visible = overrides.visible ?? false;
  let preference: NotificationPreference = overrides.preference ?? defaultNotificationPreference;
  const handles: FakeHandle[] = [];
  const openMainWindow = vi.fn();
  const notifications = new DesktopNotifications({
    platform: overrides.platform ?? "darwin",
    isSupported: () => overrides.supported ?? true,
    readLocale: () => overrides.locale ?? "en",
    isWindowVisible: () => visible,
    openMainWindow,
    iconPath: overrides.iconPath,
    storage: {
      get: () => preference,
      set: next => { preference = next; },
    },
    createNotification: options => {
      let clickListener: (() => void) | undefined;
      let closeListener: (() => void) | undefined;
      const handle: FakeHandle = {
        options,
        shown: 0,
        closed: 0,
        show() { this.shown++; },
        close() { this.closed++; },
        onClick(listener) { clickListener = listener; },
        onClose(listener) { closeListener = listener; },
        triggerClick() { clickListener?.(); },
        triggerClose() { closeListener?.(); },
      };
      handles.push(handle);
      return handle;
    },
  });
  return {
    notifications,
    handles,
    openMainWindow,
    setVisible(next: boolean) { visible = next; },
  };
}

function sampleNotice(overrides: Partial<RuntimeNotice> = {}): RuntimeNotice {
  return {
    kind: "notice",
    sessionId: "s-1",
    sessionTitle: "Refactor auth",
    resourceId: "r-1",
    resourceKind: "builtin.agent",
    title: "Agent",
    noticeKind: "success",
    ...overrides,
  };
}

describe("DesktopNotifications formatting and platform options", () => {
  it("formats plugin UiMessage titles with attached translations and host status labels in the active locale", () => {
    const notice = sampleNotice({
      noticeKind: "error",
      title: { kind: "message", sourceLocale: "en", id: "terminal.title", owner: "builtin", defaultMessage: "Terminal" },
      translations: [{ owner: "builtin", locale: "zh-Hans", revision: "1", messages: { "terminal.title": "终端" } }],
    });
    expect(formatDesktopNotice(notice, "zh-Hans")).toEqual({
      title: "Refactor auth",
      body: "终端 · 错误",
    });
    expect(formatDesktopNotice(notice, "en")).toEqual({
      title: "Refactor auth",
      body: "Terminal · Error",
    });
  });

  it("omits explicit icon on macOS, passes icon on Windows, and sets normal urgency plus icon on Linux", () => {
    const payload = { title: "Session", body: "Agent · Completed" };
    expect(desktopNotificationOptions("darwin", payload, "/app/icon.png")).toEqual(payload);
    expect(desktopNotificationOptions("win32", payload, "C:\\app\\asterism.ico")).toEqual({ ...payload, icon: "C:\\app\\asterism.ico" });
    expect(desktopNotificationOptions("linux", payload, "/app/asterism-full.png")).toEqual({
      ...payload, urgency: "normal", icon: "/app/asterism-full.png",
    });
  });

  it("filters notice kinds according to notification mode", () => {
    expect(noticeAllowed("all", "success")).toBe(true);
    expect(noticeAllowed("all", "attention")).toBe(true);
    expect(noticeAllowed("all", "error")).toBe(true);
    expect(noticeAllowed("attention", "success")).toBe(false);
    expect(noticeAllowed("attention", "attention")).toBe(true);
    expect(noticeAllowed("attention", "error")).toBe(true);
    expect(noticeAllowed("off", "error")).toBe(false);
  });
});

describe("DesktopNotifications delivery, replacement, dismissal, and navigation", () => {
  it("suppresses OS notifications while the main window is visible and sends them when hidden or unfocused", () => {
    const harness = createHarness({ visible: true });
    expect(harness.notifications.notify(sampleNotice())).toBe(false);
    expect(harness.handles).toHaveLength(0);

    harness.setVisible(false);
    expect(harness.notifications.notify(sampleNotice())).toBe(true);
    expect(harness.handles).toHaveLength(1);
    expect(harness.handles[0]!.shown).toBe(1);
  });

  it("replaces an earlier open notification for the same resource without letting stale close events drop the replacement", () => {
    const harness = createHarness({ visible: false });
    harness.notifications.notify(sampleNotice({ noticeKind: "attention" }));
    harness.notifications.notify(sampleNotice({ noticeKind: "success" }));

    expect(harness.handles).toHaveLength(2);
    expect(harness.handles[0]!.closed).toBe(1);
    expect(harness.handles[1]!.closed).toBe(0);

    // Delayed close event from the replaced notification must not evict the active replacement.
    harness.handles[0]!.triggerClose();
    harness.notifications.clearSession("s-1");
    expect(harness.handles[1]!.closed).toBe(1);
  });

  it("dismisses active notifications for a session when the user focuses the window on that session", () => {
    const harness = createHarness({ visible: false });
    harness.notifications.notify(sampleNotice({ sessionId: "s-1", resourceId: "r-1" }));
    harness.notifications.notify(sampleNotice({ sessionId: "s-1", resourceId: "r-2" }));
    harness.notifications.notify(sampleNotice({ sessionId: "s-2", resourceId: "r-3" }));

    // Setting visible session while unfocused records it without dismissing until the window actually focuses.
    harness.notifications.setVisibleSession("s-1");
    expect(harness.handles[0]!.closed).toBe(0);
    expect(harness.handles[1]!.closed).toBe(0);

    harness.setVisible(true);
    harness.notifications.windowFocused();
    expect(harness.handles[0]!.closed).toBe(1);
    expect(harness.handles[1]!.closed).toBe(1);
    expect(harness.handles[2]!.closed).toBe(0);
  });

  it("opens the main window and queues the target session when clicking a notification while no renderer is attached", () => {
    const harness = createHarness({ visible: false });
    harness.notifications.notify(sampleNotice({ sessionId: "s-cold" }));
    harness.handles[0]!.triggerClick();

    expect(harness.openMainWindow).toHaveBeenCalledTimes(1);
    const fakeWindow = { isDestroyed: () => false, webContents: { send: vi.fn() } as unknown as Electron.WebContents };
    expect(harness.notifications.attachRenderer(fakeWindow)).toBe("s-cold");
    expect(harness.notifications.attachRenderer(fakeWindow)).toBeNull();
  });

  it("sends the target session directly to an attached renderer when clicking a notification", () => {
    const harness = createHarness({ visible: false });
    const send = vi.fn();
    const fakeWindow = { isDestroyed: () => false, webContents: { send } as unknown as Electron.WebContents };
    harness.notifications.attachRenderer(fakeWindow);

    harness.notifications.notify(sampleNotice({ sessionId: "s-warm" }));
    harness.handles[0]!.triggerClick();

    expect(send).toHaveBeenCalledExactlyOnceWith(notificationsOpenSessionChannel, "s-warm");
    expect(harness.openMainWindow).toHaveBeenCalledTimes(1);
  });
});
