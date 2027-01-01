import { runtime } from "../runtime";
import type { ResourceRef } from "@asterism-app/sdk/contracts";
import { motion, AnimatePresence } from "motion/react";
import { DropdownMenuItem, DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuLabel, DropdownMenuShortcut } from "@asterism-app/ui/ui/dropdown-menu";
import { Button } from "@asterism-app/ui/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { PanelLeft, ArrowLeft, ChevronDown, House, BarChart3, Settings, Plus, KeyRound, ListTree, History, Command, Puzzle, LogOut } from "lucide-react";

import { host, hostCapabilities } from "../host";


import { WorkbenchSurface } from "../features/workbench/WorkbenchSurface";
import { WorkbenchFeedback } from "../features/workbench/WorkbenchFeedback";
import { workbenchPhase } from "../features/workbench/feedback";
import { Workbench, type WorkbenchHandle } from "../features/workbench/Workbench";
import { IslandNavigationBar, type IslandNavigationActions } from "../features/workbench/IslandNavigationBar";
import { LayoutMenu, toolbarLabelHidden } from "../features/workbench/LayoutMenu";
import { locateWorkbenchObject, WorkbenchScope, WorkbenchStore, WorkbenchStoreContext } from "../features/workbench/context";
import { ObjectsPanel } from "../features/workbench/ObjectsPanel";
import { AccessPanel } from "../features/workbench/AccessPanel";
import { SessionHistoryPanel } from "../features/session/History";
import { Sidebar } from "./Sidebar";
import { SessionReferences } from "./SessionReferences";
import { readCollapsedGroups, readSidebarView, writeCollapsedGroups, writeSidebarView, type SidebarView } from "./sidebar-state";

import { HomePage } from "../features/home/HomePage";
import { PluginMainViewContent, type RegisteredMainView } from "../features/plugins/PluginMainView";
import { PluginsProvider } from "../features/plugins/PluginManagement";
import { MarketplaceProvider } from "../features/plugins/marketplace-context";
import { PluginsPage, PluginTabs, type PluginsTab } from "../features/plugins/PluginsPage";
import { pluginsMessages } from "../messages/plugins";
import { PluginIssuesNotice } from "../features/plugins/PluginIssuesNotice";
import { readResource } from "../features/plugins/scope";
import { RendererSettingsNavigationProvider, type RendererSettingsNavigation } from "@asterism-app/sdk/renderer";
import { Window, Titlebar } from "./Window";
import { UpdateDialog } from "../features/updates/UpdateDialog";
import { UpdateIndicator } from "./UpdateIndicator";
import { WebAccessIndicator } from "./WebAccessIndicator";
import { UpdatesProvider } from "../features/updates/state";
import { WebAccessProvider } from "../features/web-access/state";
import { useBrowserWebAuth } from "../features/web-access/browser-auth";
import { webAccessMessages } from "../messages/web-access";
import { ApplicationCommands, applicationCommandsShortcut } from "../features/commands/ApplicationCommands";
import { commandsMessages } from "../messages/commands";
import { workbenchMessages } from "../messages/workbench";

import { Space } from "../shared/weave/Space";
import { Dock } from "../shared/weave/Dock";
import { DockSlot } from "../shared/weave/DockSlot";
import { SettingsPage, isSettingsCategory, type SettingsTarget } from "../features/settings/SettingsPage";
import { SessionArchiveContext } from "../features/settings/SessionsSettings";
import { SkillUsageContext } from "../features/skills/usage-navigation";
import { settingsPageKey, usePluginSettingsRegistry } from "../modules/settings";
import { RendererCatalogProvider } from "../modules/object-context";
import { IslandStrip, Weave, type IslandSpec, type WeaveHandle } from "../shared/weave/Weave";
import { Toaster } from "../shared/ui/sonner";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { operationSucceeded, toast, useStateToast } from "../shared/toast";

import { errorDisplay, failureDisplay } from "../../shared/error-display.ts";
import { accessMessages } from "../messages/access";
import { appMessages } from "../messages/app";
import { dashboardMessages } from "../messages/dashboard";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { historyMessages } from "../messages/history";
import { objectsMessages } from "../messages/objects";
import { settingsMessages } from "../messages/settings";
import { useI18n } from "../shared/i18n";
import type { WorkbenchOperation } from "../features/session/controller";
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

import type { ApplicationController } from "./controller";
import { useDesktopWindow } from "./window-state";

import { useCreationCoordinator } from "../features/creation/coordinator";
import { sessionController } from "../features/session/registry";
import { FolderServicesProvider, type FolderServices } from "../features/folders/context";

import { islandTransition } from "../shared/weave/motion";
import { DashboardModel } from "../features/dashboard/model";

