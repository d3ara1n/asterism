import { serveRendererDocument } from "./renderer-document.ts";
import { pluginArtifactRoot } from "@asterism-app/runtime/plugins/protocol-roots.ts";
import { hostModuleSource } from "@asterism-app/runtime/shared/public-modules.ts";
import { pathWithin } from "@asterism-app/runtime/storage/paths.ts";
import { app, BrowserWindow, dialog, ipcMain, Menu, MessageChannelMain, nativeImage, net, powerMonitor, protocol, session, shell, Tray } from "electron";
import { randomUUID } from "node:crypto";
import { externalWebUrl } from "@asterism-app/ui/links";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import { openLocalFileChannel, showLocalFileChannel, showLocalFileSchema, openLogsChannel, openRecoveryPointsChannel, localFilePathSchema, statusChannel } from "@asterism-app/runtime/shared/contracts.ts";
import { connectionRequestChannel } from "@asterism-app/runtime/shared/connection.ts";
import { CrashReports, defaultsToBasicCrashReports } from "./crash-reports.ts";
import { serveUserFeedback } from "./user-feedback.ts";
import { RuntimeHost } from "./runtime-host.ts";
import { applicationBrand, applicationDataDirectory, applicationId, applicationStorage, applicationRendererUrl } from "@asterism-app/runtime/shared/application.ts";
import { followWindowAppearance, initialWindowAppearance } from "./window-appearance.ts";
import { applyThemeSource, readAppearance, serveAppearance } from "./appearance.ts";
import { initialWindowState, trackWindowState } from "./window-state.ts";
import { initialTitleBar, serveDesktopWindow, titleBarMode } from "./window-titlebar.ts";
import { servePreferences } from "./ui-state.ts";
import { serveFileSaves } from "./file-save.ts";
import { HtmlPreviewRegistry, serveHtmlPreviewProtocol, serveHtmlPreviewWindow } from "./html-preview.ts";
import { htmlPreviewScheme } from "@asterism-app/runtime/shared/html-preview.ts";
import { desktopMediaPrefix, mediaScheme } from "@asterism-app/runtime/shared/media.ts";
import { serveLanguage, readLanguage } from "./language.ts";
import { startupText } from "./startup-text.ts";
import { startupMessages } from "../shared/error-display.ts";
import { allowRendererPermission } from "./permissions.ts";
import { StartupCoordinator } from "./startup-coordinator.ts";
import { closeApplicationLog, initializeApplicationLog, recordRendererFailure } from "./logging.ts";
import { rendererFailureChannel, rendererFailureSchema } from "@asterism-app/runtime/shared/renderer-failure.ts";
import { ApplicationUpdates } from "./updates.ts";
import { ApplicationNetwork } from "./network.ts";
import { DesktopNotifications } from "./notifications.ts";
import { ApplicationWebServer } from "./web-server.ts";
import { startupGetChannel, startupChangedChannel, startupRestartChannel, startupDataDirectoryChannel, startupRecoveryChannel, startupRecoveryPointChannel, startupInitializedChannel, type StartupNotifications } from "@asterism-app/runtime/shared/startup.ts";
import { recoveryActionSchema } from "@asterism-app/runtime/shared/recovery.ts";
import { appearanceChangedChannel } from "../shared/theme.ts";
import { languageChangedChannel } from "@asterism-app/runtime/shared/language.ts";
import { enableSettings } from "./settings-state.ts";
import { listRecoveryPoints, recoveryPointDirectory, recoveryPointsDirectory } from "@asterism-app/runtime/storage/preparation.ts";
import { desktopUnsavedChangesChannel, desktopWindowShowChannel, unsavedChangesSchema } from "@asterism-app/runtime/shared/desktop.ts";
import { acquireInstanceLock, DataDirectoryLockedError, type InstanceLock } from "@asterism-app/runtime/storage/instance-lock.ts";

