import { app, BrowserWindow, screen, type WebPreferences } from "electron";
import Store from "electron-store";
import { z } from "zod";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { applicationBrand, applicationStorage, preferenceVersion } from "@asterism-app/runtime/shared/application.ts";
import {
  dynamicIslandStateSchema, islandChannel, islandPinSchema, islandResourceSchema, type DynamicIslandState,
} from "@asterism-app/runtime/shared/dynamic-island.ts";
import { languageChangedChannel, languageGetChannel } from "@asterism-app/runtime/shared/language.ts";
import { notificationsSessionVisibleChannel, visibleSessionSchema } from "@asterism-app/runtime/shared/notifications.ts";
import { preferencesGetChannel } from "@asterism-app/runtime/shared/ui-state.ts";
import { appearanceChangedChannel, appearanceGetChannel } from "../shared/theme.ts";
import { readAppearance } from "./appearance.ts";
import { DesktopReminders, sameResource, type ReminderEvent } from "./desktop-reminders.ts";
import { readLanguage } from "./language.ts";
import { serveRendererPage, type TrustedFrame } from "./renderer-page.ts";
import type { RuntimeHost } from "./runtime-host.ts";
import type { StartupCoordinator } from "./startup-coordinator.ts";
import { readUiState } from "./ui-state.ts";
import { serveDesktopWindow } from "./window-titlebar.ts";

interface Options {
  url: string;
  webPreferences(): WebPreferences;
  runtime: RuntimeHost;
  startup: StartupCoordinator;
  exiting(): boolean;
  openMainWindow(): void;
}

const width = 440;
type Preferences = Pick<DynamicIslandState, "enabled" | "pins">;

/** Desktop unread marks outlive either page. Only the switch and explicit pins survive application exit. */
export class DesktopIsland {
  private readonly store = new Store<Preferences & { version: number }>({
    cwd: app.getPath("userData"), name: applicationStorage.dynamicIslandStore,
    defaults: { version: preferenceVersion, enabled: false, pins: [] },
  });
  private readonly preferences = dynamicIslandStateSchema.pick({ enabled: true, pins: true }).parse({
    enabled: this.store.get("enabled"), pins: this.store.get("pins"),
  });
  private readonly reminders = new DesktopReminders();
  private workbench: BrowserWindow | null = null;
  private island: BrowserWindow | null = null;
  private listening = false;
  private pendingOpen: ResourceRef | null = null;
  private desktopWindow: ReturnType<typeof serveDesktopWindow> | null = null;

  constructor(private readonly options: Options) {}

  get contents() { return this.island?.webContents; }
  publishWindow() { this.desktopWindow?.publish(); }
  refreshLanguage() { this.contents?.send(languageChangedChannel, readLanguage()); }
  refreshAppearance() { this.contents?.send(appearanceChangedChannel, readAppearance()); }

  private get state(): DynamicIslandState { return { ...this.preferences, notices: this.reminders.notices }; }

  private publish(): void {
    this.workbench?.webContents.send(islandChannel.changed, this.state);
    this.contents?.send(islandChannel.changed, this.state);
  }

  receive(event: ReminderEvent): void {
    if (this.reminders.receive(event)) this.publish();
  }