const DashboardPage = lazy(() => import("../features/dashboard/DashboardPage").then(module => ({ default: module.DashboardPage })));
const DashboardActions = lazy(() => import("../features/dashboard/DashboardActions").then(module => ({ default: module.DashboardActions })));

/** Space switches the whole main page, including its docked panels, together; only the central Weave coordinates Islands. */
type MainView = { kind: "home" } | { kind: "dashboard" } | { kind: "plugins"; tab: PluginsTab } | { kind: "conversation"; sessionId: string; overview?: boolean }
  | { kind: "plugin"; entry: RegisteredMainView };
type PageId = "settings" | "main";
/** Workbench panels opened from the titlebar: one at a time, docked beside the central Weave. */
type PanelKind = "objects" | "history" | "access";
const idleSubscribe = () => () => {};
const noSession = () => null;
const mac = host.platform === "darwin";

/** Panel toggle inside the titlebar: reveals a tooltip only when narrow layout hides its text label, preserving ToggleGroup's data-state. */
function TitlebarPanelToggle({ value, label, tooltip = label, icon, onClick }: {
  value: PanelKind; label: string; tooltip?: string; icon: ReactNode; onClick(event: MouseEvent<HTMLButtonElement>): void;
}) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return <Tooltip open={open} onOpenChange={next => setOpen(next && trigger.current !== null && toolbarLabelHidden(trigger.current))}>
    <ToggleGroupItem asChild value={value} onClick={onClick} aria-label={tooltip}>
      <TooltipTrigger ref={trigger}>
        {icon}<span className="toolbar-label">{label}</span>
      </TooltipTrigger>
    </ToggleGroupItem>
    <TooltipContent>{tooltip}</TooltipContent>
  </Tooltip>;
}

const focusMain = () => requestAnimationFrame(() => document.getElementById("page-main")?.focus({ preventScroll: true }));