const here = dirname(fileURLToPath(import.meta.url));
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
/** Only the final handoff may pass before-quit while cleanup is in progress. */
let quitAllowed = false;
let quitRequest: Promise<boolean> | null = null;
let publishDesktopWindow: (() => void) | null = null;
let unsavedTitles: string[] = [];
const htmlPreviewRegistry = new HtmlPreviewRegistry();
let updates: ApplicationUpdates | null = null;
let network: ApplicationNetwork | null = null;
let notifications: DesktopNotifications | null = null;
let runtimeCatalogs: readonly import("@asterism-app/runtime/shared/i18n.ts").TranslationCatalog[] = [];
let webServer: ApplicationWebServer | null = null;
let notificationsDelivered = false;
let recoveryPending = false;
/** Reconnect appearance, language, and update settings if host storage becomes ready after the window appears. */
let connectSettings: (() => void) | null = null;
/** Trusted renderer page URL without the hash, used for permission decisions. */
let trustedURL: string | null = null;
const crashReports = new CrashReports();
const runtime = new RuntimeHost(status => {
  if (window && !window.isDestroyed()) window.webContents.send(statusChannel, status);
  webServer?.onRuntimeStatus(status);
  if (status === "ready") startup.publish({ status: "ready" });
  else if (status === "unavailable" && startup.state.status === "ready")
    startup.publish({ status: "failed", reason: "runtime", detail: "The task runtime has stopped." });
}, (stage, detail) => startup.stage(stage, detail), notice => {
  notifications?.notify(notice);
}, catalogs => {
  runtimeCatalogs = catalogs;
  notifications?.setCatalogs(catalogs);
}, () => (window && !window.isDestroyed() ? window.webContents.mainFrame : null), () => network?.proxyConfig() ?? null);

function unsavedPrompt(): Electron.MessageBoxOptions {
  const locale = () => readLanguage().locale;
  return {
    type: "warning", title: applicationBrand.en,
    message: startupText(startupMessages.unsavedTitle, locale),
    detail: startupText({ ...startupMessages.unsavedDescription, values: { titles: unsavedTitles.join("\n") } }, locale),
    buttons: [startupText(startupMessages.quitCancel, locale), startupText(startupMessages.unsavedDiscard, locale)],
    defaultId: 0, cancelId: 0,
  };
}

/** Block window interaction from the first exit request through confirmations and completed runtime cleanup. */
function requestQuit(restart = false, installUpdate = false): Promise<boolean> {
  if (quitting || quitRequest) return Promise.resolve(false);
  const target = window;
  const confirm = async (options: Electron.MessageBoxOptions) => {
    const answer = target && !target.isDestroyed() ? await dialog.showMessageBox(target, options) : await dialog.showMessageBox(options);
    return answer.response === 1;
  };
  const started = performance.now();
  console.info(`Application exit requested. action=${installUpdate ? "update" : restart ? "restart" : "quit"}`);
  quitRequest = (async () => {
    if (unsavedTitles.length && target && !target.isDestroyed() && !await confirm(unsavedPrompt())) return false;
    const result = runtime.ready ? await runtime.execute({ type: "workspace.prepare-close" }) : null;
    if (result && !result.ok) throw new Error(result.error.message);
    const warnings = result?.ok ? result.snapshot.disposalWarnings ?? [] : [];
    console.info(`Application exit warnings prepared. count=${warnings.length} elapsedMs=${Math.round(performance.now() - started)}`);
    if (warnings.length) {
      const locale = () => readLanguage().locale;
      if (!await confirm({
        type: "warning", title: applicationBrand.en,
        message: startupText(startupMessages.quitTitle, locale),
        detail: startupText({ ...startupMessages.quitDescription, values: { resources: warnings.map(item => item.title).join("\n") } }, locale),
        buttons: [startupText(startupMessages.quitCancel, locale), startupText(startupMessages.quitConfirm, locale)],
        defaultId: 0, cancelId: 0,
      })) return false;
    }
    quitting = true;
    notifications?.closeAll();
    await Promise.all([startup.stop(), webServer?.stop(), runtime.stop()]);
    console.info(`Application exit cleanup completed. elapsedMs=${Math.round(performance.now() - started)}`);
    quitAllowed = true;
    if (installUpdate && updates) {
      updates.install(error => {
        quitAllowed = false;
        quitting = false;
        publishDesktopWindow?.();
        startup.publish({ status: "failed", reason: "runtime", detail: error.message });
        // The workbench has ended its startup subscription; re-enter startup to present failure and restart actions.
        if (window && !window.isDestroyed()) window.webContents.reload();
      });
      return true;
    }
    if (restart) app.relaunch();
    app.quit();
    return true;
  })().catch(error => {
    quitAllowed = false;
    quitting = false;
    console.error("Application shutdown failed.", error);
    // Update installation reports its failure through the caller's interface.
    if (installUpdate) throw error;
    dialog.showErrorBox(applicationBrand.en, startupText(startupMessages.quitFailed, () => readLanguage().locale));
    return false;
  }).finally(() => {
    quitRequest = null;
    publishDesktopWindow?.();
  });
  publishDesktopWindow?.();
  return quitRequest;
}