  private serveState(window: BrowserWindow, trusted: TrustedFrame): void {
    const { ipc } = window.webContents;
    ipc.handle(islandChannel.read, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      return this.state;
    });
    ipc.handle(islandChannel.pin, (event, raw, value) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      const pin = islandPinSchema.parse(raw);
      const pinned = z.boolean().parse(value);
      const pins = [...this.preferences.pins];
      const index = pins.findIndex(item => sameResource(item.resource, pin.resource));
      if (pinned) pins[index < 0 ? pins.length : index] = pin;
      else if (index >= 0) pins.splice(index, 1);
      else return;
      this.store.set("pins", pins);
      this.preferences.pins = pins;
      this.publish();
    });
  }

  attachWorkbench(window: BrowserWindow, trusted: TrustedFrame): void {
    this.workbench = window;
    this.serveState(window, trusted);
    const contents = window.webContents;
    contents.ipc.handle(islandChannel.enable, (event, raw) => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      const enabled = z.boolean().parse(raw);
      this.store.set("enabled", enabled);
      this.preferences.enabled = enabled;
      this.syncWindow();
      this.publish();
    });
    contents.ipc.on(notificationsSessionVisibleChannel, (event, raw) => {
      if (!trusted(event)) return;
      const parsed = visibleSessionSchema.safeParse(raw);
      if (parsed.success && this.reminders.setSession(parsed.data)) this.publish();
    });
    contents.ipc.handle(islandChannel.consume, event => {
      if (!trusted(event)) throw new Error("Untrusted application frame.");
      this.listening = true;
      const target = this.pendingOpen;
      this.pendingOpen = null;
      return target;
    });
    const detach = () => { this.reminders.setSession(null); this.listening = false; };
    contents.on("did-navigate", detach);
    contents.on("render-process-gone", detach);
    window.once("closed", () => { detach(); this.workbench = null; });
  }

  /** Start only once the runtime is available. A disabled island needs no renderer. */
  syncWindow(): void {
    const { runtime, startup, exiting, webPreferences, url } = this.options;
    if (!this.preferences.enabled || !runtime.ready) {
      this.island?.destroy();
      return;
    }
    if (this.island) return;
    const current = this.island = new BrowserWindow({
      width, height: 1, frame: false, thickFrame: false, transparent: true, hasShadow: false, backgroundColor: "#00000000",
      title: applicationBrand.en, alwaysOnTop: true, show: false, skipTaskbar: true,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      // A hidden page must still measure its first new item before the native window can appear.
      webPreferences: { ...webPreferences(), backgroundThrottling: false },
    });
    if (process.platform === "darwin") current.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    const trusted = serveRendererPage(current, url, runtime, startup);
    this.serveState(current, trusted);
    this.desktopWindow = serveDesktopWindow(current, "native", trusted, exiting);
    const contents = current.webContents;
    // The island reads shared bootstrap settings independently of the workbench's settings editors.
    contents.ipc.handle(languageGetChannel, event => trusted(event) ? readLanguage() : null);
    contents.ipc.handle(appearanceGetChannel, event => trusted(event) ? readAppearance() : null);
    contents.ipc.handle(preferencesGetChannel, event => trusted(event) ? readUiState("preferences") : {});
    current.on("focus", () => this.refreshLanguage());
    // User close shortcuts do not disable the feature. Runtime shutdown destroys the window directly.
    current.on("close", event => { if (runtime.ready && !exiting()) event.preventDefault(); });
    contents.ipc.on(islandChannel.view, (event, raw) => {
      if (!trusted(event)) return;
      const parsed = islandResourceSchema.nullable().safeParse(raw);
      if (parsed.success && this.reminders.setViewed(parsed.data)) this.publish();
    });
    contents.ipc.on(islandChannel.open, (event, raw) => {
      if (!trusted(event) || exiting()) return;
      const parsed = islandResourceSchema.safeParse(raw);
      if (!parsed.success) return;
      if (this.listening && this.workbench) this.workbench.webContents.send(islandChannel.open, parsed.data);
      else this.pendingOpen = parsed.data;
      this.options.openMainWindow();
    });
    let height = 0;
    const place = () => {
      if (!height) { current.hide(); return; }
      const area = screen.getPrimaryDisplay().workArea;
      current.setBounds({ x: area.x + Math.round((area.width - width) / 2), y: area.y, width, height: Math.min(height, area.height) });
      if (!current.isVisible()) current.showInactive();
    };
    contents.ipc.on(islandChannel.resize, (event, value) => {
      if (!trusted(event) || typeof value !== "number" || !Number.isFinite(value) || value < 0) return;
      height = Math.ceil(value);
      place();
    });
    screen.on("display-metrics-changed", place);
    screen.on("display-added", place);
    screen.on("display-removed", place);
    contents.on("did-navigate", () => { this.reminders.setViewed(null); height = 0; current.hide(); });
    contents.on("render-process-gone", (_event, details) => {
      console.error("Dynamic Island renderer exited.", details.reason);
      current.destroy();
    });
    current.once("closed", () => {
      screen.off("display-metrics-changed", place);
      screen.off("display-added", place);
      screen.off("display-removed", place);
      this.desktopWindow?.close();
      this.desktopWindow = null;
      this.reminders.setViewed(null);
      this.island = null;
    });
    void current.loadURL(url).catch(error => console.error("Dynamic Island initialization failed.", error));
  }
}