export function App({ controller, mainViews }: { controller: ApplicationController; mainViews: readonly RegisteredMainView[] }) {
  const i18n = useI18n();
  const browserAuth = useBrowserWebAuth();
  const { exiting } = useDesktopWindow();
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const workbench = useRef<WorkbenchHandle>(null);
  const mainWeave = useRef<WeaveHandle>(null);
  const settingsWeave = useRef<WeaveHandle>(null);
  // Ordinary islands of the main page; the current workbench restores and persists them while the strip's scope is its session.
  const [mainStrip] = useState(() => new IslandStrip());
  const navigating = useRef(false);
  const pendingResource = useRef<ResourceRef | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState<PageId>("main");
  const [commandsOpen, setCommandsOpen] = useState(false);
  const commandFocus = useRef<HTMLElement | null>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget | null>(null);
  const pluginSettings = usePluginSettingsRegistry();
  const stripState = useSyncExternalStore(mainStrip.subscribe, mainStrip.getSnapshot);
  const [view, setView] = useState<MainView>({ kind: "home" });
  const [sidebarVisible, setSidebarVisible] = useState(true);
  // Navigation memory kept across Home visits and sidebar hiding; it does not persist across restarts.
  const [homeFolderId, setHomeFolderId] = useState<string | null>(null);
  // Sidebar arrangement and folder collapse persist across restarts.
  const [sidebarView, setSidebarView] = useState<SidebarView>(readSidebarView);
  const changeSidebarView = useCallback((next: SidebarView) => { setSidebarView(next); writeSidebarView(next); }, []);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(readCollapsedGroups);
  const toggleGroup = useCallback((key: string) => {
    const next = new Set(collapsedGroups);
    if (!next.delete(key)) next.add(key);
    setCollapsedGroups(next);
    writeCollapsedGroups(next);
  }, [collapsedGroups]);
  // Usage view state lives for the whole run, so its titlebar actions, page, and detail islands share it across navigation.
  const [dashboard] = useState(() => new DashboardModel());
  // Environment outlet for the current workbench: object islands and the docked panel obtain the session environment through it.
  const [workbenchStore] = useState(() => new WorkbenchStore());
  const [panel, setPanel] = useState<{ kind: PanelKind; origin: HTMLElement | null } | null>(null);
  // Increment on each navigation; when asynchronous creation completes, use this to determine whether the user has left, without taking over the current view.
  const navigation = useRef(0);
  const run = useCallback(async (command: WorkbenchOperation) => operationSucceeded(await sessionController(command.sessionId).execute(command)), []);
  const active = view.kind === "conversation" ? sessionController(view.sessionId) : null;
  const sessionState = useSyncExternalStore(active?.subscribe ?? idleSubscribe, active?.getSnapshot ?? noSession);
  useEffect(() => active?.connect(), [active]);
  const snapshot = state.snapshot;
  const session = sessionState?.data?.workbench ?? null;
  const ready = state.status === "ready" && !exiting;
  const folderServices: FolderServices = useMemo(() => ({ folders: snapshot?.folders ?? [], run: controller.execute, ready }),
    [snapshot?.folders, controller, ready]);
  const homeFolder = useMemo(() => ({ id: homeFolderId, select: setHomeFolderId }), [homeFolderId]);
  const sessionBlocked = !!sessionState && (sessionState.navigating || sessionState.status !== "ready");
  const phase = exiting ? "stopping" : workbenchPhase(state.status, sessionState);
  const writable = ready && !sessionBlocked && !!session;
  const inSettings = page === "settings";
  const commandSession = useMemo(() => !inSettings ? active?.recordSnapshot() ?? null : null, [inSettings, active, sessionState]);
  const mainTitle = view.kind === "home" ? i18n.formatMessage(commonMessages.home)
    : view.kind === "dashboard" ? i18n.formatMessage(dashboardMessages.title)
    : view.kind === "plugins" ? i18n.text(pluginsMessages.plugins)
    : view.kind === "plugin" ? i18n.text(view.entry.title)
    : session?.title ?? snapshot?.sessions.find(item => item.id === view.sessionId)?.title ?? i18n.formatMessage(commonMessages.conversation);

  const go = useCallback(async (next: PageId) => {
    if (next === "settings") setSettingsTarget(null);
    if (next === page || navigating.current) return;
    navigating.current = true;
    try {
      if (page === "settings" && !(await settingsWeave.current?.closeAll())) return;
      if (next === "settings") returnFocus.current = document.activeElement as HTMLElement | null;
      pendingResource.current = null;
      controller.setVisibleSession(next === "main" && view.kind === "conversation" ? view.sessionId : null);
      setPage(next);
      requestAnimationFrame(() => {
        if (next === "main" && returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
        else {
          const targetPage = document.getElementById(`page-${next}`);
          (targetPage?.querySelector<HTMLElement>("[data-island]") ?? targetPage)?.focus({ preventScroll: true });
        }
      });
    } finally { navigating.current = false; }
  }, [controller, page, view]);
  const navigate = useCallback(async (next: MainView, resource: ResourceRef | null = null): Promise<boolean> => {
    if (navigating.current) return false;
    navigating.current = true;
    try {
      // A stale island item must not leave the current page or consume another session's reminders.
      if (resource) {
        const read = await readResource(resource);
        if (!read.ok) return operationSucceeded(read);
        if (read.resource?.ref.kind !== resource.kind) { toast.error(i18n.text(objectsMessages.resourceMissing)); return false; }
      }
      if (page === "settings" && !(await settingsWeave.current?.closeAll())) return false;
      const changingView = next.kind !== view.kind
        || next.kind === "conversation" && view.kind === "conversation" && next.sessionId !== view.sessionId
        || next.kind === "plugin" && view.kind === "plugin" && next.entry.key !== view.entry.key;
      if (changingView && mainWeave.current) {
        // Leaving a session clears its islands from view, not from its saved arrangement; a cancelled close resumes persistence.
        const scope = mainStrip.getSnapshot().scope;
        mainStrip.set({ scope: null });
        // The root's content is replaced at the same time, so the root takes its new width at once instead of reflowing the incoming view.
        const closed = await mainWeave.current.closeAll({ settle: true, guardRoot: view.kind === "plugin" });
        if (!closed) { mainStrip.set({ scope }); return false; }
      }
      if (changingView) setPanel(null);
      navigation.current++;
      pendingResource.current = resource;
      controller.setVisibleSession(next.kind === "conversation" ? next.sessionId : null);
      setView(next); setPage("main");
      controller.clearError();
      focusMain();
      return true;
    } finally { navigating.current = false; }
  }, [controller, i18n, mainStrip, page, view]);
  const goHome = useCallback(() => {
    void navigate({ kind: "home" });
  }, [navigate]);
  const goDashboard = () => {
    void navigate({ kind: "dashboard" });
  };
  const goPlugins = () => { void navigate({ kind: "plugins", tab: "market" }); };
  const goPluginView = (entry: RegisteredMainView) => {
    void navigate({ kind: "plugin", entry });
  };
  const skillUsage = { open(skill: { id: string; source: string }) {
    dashboard.focusSkill(skill);
    void navigate({ kind: "dashboard" });
  } };
  const openSession = useCallback((sessionId: string) => navigate({ kind: "conversation", sessionId }), [navigate]);
  const openSessionRef = useRef(openSession);
  openSessionRef.current = openSession;
  const visibleSessionId = page === "main" && view.kind === "conversation" ? view.sessionId : null;
  useEffect(() => {
    if (!hostCapabilities.notifications) return;
    host.notifications.setVisibleSession(visibleSessionId);
  }, [visibleSessionId]);
  useEffect(() => {
    if (!hostCapabilities.notifications) return;
    const stop = host.notifications.onOpenSession(sessionId => openSessionRef.current(sessionId));
    void host.notifications.consumeOpenSession().then(sessionId => {
      if (sessionId) openSessionRef.current(sessionId);
    }).catch(() => { /* Desktop notification handoff is best-effort. */ });
    return stop;
  }, []);
  const resourceOpenFailed = useCallback((error: unknown) => {
    toast.error(i18n.text(failureDisplay(error, objectsMessages.resourceOpenFailed)));
  }, [i18n]);
  const openIslandResource = useEffectEvent((resource: ResourceRef) => {
    if (ready) void navigate({ kind: "conversation", sessionId: resource.sessionId }, resource).catch(resourceOpenFailed);
  });
  // consumeOpen takes the pending request once, including across StrictMode's effect replay.
  const initialOpen = useRef<Promise<ResourceRef | null> | null>(null);
  useEffect(() => {
    const desktop = host.dynamicIsland;
    if (!desktop) return;
    let mounted = true;
    const stop = desktop.onOpen(openIslandResource);
    initialOpen.current ??= desktop.consumeOpen();
    void initialOpen.current.then(resource => {
      if (mounted && resource) openIslandResource(resource);
    }, error => { if (mounted) resourceOpenFailed(error); });
    return () => { mounted = false; stop(); };
  }, []);
  useEffect(() => {
    const target = pendingResource.current;
    // Restoration decides whether this object lives on the canvas or in an open island.
    if (!target || !writable || inSettings || view.kind !== "conversation" || view.sessionId !== target.sessionId
      || stripState.scope?.id !== target.sessionId) return;
    const current = workbenchStore.get();
    if (current?.session.id !== target.sessionId) return;
    pendingResource.current = null;
    if (!current.session.objects.some(object => object.id === target.id && object.kind === target.kind && !object.retiring)) {
      toast.error(i18n.text(objectsMessages.resourceMissing));
      return;
    }
    void locateWorkbenchObject(current, target.id, { expand: true }).catch(resourceOpenFailed);
  }, [view, writable, inSettings, stripState.scope, workbenchStore, i18n, resourceOpenFailed]);
  const renameSession = (sessionId: string, title: string) => {
    const command = { type: "rename" as const, sessionId, title };
    return active?.sessionId === sessionId ? active.execute(command) : runtime.session.execute(command);
  };
  /** When archiving the current session, return home first, then clean up and reread the session catalog. */
  const archiveSession = async (sessionId: string) => {
    if (view.kind === "conversation" && view.sessionId === sessionId && !(await navigate({ kind: "home" }))) {
      return { ok: false as const, error: { code: "cancelled", message: "Session archiving was cancelled." } };
    }
    const result = await runtime.session.execute({ type: "archive", sessionId });
    void controller.refresh();
    return result;
  };
  const restoreSession = async (sessionId: string) => {
    const result = await runtime.session.execute({ type: "restore", sessionId });
    void controller.refresh();
    return result;
  };
  const startTemplate = async (templateId: string) => {
    const token = navigation.current;
    const result = await runtime.session.execute({ type: "template.start", templateId });
    if (!result.ok) return errorDisplay(result.error);
    if (result.reply.kind !== "accepted") throw new Error("Invalid template creation receipt.");
    if (token === navigation.current) await navigate({ kind: "conversation", sessionId: result.reply.sessionId, overview: true });
    return null;
  };
  const liveObjects = useMemo(() => session?.objects.filter(object => !object.retiring) ?? [], [session]);
  const sessionIslands = session && stripState.scope?.id === session.id ? stripState.islands : [];
  const canvasShown = !session ? true
    : stripState.scope?.id === session.id ? (stripState.rootVisible || stripState.islands.length === 0)
    : (session.canvasVisible || session.islands.length === 0);
  const focusedIslandId = sessionIslands.length === 0 ? null
    : stripState.focus !== null && sessionIslands.some(island => island.id === stripState.focus) ? stripState.focus
    : (!canvasShown ? sessionIslands[0]!.id : null);
  const canvasFocused = canvasShown && focusedIslandId === null;
  const focusCanvas = useCallback(() => {
    if (!session || !writable) return;
    mainStrip.focus("main-view");
  }, [session, writable, mainStrip]);
  const hideCanvas = useCallback(() => {
    if (!session || !writable) return;
    workbenchStore.get()?.islands.setCanvasVisible(false);
  }, [session, writable, workbenchStore]);
  const focusIsland = useCallback((id: string) => {
    if (!session || !writable) return;
    mainStrip.focus(id);
  }, [session, writable, mainStrip]);
  const closeIsland = useCallback((id: string) => {
    if (!session || !writable) return;
    void mainStrip.close(id);
  }, [session, writable, mainStrip]);
  const toggleCanvas = useCallback(() => {
    if (!session || !writable) return;
    if (!canvasShown) {
      mainStrip.focus("main-view");
      return;
    }
    if (mainStrip.getSnapshot().islands.length > 0) {
      workbenchStore.get()?.islands.setCanvasVisible(false);
      return;
    }
    const primary = liveObjects.find(object => object.receivesLinks) ?? liveObjects[0];
    if (primary) workbenchStore.get()?.islands.openObject(primary.id, null, { hideCanvas: true });
  }, [session, writable, canvasShown, mainStrip, liveObjects, workbenchStore]);
  useEffect(() => {
    if (inSettings || !session || !writable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!modifier || event.altKey || event.shiftKey || event.key !== "\\") return;
      event.preventDefault();
      toggleCanvas();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inSettings, session, writable, toggleCanvas]);
  const creationLinkTarget = useCallback(() => {
    if (!session || canvasShown) return null;
    const current = mainStrip.getSnapshot();
    const focused = current.islands.find(island => island.id === current.focus)?.spec.restore;
    if (focused?.kind === "object") {
      const target = liveObjects.find(object => object.id === focused.objectId && object.receivesLinks);
      if (target) return { id: target.id, title: target.title };
    }
    const receivers = liveObjects.filter(object => object.receivesLinks);
    return receivers.length === 1 ? { id: receivers[0]!.id, title: receivers[0]!.title } : null;
  }, [session, canvasShown, mainStrip, liveObjects]);
  const creation = useCreationCoordinator({ controller: active, canvas: () => workbench.current?.canvas ?? null, writable, ready, linkTarget: creationLinkTarget });
  const menuGroup = (group: "agents" | "resources") => creation.menu.filter(entry => (entry.group ?? "resources") === group)
    .map(entry => <DropdownMenuItem key={entry.id} disabled={creation.pending} onSelect={() => creation.open(entry)}>{entry.icon}{i18n.text(entry.label)}{entry.InputView ? "…" : ""}</DropdownMenuItem>);
  const agentItems = menuGroup("agents"), resourceItems = menuGroup("resources");
  const hideSidebar = () => {
    setSidebarVisible(false);
    requestAnimationFrame(() => sidebarToggle.current?.focus({ preventScroll: true }));
  };
  const closePanel = () => {
    const origin = panel?.origin;
    setPanel(null);
    if (origin?.isConnected) requestAnimationFrame(() => origin.focus({ preventScroll: true }));
  };
  /** Panel visibility is page state, independent of the central Island strip. */
  const togglePanel = (kind: PanelKind, origin: HTMLElement | null) => {
    if (panel?.kind === kind) closePanel();
    else setPanel({ kind, origin });
  };

  const windowTitle = inSettings ? i18n.formatMessage(settingsMessages.settings) : mainTitle;
  const titleNavigation = <>
    {!inSettings && <IconButton ref={sidebarToggle} size="icon-xs" label={sidebarVisible ? i18n.formatMessage(appMessages.hideSidebar) : i18n.formatMessage(appMessages.showSidebar)}
      aria-expanded={sidebarVisible} aria-controls={sidebarVisible ? "app-sidebar" : undefined}
      onClick={() => setSidebarVisible(visible => !visible)}><PanelLeft /></IconButton>}
    {inSettings ? <Button variant="ghost" size="sm" onClick={() => go("main")}><ArrowLeft />{i18n.formatMessage(commonMessages.back)}</Button> :
      <DropdownMenu modal={false}><DropdownMenuTrigger asChild><Button ref={menuTrigger} variant="ghost" size="sm" aria-label={i18n.formatMessage(appMessages.menu)}>
        <span aria-hidden="true" className="shrink-0 text-xl leading-none font-normal">⁂</span><span className="text-sm font-semibold">{i18n.formatMessage(appMessages.appName)}</span><ChevronDown className="text-muted-foreground" />
      </Button></DropdownMenuTrigger><DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={goHome}><House />{i18n.formatMessage(commonMessages.home)}</DropdownMenuItem>
        <DropdownMenuItem onSelect={goDashboard}><BarChart3 />{i18n.formatMessage(dashboardMessages.title)}</DropdownMenuItem>
        <DropdownMenuItem onSelect={goPlugins}><Puzzle />{i18n.text(pluginsMessages.plugins)}</DropdownMenuItem>
        {mainViews.map(entry => {
          const Icon = entry.icon ?? Puzzle;
          return <DropdownMenuItem key={entry.key} onSelect={() => goPluginView(entry)}>
            <Icon aria-hidden /><span className="truncate">{i18n.text(entry.title)}</span>
          </DropdownMenuItem>;
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => { commandFocus.current = menuTrigger.current; setCommandsOpen(true); }}>
          <Command />{i18n.text(commandsMessages.title)}<DropdownMenuShortcut>{applicationCommandsShortcut}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => go("settings")}><Settings />{i18n.formatMessage(appMessages.menuSettings)}</DropdownMenuItem>
        {browserAuth.signedIn && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={browserAuth.signingOut} onSelect={() => { void browserAuth.signOut(); }}>
            <LogOut />{i18n.text(webAccessMessages.authSignOut)}
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent></DropdownMenu>}
    <UpdateIndicator />
    <WebAccessIndicator onSettings={() => {
      go("settings");
      setSettingsTarget({ category: "web-access", sequence: ++navigation.current });
    }} />
    <span className="h-4 w-px shrink-0 bg-border" />
    <span className="window-session-title" data-title={windowTitle}><span><span>{windowTitle}</span></span></span>
  </>;
  const islandActions: IslandNavigationActions = {
    focusCanvas, hideCanvas, focus: focusIsland, close: closeIsland,
    closeMany: ids => { if (session && writable) void mainStrip.closeMany(ids); },
    move: (id, index) => { if (session && writable) mainStrip.move(id, index); },
    resize: (id, size) => { if (session && writable) mainStrip.resize(id, size); },
    locateObject: canvasShown ? objectId => {
      focusCanvas();
      void workbench.current?.canvas.locateObjects([objectId], { select: true });
    } : undefined,
  };
  const titleCenter = session ? <IslandNavigationBar
    canvasVisible={canvasShown}
    canvasFocused={canvasFocused}
    canHideCanvas={sessionIslands.length > 0}
    islands={sessionIslands}
    focusedId={focusedIslandId}
    disabled={!writable}
    actions={islandActions} /> : undefined;
  const actions = session ? <>
    <DropdownMenu modal={false}><TooltipHint content={i18n.formatMessage(appMessages.addToWorkbench)} showWhen={toolbarLabelHidden}><DropdownMenuTrigger asChild>
      <Button variant="ghost" size="sm" disabled={!writable} aria-label={i18n.formatMessage(appMessages.addToWorkbench)}><Plus /><span className="toolbar-label">{i18n.formatMessage(appMessages.add)}</span><ChevronDown className="text-muted-foreground" /></Button>
    </DropdownMenuTrigger></TooltipHint><DropdownMenuContent align="end">
      {agentItems.length > 0 && <><DropdownMenuLabel>{i18n.formatMessage(appMessages.agents)}</DropdownMenuLabel>{agentItems}</>}
      {agentItems.length > 0 && resourceItems.length > 0 && <DropdownMenuSeparator />}
      {resourceItems.length > 0 && <><DropdownMenuLabel>{i18n.formatMessage(appMessages.resources)}</DropdownMenuLabel>{resourceItems}</>}
    </DropdownMenuContent></DropdownMenu>
    {canvasShown && <LayoutMenu key={session.id} canvas={() => workbench.current?.canvas ?? null}
      disabled={!writable || !session.objects.some(object => !session.views.find(view => view.objectId === object.id)?.hidden)} />}
    {/* The panels are mutually exclusive views of the session, so one selection travels between them; selecting the open one closes it. */}
    <ToggleGroup type="single" variant="segmented" value={panel?.kind ?? ""} aria-label={i18n.formatMessage(workbenchMessages.panels)} className="titlebar-panels">
      <TitlebarPanelToggle value="access" label={i18n.formatMessage(accessMessages.access)} tooltip={i18n.formatMessage(accessMessages.accessLabel)} icon={<KeyRound />} onClick={event => togglePanel("access", event.currentTarget)} />
      <TitlebarPanelToggle value="objects" label={i18n.formatMessage(objectsMessages.objects)} icon={<ListTree />} onClick={event => togglePanel("objects", event.currentTarget)} />
      <TitlebarPanelToggle value="history" label={i18n.formatMessage(historyMessages.history)} icon={<History />} onClick={event => togglePanel("history", event.currentTarget)} />
    </ToggleGroup>
  </> : view.kind === "dashboard" ? <Suspense fallback={null}><DashboardActions model={dashboard} /></Suspense>
    : view.kind === "plugins" ? <PluginTabs tab={view.tab} onSelect={tab => setView({ kind: "plugins", tab })} /> : undefined;

  // The feedback layer and session canvas are sibling nodes, each reset by session; their key spaces must not overlap.
  const conversation = <WorkbenchSurface overlay={<WorkbenchFeedback key={`feedback:${active?.sessionId ?? ""}`} phase={phase} hasContent={!!session}
    error={phase === "unavailable" ? state.error : sessionState?.readError ?? null} onRetry={() => { void active?.refresh(); }} />}>
    {session && active ? <motion.div key={session.id} className="h-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <Workbench ref={workbench} session={session} controller={active}
      active={!inSettings && view.kind === "conversation" && view.sessionId === session.id}
      overview={view.kind === "conversation" && view.overview}
      ready={writable} run={run} store={workbenchStore}
      onHome={goHome} dropStatus={creation.dropStatus} onDropItems={creation.drop} /></motion.div> : null}
  </WorkbenchSurface>;
  const sidebar = <Sidebar snapshot={snapshot} status={exiting ? "stopping" : state.status} busy={state.busy}
    resourceActivities={state.resourceActivities} resourceNotices={state.resourceNotices}
    selectedSessionId={view.kind === "conversation" ? view.sessionId : null}
    renameDisabledSessionId={active && !writable ? active.sessionId : null}
    onRename={renameSession}
    onArchive={archiveSession}
    onCompletedChange={async (sessionId, completed) => {
      const failure = await controller.execute({ type: "session.set-completed", sessionId, completed });
      if (failure) toast.error(i18n.text(failure));
    }}
    onKeepAwakeChange={async (sessionId, keepAwake) => {
      const failure = await controller.execute({ type: "session.set-keep-awake", sessionId, keepAwake });
      if (failure) toast.error(i18n.text(failure));
    }}
    onTemplateSaved={() => { void controller.refresh({ quiet: true }); }}
    homeActive={view.kind === "home"}
    dashboardActive={view.kind === "dashboard"}
    pluginsActive={view.kind === "plugins"} onPlugins={goPlugins}
    mainViews={mainViews} selectedMainView={view.kind === "plugin" ? view.entry.key : null} onMainView={goPluginView}
    view={sidebarView} onViewChange={changeSidebarView}
    collapsed={collapsedGroups} onToggleGroup={toggleGroup}
    onHome={goHome} onDashboard={goDashboard} onSession={openSession} onHide={hideSidebar}
    onRetry={() => { void controller.refresh(); }} />;
  // Docked beside Weave, inside the main page and bound to the current session.
  const dockedPanel = panel && view.kind === "conversation" && active ? <Dock key="docked" contentKey={panel.kind}
    label={{ objects: i18n.formatMessage(objectsMessages.objects), history: i18n.formatMessage(historyMessages.history), access: i18n.formatMessage(accessMessages.accessLabel) }[panel.kind]}
    autoFocus={!!panel.origin}>
    <WorkbenchScope store={workbenchStore} sessionId={view.sessionId}>
      {panel.kind === "objects" ? <ObjectsPanel onClose={closePanel} /> : panel.kind === "access" ? <AccessPanel onClose={closePanel} /> : <SessionHistoryPanel controller={active} onClose={closePanel} />}
    </WorkbenchScope>
  </Dock> : null;
  const main: IslandSpec = {
    key: "main-view", label: mainTitle, width: { min: 440, grow: 1 }, surface: view.kind === "conversation" ? "transparent" : false,
    // Views enter and exit simultaneously in both directions; exiting content leaves the layout flow so it does not occupy space alongside entering content.
    // The clip contains the scaled enter and exit frames, so they never give the island body a scroll range; each view scrolls itself.
    render: () => <div className="relative h-full overflow-hidden"><AnimatePresence mode="popLayout" initial={false}>
      {view.kind === "home"
        ? <motion.div key="home" className="h-full" initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.04 }} transition={islandTransition}>
          <HomePage active={!inSettings} onSettings={() => {
            go("settings");
            setSettingsTarget({ category: "general", sequence: ++navigation.current });
          }}
            templates={snapshot?.templates ?? []} onTemplateStart={startTemplate} onTemplatesChanged={() => { void controller.refresh({ quiet: true }); }}
            ready={ready} onCreated={openSession} folder={homeFolder} /></motion.div>
        : view.kind === "dashboard"
          ? <motion.div key="dashboard" className="h-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }} transition={islandTransition}>
            <Suspense fallback={null}>
              <DashboardPage model={dashboard} active={!inSettings} onOpenSession={openSession} />
            </Suspense></motion.div>
          : view.kind === "plugins"
            ? <motion.div key="plugins" className="h-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }} transition={islandTransition}>
              <PluginsPage tab={view.tab} />
            </motion.div>
          : view.kind === "plugin"
            ? <motion.div key={view.entry.key} className="h-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }} transition={islandTransition}>
              <PluginMainViewContent view={view.entry} active={!inSettings} />
            </motion.div>
            : <motion.div key="conversation" className="h-full" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }} transition={islandTransition}>
              {conversation}</motion.div>}
    </AnimatePresence></div>,
  };
  // The workbench persistently displays session read failures; the same entry handles backend unavailability while the workbench is visible.
  const unavailableInWorkbench = view.kind === "conversation" && !inSettings && phase === "unavailable";
  const appError = exiting ? null : (unavailableInWorkbench ? null : state.error) ?? state.resourceActivityError;
  useStateToast(appError ? i18n.text(appError) : null, {
    tone: "error",
    onDismiss: controller.clearError,
  });

  const settingsNavigation = useMemo<RendererSettingsNavigation>(() => ({
    open(pluginId, pageId, location) {
      const settings = pluginSettings.pages.get(settingsPageKey(pluginId, pageId));
      if (!settings) throw new Error(`Plugin ${pluginId} has no available settings page ${pageId}.`);
      if (location !== undefined && !settings.locations?.includes(location)) throw new Error(`Unknown settings location: ${location}`);
      go("settings");
      setSettingsTarget({ pluginId, pageId, location, sequence: ++navigation.current });
    },
    openHost(category) {
      if (!isSettingsCategory(category)) throw new Error(`Unknown host settings page: ${category}`);
      go("settings");
      setSettingsTarget({ category, sequence: ++navigation.current });
    },
  }), [go, pluginSettings]);

  return <WorkbenchStoreContext.Provider value={workbenchStore}><RendererCatalogProvider ready={ready}><UpdatesProvider><WebAccessProvider><FolderServicesProvider value={folderServices}><RendererSettingsNavigationProvider value={settingsNavigation}>
    <SessionReferences snapshot={snapshot} onOpen={openSession}>
    <PluginsProvider active={inSettings || view.kind === "plugins"}>
    <MarketplaceProvider active={!inSettings && view.kind === "plugins"}>
    <Window skipTarget={`page-${page}`} titlebar={<Titlebar navigation={titleNavigation} center={titleCenter} actions={actions} actionsHidden={inSettings} />}>
      <Space active={page} pages={[
        { id: "settings", label: i18n.formatMessage(settingsMessages.settings), content:
          <SessionArchiveContext.Provider value={{ snapshot, restore: restoreSession }}><SkillUsageContext.Provider value={skillUsage}><SettingsPage weaveRef={settingsWeave} active={inSettings} target={settingsTarget} onCancel={() => { void go("main"); }} /></SkillUsageContext.Provider></SessionArchiveContext.Provider> },
        { id: "main", label: mainTitle,
          // Docked panels reserve width; Island overflow and focus following stay inside Weave.
          content: <div className="main-page">
            <DockSlot side="left" className="main-sidebar">
              {sidebarVisible ? <Dock key="navigation" label={i18n.formatMessage(appMessages.appNavigation)}>{sidebar}</Dock> : null}
            </DockSlot>
            <Weave ref={mainWeave} strip={mainStrip} label={mainTitle} root={main} collapsibleRoot={view.kind === "conversation"} className="h-full flex-1" />
            <DockSlot side="right" className="main-dock">{dockedPanel}</DockSlot>
          </div> },
      ]} />
    </Window>
    </MarketplaceProvider>
    </PluginsProvider>
    </SessionReferences>
    <Toaster position="bottom-center" containerAriaLabel={i18n.formatMessage(commonMessages.notifications)}
      toastOptions={{ closeButtonAriaLabel: i18n.formatMessage(commonMessages.close) }} />
    {creation.element}
    <UpdateDialog />
    <PluginIssuesNotice entries={snapshot?.plugins} onOpen={() => { void navigate({ kind: "plugins", tab: "local" }); }} />
    <ApplicationCommands open={commandsOpen} onOpenChange={setCommandsOpen} session={commandSession} ready={commandSession !== null && writable} returnFocus={commandFocus}
      sessions={{ sessions: snapshot?.sessions ?? [], selectedId: view.kind === "conversation" ? view.sessionId : null, ready, open: openSession }} />
  </RendererSettingsNavigationProvider></FolderServicesProvider></WebAccessProvider></UpdatesProvider></RendererCatalogProvider></WorkbenchStoreContext.Provider>;
}