/** Packaged builds read standalone icon files from resources; development uses repository assets/icon. */
function applicationIconFile(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, name) : join(here, "../../assets/icon", name);
}

function openMainWindow(): void {
  if (!app.isReady() || quitting || quitRequest) return;
  if (!window) { createWindow(); return; }
  if (window.isMinimized()) window.restore();
  if (!window.isVisible()) window.show();
  if (process.platform === "darwin") app.focus({ steal: true });
  window.focus();
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const locale = readLanguage().locale;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: startupText(startupMessages.trayOpenMainWindow, () => locale), click: openMainWindow },
    { type: "separator" },
    { label: startupText(startupMessages.quitConfirm, () => locale), click: () => { void requestQuit(); } },
  ]));
}

function createTray(): void {
  if (process.platform !== "win32" && process.platform !== "linux") return;
  try {
    const windows = process.platform === "win32";
    const image = nativeImage.createFromPath(applicationIconFile(windows ? "asterism.ico" : "asterism-full.png"));
    if (image.isEmpty()) throw new Error("The tray icon is unavailable.");
    tray = new Tray(windows ? image : image.resize({ width: 32 }));
    tray.setToolTip(applicationBrand.en);
    refreshTrayMenu();
    // Linux desktops interpret tray activation differently; the menu is the common entry point.
    if (windows) tray.on("click", openMainWindow);
  } catch (error) {
    tray?.destroy();
    tray = null;
    console.error("The tray could not be initialized; closing the window will quit the application.", error);
  }
}

function createWindow(): void {
  applyThemeSource();
  const developmentURL = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
  const allowedURL = new URL(developmentURL ?? applicationRendererUrl).href;
  trustedURL = allowedURL.split("#")[0]!;
  const state = initialWindowState();
  const titleBar = titleBarMode();
  window = new BrowserWindow({
    ...state.bounds, minWidth: state.minWidth, minHeight: state.minHeight, title: applicationBrand.en,
    // macOS and Windows use embedded package icons; Linux windows require an explicit icon.
    ...(process.platform === "linux" ? { icon: applicationIconFile("asterism-full.png") } : {}),
    ...initialWindowAppearance(),
    ...initialTitleBar(titleBar),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      webviewTag: false, additionalArguments: crashReports.arguments(),
    },
  });
  const current = window;
  current.on("close", event => {
    if (quitAllowed) return;
    if (quitRequest || quitting) { event.preventDefault(); return; }
    // The native close path checks unsaved views and destroys the renderer without stopping the runtime.
    if (process.platform === "darwin" || tray) return;
    event.preventDefault();
    requestQuit();
  });
  // The renderer decides when to show the window: reopened windows at once, cold starts after the finished interface or a
  // short delay, so quick cold starts never display a loading frame. Maximizing also shows a window, so it waits for the same moment.
  let shown = false;
  let showDeadline: NodeJS.Timeout | undefined;
  const show = () => {
    if (shown || current.isDestroyed()) return;
    shown = true;
    clearTimeout(showDeadline);
    if (state.maximized) current.maximize();
    current.show();
  };
  // A page whose startup script never runs still leaves a visible window after its first paint.
  current.once("ready-to-show", () => { if (!shown) showDeadline = setTimeout(show, 1500); });
  trackWindowState(current);
  const refreshAppearance = followWindowAppearance(current, titleBar);
  current.webContents.setWindowOpenHandler(({ url }) => {
    const external = externalWebUrl(url);
    if (external) void shell.openExternal(external).catch(() => console.error("External link could not be opened."));
    return { action: "deny" };
  });
  current.webContents.on("will-navigate", event => event.preventDefault());
  current.webContents.on("will-attach-webview", event => event.preventDefault());
  current.webContents.on("context-menu", (_event, { frame, isEditable, editFlags }) => {
    if (!isEditable || frame !== current.webContents.mainFrame) return;
    Menu.buildFromTemplate([
      { role: "undo", enabled: editFlags.canUndo },
      { role: "redo", enabled: editFlags.canRedo },
      { type: "separator" },
      { role: "cut", enabled: editFlags.canCut },
      { role: "copy", enabled: editFlags.canCopy },
      { role: "paste", enabled: editFlags.canPaste },
      { type: "separator" },
      { role: "selectAll", enabled: editFlags.canSelectAll },
    ]).popup({ window: current });
  });
  ipcMain.removeHandler(openLocalFileChannel);
  ipcMain.removeHandler(showLocalFileChannel);
  ipcMain.removeHandler(openLogsChannel);
  ipcMain.removeHandler(openRecoveryPointsChannel);
  const trusted = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => event.sender === current.webContents &&
    event.senderFrame === current.webContents.mainFrame && event.senderFrame?.url === allowedURL;
  const updateUnsaved = (event: Electron.IpcMainEvent, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = unsavedChangesSchema.safeParse(raw);
    if (parsed.success) {
      unsavedTitles = parsed.data;
      current.setDocumentEdited(unsavedTitles.length > 0);
    }
  };
  ipcMain.on(desktopUnsavedChangesChannel, updateUnsaved);
  const showRequested = (event: Electron.IpcMainEvent) => { if (trusted(event)) show(); };
  ipcMain.on(desktopWindowShowChannel, showRequested);
  current.webContents.on("will-prevent-unload", event => {
    // Electron requires the decision before this event returns. Quitting has already confirmed drafts.
    if (quitting || dialog.showMessageBoxSync(current, unsavedPrompt()) === 1) event.preventDefault();
  });
  const reportFailure = (event: Electron.IpcMainEvent, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = rendererFailureSchema.safeParse(raw);
    if (parsed.success) recordRendererFailure(parsed.data, event.sender.getOSProcessId());
    else console.error("Invalid renderer failure report.", parsed.error.message);
  };
  ipcMain.on(rendererFailureChannel, reportFailure);
  ipcMain.handle(startupGetChannel, event => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    return startup.state;
  });
  ipcMain.handle(startupRestartChannel, event => { if (trusted(event)) requestQuit(true); });
  ipcMain.handle(startupDataDirectoryChannel, event => {
    if (!trusted(event) || startup.state.status !== "failed")
      return "The data folder is unavailable.";
    return shell.openPath(dataRoot);
  });
  ipcMain.handle(startupRecoveryPointChannel, (event, id: unknown) => {
    if (!trusted(event) || typeof id !== "string" || !listRecoveryPoints(dataRoot).some(point => point.id === id))
      return "The recovery point is unavailable.";
    return shell.openPath(recoveryPointDirectory(dataRoot, id));
  });
  ipcMain.handle(startupRecoveryChannel, async (event, raw) => {
    if (!trusted(event) || startup.state.status !== "failed" || startup.state.reason !== "data" || recoveryPending) return "Data recovery is unavailable.";
    const action = recoveryActionSchema.parse(raw);
    recoveryPending = true;
    try {
      if (action.kind !== "retry") {
        const locale = () => readLanguage().locale;
        const answer = await dialog.showMessageBox(current, {
          type: "warning", title: applicationBrand.en,
          message: startupText(action.kind === "restore" ? startupMessages.restoreTitle : startupMessages.freshTitle, locale),
          detail: startupText(action.kind === "restore" ? startupMessages.restoreBody : startupMessages.freshBody, locale),
          buttons: [startupText(startupMessages.quitCancel, locale), startupText(startupMessages.recoveryConfirm, locale)],
          defaultId: 0, cancelId: 0,
        });
        if (answer.response !== 1) return;
      }
      // Recovery operations only change files; restart afterward so the next startup's data preparation continues.
      await startup.recover(action);
      requestQuit(true);
    } catch (error) { return error instanceof Error ? error.message : String(error); }
    finally { recoveryPending = false; }
  });
  ipcMain.handle(startupInitializedChannel, (event): StartupNotifications => {
    if (!trusted(event) || startup.state.status !== "ready") return { failures: [] };
    const failures = notificationsDelivered ? [] : startup.storageFailures;
    notificationsDelivered = true;
    return { failures };
  });
  // Renderer and task process connect directly: validate the source only at port handoff, and close old connections on reload, navigation, or crash.
  let connection: string | null = null;
  const closeConnection = () => { if (connection) { runtime.disconnect(connection); connection = null; } };
  const requestConnection = (event: Electron.IpcMainEvent) => {
    if (!trusted(event)) return;
    closeConnection();
    const { port1, port2 } = new MessageChannelMain();
    const id = randomUUID();
    if (runtime.connect(id, port1)) {
      connection = id;
      event.sender.postMessage(connectionRequestChannel, null, [port2]);
    } else {
      port1.close(); port2.close();
      event.sender.postMessage(connectionRequestChannel, null);
    }
  };
  ipcMain.on(connectionRequestChannel, requestConnection);
  const windowProtocol = current.webContents.session.protocol;
  const mediaId = z.uuid();
  windowProtocol.handle(mediaScheme, request => {
    const id = request.url.slice(desktopMediaPrefix.length);
    if (!connection || !request.url.startsWith(desktopMediaPrefix) || !mediaId.safeParse(id).success)
      return new Response(null, { status: 404 });
    return runtime.media(connection, id, {
      method: request.method,
      range: request.headers.get("Range") ?? undefined,
      signal: request.signal,
    });
  });
  const stopAppearance = serveAppearance(current, trusted, () => refreshAppearance());
  const desktopWindow = serveDesktopWindow(current, titleBar, trusted, () => quitting || quitRequest !== null);
  publishDesktopWindow = desktopWindow.publish;
  const stopPreferences = servePreferences(trusted);
  const stopCrashReports = crashReports.serve(trusted);
  const stopUserFeedback = serveUserFeedback(trusted);
  const stopLanguage = serveLanguage(current, trusted, refreshTrayMenu);
  let stopUpdates = () => {};
  let stopNetwork = () => {};
  let stopNotifications = () => {};
  let stopWebServer = () => {};
  // Reapply settings and notify loaded pages if host storage becomes ready after the window appears.
  connectSettings = () => {
    if (current.isDestroyed()) return;
    stopUpdates();
    stopUpdates = updates?.serve(current, trusted, () => requestQuit(false, true)) ?? (() => {});
    stopNetwork();
    stopNetwork = network?.serve(current, trusted) ?? (() => {});
    stopNotifications();
    stopNotifications = notifications?.serve(current, trusted) ?? (() => {});
    stopWebServer();
    stopWebServer = webServer?.serve(current, trusted) ?? (() => {});
    applyThemeSource();
    refreshAppearance();
    current.webContents.send(appearanceChangedChannel, readAppearance());
    current.webContents.send(languageChangedChannel, readLanguage());
  };
  stopUpdates = updates?.serve(current, trusted, () => requestQuit(false, true)) ?? (() => {});
  stopNetwork = network?.serve(current, trusted) ?? (() => {});
  stopNotifications = notifications?.serve(current, trusted) ?? (() => {});
  stopWebServer = webServer?.serve(current, trusted) ?? (() => {});
  current.webContents.on("render-process-gone", (_event, details) => {
    unsavedTitles = [];
    closeConnection();
    if (!quitting && details.reason !== "clean-exit") {
      show();
      dialog.showErrorBox(applicationBrand.en, startupText(startupMessages.windowLoadFailed, () => readLanguage().locale));
    }
  });
  current.webContents.on("preload-error", (_event, _path, error) => {
    crashReports.capture(error, "preload");
    console.error("Desktop bridge initialization failed.", error);
    show();
    dialog.showErrorBox(applicationBrand.en, startupText(startupMessages.windowLoadFailed, () => readLanguage().locale));
  });
  current.webContents.on("did-navigate", () => {
    // A cancelled reload retains its live connection and unsaved buffer.
    closeConnection();
    htmlPreviewRegistry.clear();
    unsavedTitles = [];
    current.setDocumentEdited(false);
  });
  const stopFileSaves = serveFileSaves(current, trusted);
  const stopHtmlPreview = serveHtmlPreviewWindow(current, htmlPreviewRegistry, trusted);
  ipcMain.handle(openLocalFileChannel, async (event, raw: unknown) => {
    if (!trusted(event)) return "Untrusted application frame.";
    const parsed = localFilePathSchema.safeParse(raw);
    if (!parsed.success || !isAbsolute(parsed.data)) return "An absolute local file path is required.";
    return shell.openPath(parsed.data);
  });
  ipcMain.handle(showLocalFileChannel, async (event, raw: unknown) => {
    if (!trusted(event)) return "Untrusted application frame.";
    const parsed = showLocalFileSchema.safeParse(raw);
    if (!parsed.success || !isAbsolute(parsed.data.path)) return "An absolute local file path is required.";
    if (parsed.data.directory) return shell.openPath(parsed.data.path);
    shell.showItemInFolder(parsed.data.path);
    return "";
  });
  // The main process resolves the log and recovery-point directories from the data root; the renderer only requests opening them.
  ipcMain.handle(openLogsChannel, event => {
    if (!trusted(event)) return "Untrusted application frame.";
    const directory = join(dataRoot, applicationStorage.logsDirectory);
    mkdirSync(directory, { recursive: true });
    return shell.openPath(directory);
  });
  ipcMain.handle(openRecoveryPointsChannel, event => {
    if (!trusted(event)) return "Untrusted application frame.";
    const directory = recoveryPointsDirectory(dataRoot);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return shell.openPath(directory);
  });
  current.on("closed", () => {
    stopFileSaves();
    stopHtmlPreview();
    unsavedTitles = [];
    ipcMain.removeListener(desktopUnsavedChangesChannel, updateUnsaved);
    ipcMain.removeListener(desktopWindowShowChannel, showRequested);
    clearTimeout(showDeadline);
    desktopWindow.close();
    publishDesktopWindow = null;
    ipcMain.removeListener(rendererFailureChannel, reportFailure);
    ipcMain.removeListener(connectionRequestChannel, requestConnection);
    windowProtocol.unhandle(mediaScheme);
    for (const channel of [startupGetChannel, startupRestartChannel, startupDataDirectoryChannel, startupRecoveryPointChannel, startupRecoveryChannel, startupInitializedChannel]) ipcMain.removeHandler(channel);
    connectSettings = null;
    closeConnection();
    window = null; ipcMain.removeHandler(openLocalFileChannel); ipcMain.removeHandler(showLocalFileChannel); ipcMain.removeHandler(openLogsChannel); ipcMain.removeHandler(openRecoveryPointsChannel);
    stopAppearance(); stopPreferences(); stopLanguage(); stopUpdates(); stopNetwork(); stopNotifications(); stopWebServer(); stopCrashReports();
    stopUserFeedback();
  });
  const loading = current.loadURL(developmentURL ?? applicationRendererUrl);
  loading.catch(error => { console.error("Renderer initialization failed.", error); show(); dialog.showErrorBox(applicationBrand.en, startupText(startupMessages.windowLoadFailed, () => readLanguage().locale)); });
}

protocol.registerSchemesAsPrivileged([
  { scheme: "asterism-plugin", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: htmlPreviewScheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: mediaScheme, privileges: { standard: true, secure: true, stream: true } },
]);
// Plugin output is served only through the roots captured by this startup's preparation.
function servePluginArtifacts(_root: string): void {
  protocol.handle("asterism-plugin", async request => {
    const url = new URL(request.url);
    if (url.hostname === "app") return serveRendererDocument(request, resolve(here, "../renderer"));
    if (url.hostname === "host") {
      const headers = { "Content-Type": "text/javascript", "Access-Control-Allow-Origin": "*" };
      // The page supplies its actual host namespace's export names; only stable-value facades are generated here.
      const specifier = decodeURIComponent(url.pathname.slice(1));
      const names: unknown = JSON.parse(url.searchParams.get("exports") ?? "null");
      if (!Array.isArray(names) || names.some(name => typeof name !== "string")) return new Response(null, { status: 400 });
      return new Response(hostModuleSource("__asterismRendererModules", specifier, names), { headers });
    }
    const root = pluginArtifactRoot(url.hostname);
    if (!root) return new Response(null, { status: 404 });
    const file = resolve(root, `.${decodeURIComponent(url.pathname)}`);
    const inside = pathWithin(root, file);
    if (!inside || inside.includes(":")) return new Response(null, { status: 404 });
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
}

app.setName(applicationBrand.en);
if (process.platform === "win32") app.setAppUserModelId(applicationId);
// Both builds explicitly use the fixed identity directory; create it before setting paths and acquiring the single-instance lock.
const dataRoot = join(app.getPath("appData"), applicationDataDirectory(app.isPackaged));
mkdirSync(dataRoot, { recursive: true });
app.setPath("userData", dataRoot);
const startup = new StartupCoordinator({
  directory: here, root: dataRoot, version: app.getVersion(),
  utilityArguments: () => crashReports.arguments(),
  publish: state => {
    if (window && !window.isDestroyed()) window.webContents.send(startupChangedChannel, state);
  },
  showWindow: () => { if (!quitting && !quitRequest && !window) createWindow(); },
  settingsReady: () => {
    enableSettings();
    refreshTrayMenu();
    network = new ApplicationNetwork();
    notifications = new DesktopNotifications({
      readLocale: () => readLanguage().locale,
      isWindowVisible: () => !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized() && window.isFocused(),
      openMainWindow,
      catalogs: runtimeCatalogs,
      iconPath: process.platform === "win32" ? applicationIconFile("asterism.ico")
        : process.platform === "linux" ? applicationIconFile("asterism-full.png") : undefined,
    });
    webServer = new ApplicationWebServer({
      rendererRoot: resolve(here, "../renderer"),
      developmentUrl: !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined,
      runtime,
    });
    if (runtime.ready) webServer.onRuntimeStatus("ready");
    try { updates = new ApplicationUpdates(); } catch (error) { console.error("Update settings could not be opened.", error); }
    connectSettings?.();
  },
  startRuntime: async (failures, pluginBuild) => {
    await network?.apply();
    await runtime.start(join(here, "runtime.js"), dataRoot, failures, pluginBuild, crashReports.arguments());
    void updates?.check();
  },
});
let discloseErrorReporting = false;
try { discloseErrorReporting = defaultsToBasicCrashReports(); }
catch (error) { console.error("Could not determine the default error reporting preference.", error); }
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let instanceLock: InstanceLock | null = null;
  try {
    instanceLock = acquireInstanceLock(dataRoot, "desktop");
  } catch (error) {
    if (error instanceof DataDirectoryLockedError) {
      void app.whenReady().then(() => {
        dialog.showErrorBox(applicationBrand.en, error.message);
        app.exit(1);
      });
    } else {
      throw error;
    }
  }
  if (instanceLock) {
  initializeApplicationLog(dataRoot, app.getVersion());
  if (!discloseErrorReporting) crashReports.start();
  let logClosing = false;
  let logClosed = false;
  // Final quit follows resource cleanup and window closure; cancelled exits leave logging active.
  app.on("will-quit", event => {
    if (logClosed) { tray?.destroy(); tray = null; instanceLock?.release(); return; }
    event.preventDefault();
    if (logClosing) return;
    logClosing = true;
    void Promise.allSettled([closeApplicationLog(), crashReports.flush()]).then(() => {
      logClosed = true;
      // Let Electron finish cancelling this will-quit event before requesting the final quit.
      setImmediate(() => app.quit());
    });
  });
  const sessionRoot = join(dataRoot, applicationStorage.chromiumDirectory);
  mkdirSync(sessionRoot, { recursive: true });
  app.setPath("sessionData", sessionRoot);
  app.on("second-instance", openMainWindow);
  app.whenReady().then(async () => {
    if (quitting || quitRequest) return;
    if (discloseErrorReporting) {
      const text = (message: typeof startupMessages.errorReportsNotice) => startupText(message, () => readLanguage().locale);
      let enabled = false;
      try {
        const { response } = await dialog.showMessageBox({
          type: "info", message: text(startupMessages.errorReportsNotice),
          detail: text(startupMessages.errorReportsNoticeDetail),
          buttons: [text(startupMessages.errorReportsKeepOn), text(startupMessages.errorReportsTurnOff)],
          defaultId: 0, cancelId: 1, noLink: true,
        });
        enabled = response === 0;
      } catch (error) { console.error("The first-launch error reporting notice could not be shown.", error); }
      if (quitting || quitRequest) return;
      crashReports.start(enabled);
    }
    powerMonitor.on("resume", () => runtime.resume());
    // Permission checks and requests share one policy, allowing only trusted main-frame font enumeration and clipboard writes.
    // Permissions use the exact trusted document URL, not just an origin string.
    const permitted = (contents: Electron.WebContents | null, permission: string, isMainFrame: boolean) =>
      allowRendererPermission({ permission, isMainFrame, contents, mainContents: window?.webContents, trustedURL });
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
      callback(permitted(contents, permission, details.isMainFrame)));
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
      permitted(contents, permission, details.isMainFrame));
    servePluginArtifacts(dataRoot);
    serveHtmlPreviewProtocol(htmlPreviewRegistry);
    createTray();
    // Development runs have no application bundle icon; explicitly use the production icon in the Dock.
    if (process.platform === "darwin" && !app.isPackaged) app.dock?.setIcon(applicationIconFile("asterism.png"));
    app.on("activate", () => {
      if (!window) openMainWindow();
    });
    await startup.run();
  }).catch(error => {
    crashReports.capture(error, "startup");
    console.error("Electron initialization failed.", error);
    dialog.showErrorBox(applicationBrand.en, startupText(startupMessages.windowLoadFailed, () => readLanguage().locale));
    app.quit();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !tray) app.quit();
  });
  app.on("before-quit", event => {
    if (quitAllowed) return;
    event.preventDefault();
    requestQuit();
  });
  }
}
