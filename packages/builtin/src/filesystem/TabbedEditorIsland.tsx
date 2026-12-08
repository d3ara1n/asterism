import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import {
  IslandPanel, RendererIslandPanelProvider, RendererIslandProvider,
  useI18n, useRendererEvents, useRendererIsland,
  type RendererIsland, type RendererIslandNavigation, type RendererIslandPanelProps,
} from "@asterism-app/sdk/renderer";
import { ResourcePresenceChanged } from "@asterism-app/sdk/contracts";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@asterism-app/ui/ui/alert-dialog";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { useTravellingIndicator } from "@asterism-app/ui/travelling-indicator";
import { formsMessages } from "@asterism-app/ui/messages/forms";
import { cn } from "@asterism-app/ui/utils";
import { FileText, GitCompare, PanelRightOpen, X } from "lucide-react";
import { editorMessages as messages } from "../messages/editor";
import {
  closeEditorTab, editorTabLabels, openEditorTab, removeResourceEditorTabs,
  standaloneEditorIslandKey, tabbedEditorIslandKey,
  type EditorTab, type EditorTabRequest, type TabbedEditorState,
} from "./tabbed-editor-model";

const DirectoryFile = lazy(() => import("./DirectoryFile"));
const DirectoryDiff = lazy(() => import("./DirectoryDiff"));

interface TabChrome {
  readonly title: string;
  readonly description?: string;
  readonly source?: ReactNode;
  readonly action?: ReactNode;
  readonly toolbar?: ReactNode;
  readonly dirty?: boolean;
  readonly layout?: "padded" | "fill";
}

class TabChromeStore {
  private readonly entries = new Map<string, TabChrome>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  set(id: string, chrome: TabChrome) {
    this.entries.set(id, chrome);
    this.version++;
    for (const listener of this.listeners) listener();
  }

  delete(id: string) {
    if (!this.entries.delete(id)) return;
    this.version++;
    for (const listener of this.listeners) listener();
  }

  get(id: string | null): TabChrome | undefined {
    return id ? this.entries.get(id) : undefined;
  }

  isDirty(id: string): boolean {
    return this.entries.get(id)?.dirty === true;
  }

  hasAnyDirty(ids: readonly string[]): boolean {
    return ids.some(id => this.entries.get(id)?.dirty === true);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;
}

export function openStandaloneDirectoryItem(island: RendererIsland, request: EditorTabRequest, origin?: HTMLElement | null): Promise<boolean> {
  const key = standaloneEditorIslandKey(request);
  if (request.kind === "file") {
    return island.open({
      key, label: request.path, size: "content", origin,
      render: navigation => <Suspense fallback={<IslandPanel title={request.path}><Spinner /></IslandPanel>}>
        <DirectoryFile key={request.path} resource={request.resource} path={request.path}
          navigation={navigation?.target as typeof request.navigation} />
      </Suspense>,
    }, { navigation: request.navigation });
  }
  return island.open({
    key, label: request.path, size: "content", origin,
    render: navigation => <Suspense fallback={<IslandPanel title={request.path}><Spinner /></IslandPanel>}>
      <DirectoryDiff resource={request.resource} path={request.path} store={request.store}
        initialScope={(navigation?.target as typeof request.scope) ?? request.scope} />
    </Suspense>,
  }, { navigation: request.scope });
}

export function openTabbedDirectoryItem(island: RendererIsland, request: EditorTabRequest, origin?: HTMLElement | null): Promise<boolean> {
  // If this exact file or diff is already open in a standalone side-by-side island, focus it instead of duplicating.
  const standaloneKey = standaloneEditorIslandKey(request);
  if (island.has(standaloneKey)) return openStandaloneDirectoryItem(island, request, origin);
  return island.open({
    key: tabbedEditorIslandKey(request.resource.sessionId),
    label: request.path,
    size: "content",
    origin,
    render: navigation => <TabbedEditorIsland initialRequest={request} navigation={navigation} openerIsland={island} />,
  }, { navigation: request });
}

function isTabRequest(value: unknown): value is EditorTabRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EditorTabRequest>;
  return (candidate.kind === "file" || candidate.kind === "diff")
    && typeof candidate.path === "string"
    && !!candidate.resource;
}

/** Keeps an individual file or diff view mounted inside the tabbed shell without rendering a second host IslandPanel. */
const TabPane = memo(function TabPane({ tab, active, chromeStore, onCloseSelf }: {
  tab: EditorTab;
  active: boolean;
  chromeStore: TabChromeStore;
  onCloseSelf(id: string): void;
}) {
  const hostIsland = useRendererIsland();
  const scopedIsland = useMemo<RendererIsland>(() => ({
    ...hostIsland,
    close: async () => { onCloseSelf(tab.id); return true; },
  }), [hostIsland, onCloseSelf, tab.id]);

  const PanelAdapter = useMemo(() => {
    return function TabPanelAdapter({ title, description, source, action, toolbar, dirty, layout = "padded", children }: RendererIslandPanelProps) {
      useLayoutEffect(() => {
        chromeStore.set(tab.id, { title, description, source, action, toolbar, dirty, layout });
      });
      if (layout === "fill") return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
      return <ScrollArea className="min-h-0 flex-1 basis-0" contentClassName="island-panel-content">{children}</ScrollArea>;
    };
  }, [chromeStore, tab.id]);

  useEffect(() => () => chromeStore.delete(tab.id), [chromeStore, tab.id]);

  return <div role="tabpanel" hidden={!active} className={cn("min-h-0 flex-1 flex-col", active ? "flex" : "hidden")}>
    <RendererIslandProvider value={scopedIsland}>
      <RendererIslandPanelProvider value={PanelAdapter}>
        <Suspense fallback={<IslandPanel title={tab.path}><Spinner /></IslandPanel>}>
          {tab.kind === "file"
            ? <DirectoryFile resource={tab.resource} path={tab.path} navigation={tab.navigation} />
            : <DirectoryDiff resource={tab.resource} path={tab.path} store={tab.store} initialScope={tab.scope} />}
        </Suspense>
      </RendererIslandPanelProvider>
    </RendererIslandProvider>
  </div>;
});

const activeEditorTab = (root: HTMLElement) =>
  root.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.closest<HTMLElement>("[data-slot=editor-tab]") ?? null;

/** Width of the edge fade that marks tabs scrolled out of view, also kept clear when revealing the active tab. */
const edgeFade = 24;

/** Fades the strip edges that hide scrolled tabs and lets a vertical wheel scroll the strip horizontally. */
function useHorizontalStrip(list: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const resize = new ResizeObserver(update);
    function update() {
      for (const child of element!.children) resize.observe(child);
      const start = element!.scrollLeft > 1;
      const end = element!.scrollLeft + element!.clientWidth < element!.scrollWidth - 1;
      element!.style.maskImage = start || end
        ? `linear-gradient(to right, ${start ? "transparent" : "#000"}, #000 ${edgeFade}px, #000 calc(100% - ${edgeFade}px), ${end ? "transparent" : "#000"})`
        : "";
    }
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || element.scrollWidth <= element.clientWidth) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    };
    update();
    resize.observe(element);
    const mutation = new MutationObserver(update);
    mutation.observe(element, { childList: true });
    element.addEventListener("scroll", update, { passive: true });
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect(); mutation.disconnect();
      element.removeEventListener("scroll", update);
      element.removeEventListener("wheel", wheel);
    };
  }, [list]);
}

function EditorTabStrip({ tabs, activeId, chromeStore, onActivate, onRequestClose }: {
  tabs: readonly EditorTab[];
  activeId: string | null;
  chromeStore: TabChromeStore;
  onActivate(id: string): void;
  onRequestClose(id: string): void;
}) {
  const i18n = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const labels = useMemo(() => editorTabLabels(tabs), [tabs]);
  useTravellingIndicator(list, true, activeEditorTab);
  useHorizontalStrip(list);

  useLayoutEffect(() => {
    const element = list.current;
    const target = element && activeEditorTab(element);
    if (!element || !target) return;
    const left = target.offsetLeft - edgeFade, right = target.offsetLeft + target.offsetWidth + edgeFade;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (left < element.scrollLeft) element.scrollTo({ left, behavior });
    else if (right > element.scrollLeft + element.clientWidth) element.scrollTo({ left: right - element.clientWidth, behavior });
  }, [activeId, tabs.length]);

  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).getAttribute("role") !== "tab") return;
    const index = tabs.findIndex(tab => tab.id === activeId);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
      : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length
      : event.key === "Home" ? 0
      : event.key === "End" ? tabs.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
    onActivate(tabs[next]!.id);
  };

  return <div ref={list} role="tablist" aria-label={i18n.text(messages.tabsLabel)} onKeyDown={moveSelection}
    className="group/editor-tabs relative isolate -my-1 flex min-w-0 items-center gap-0.5 overflow-x-auto px-3 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    <span aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 -z-10 rounded-md bg-card group-data-[indicator-ready=true]/editor-tabs:transition-[translate,width,height,opacity] group-data-[indicator-ready=true]/editor-tabs:duration-250 group-data-[indicator-ready=true]/editor-tabs:ease-(--ease-out)"
      style={{
        translate: "var(--indicator-x, 0px) var(--indicator-y, 0px)", width: "var(--indicator-width, 0px)", height: "var(--indicator-height, 0px)",
        opacity: "var(--indicator-opacity, 0)", boxShadow: "var(--shadow-sheet)",
      }} />
    {tabs.map(tab => {
      const selected = tab.id === activeId;
      const dirty = chromeStore.isDirty(tab.id);
      const label = labels.get(tab.id) ?? tab.path;
      const Icon = tab.kind === "diff" ? GitCompare : FileText;
      const revealClose = "opacity-0 group-hover/tab:opacity-100 group-has-[:focus-visible]/tab:opacity-100";
      return <div key={tab.id} data-slot="editor-tab"
        className={cn("group/tab relative flex h-7 max-w-48 shrink-0 items-center rounded-md text-xs transition-colors duration-(--motion-fast) ease-(--ease-out)",
          selected ? "text-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")}>
        <TooltipHint content={tab.kind === "diff" ? `${tab.path} · ${i18n.text(messages.tabDiffBadge)}` : tab.path}>
          <button type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1}
            onClick={() => onActivate(tab.id)}
            onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
            onAuxClick={event => { if (event.button === 1) { event.preventDefault(); onRequestClose(tab.id); } }}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pr-1 pl-2 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
            {dirty && <span className="sr-only">{i18n.text(messages.unsaved)}</span>}
          </button>
        </TooltipHint>
        <button type="button" tabIndex={selected ? 0 : -1} aria-label={i18n.formatMessage(messages.closeTab, { name: label })}
          onClick={() => onRequestClose(tab.id)}
          className="relative mr-1.5 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          <X className={cn("size-3 transition-opacity duration-(--motion-fast) ease-(--ease-out)", dirty || !selected ? revealClose : "opacity-100")} />
          {dirty && <span aria-hidden="true"
            className="absolute size-2 rounded-full bg-current transition-opacity duration-(--motion-fast) ease-(--ease-out) group-hover/tab:opacity-0 group-has-[:focus-visible]/tab:opacity-0" />}
        </button>
      </div>;
    })}
  </div>;
}

/**
 * Subscribes to per-tab chrome updates so editor edits refresh the outer titlebar and tab strip without re-rendering panes.
 * Every tab keeps its own chrome mounted under its key and only the active one is displayed, so switching tabs shows each
 * tab's actions in their current state instead of reusing one set of action components across tabs.
 */
function TabbedIslandShell({ tabs, activeId, chromeStore, onActivate, onRequestClose, onPopOut, children }: {
  tabs: readonly EditorTab[];
  activeId: string | null;
  chromeStore: TabChromeStore;
  onActivate(id: string): void;
  onRequestClose(id: string): void;
  onPopOut(tab: EditorTab): void;
  children: ReactNode;
}) {
  const i18n = useI18n();
  useSyncExternalStore(chromeStore.subscribe, chromeStore.getVersion);
  const activeTab = tabs.find(tab => tab.id === activeId) ?? tabs[0] ?? null;
  const activeChrome = chromeStore.get(activeTab?.id ?? null);
  const activeDirty = activeTab ? chromeStore.isDirty(activeTab.id) : false;
  const anyDirty = chromeStore.hasAnyDirty(tabs.map(tab => tab.id));

  const slot = (part: "source" | "action" | "toolbar") => tabs.some(tab => chromeStore.get(tab.id)?.[part])
    ? tabs.map(tab => <span key={tab.id} className={tab.id === activeTab?.id ? "contents" : "hidden"}>{chromeStore.get(tab.id)?.[part]}</span>)
    : null;
  const toolbar = slot("toolbar");

  const popOutButton = activeTab ? <TooltipHint content={i18n.text(activeDirty ? messages.popOutUnsavedHint : messages.popOutTab)}>
    <span className="inline-flex">
      <IconButton label={i18n.text(messages.popOutTab)} disabled={activeDirty}
        onClick={() => onPopOut(activeTab)}>
        <PanelRightOpen />
      </IconButton>
    </span>
  </TooltipHint> : null;

  return <IslandPanel title={activeChrome?.title ?? activeTab?.path ?? ""} source={slot("source")} description={activeChrome?.description}
    dirty={anyDirty} layout="fill"
    toolbar={<>
      <EditorTabStrip tabs={tabs} activeId={activeTab?.id ?? null} chromeStore={chromeStore} onActivate={onActivate} onRequestClose={onRequestClose} />
      {toolbar}
    </>}
    action={<>{slot("action")}{popOutButton}</>}>
    {children}
  </IslandPanel>;
}

export function TabbedEditorIsland({ initialRequest, navigation, openerIsland }: {
  initialRequest: EditorTabRequest;
  navigation?: RendererIslandNavigation;
  openerIsland: RendererIsland;
}) {
  const i18n = useI18n();
  const events = useRendererEvents();
  const island = useRendererIsland();
  const [chromeStore] = useState(() => new TabChromeStore());
  const [state, setState] = useState<TabbedEditorState>(() => openEditorTab({ tabs: [], activeId: null }, initialRequest));
  const [closingTabId, setClosingTabId] = useState<string | null>(null);
  const consumedNav = useRef<RendererIslandNavigation | undefined>(navigation);

  useEffect(() => {
    if (!navigation || navigation === consumedNav.current) return;
    consumedNav.current = navigation;
    if (isTabRequest(navigation.target)) {
      const request = navigation.target;
      setState(current => openEditorTab(current, request));
    }
  }, [navigation]);

  useEffect(() => {
    const subscription = events.subscribe(ResourcePresenceChanged, {}, event => {
      if (!event.data.disappeared.length) return;
      setState(current => removeResourceEditorTabs(current, event.data.sessionId, event.data.disappeared));
    });
    return () => subscription.close();
  }, [events]);

  useEffect(() => {
    if (state.tabs.length === 0) void island.close({ force: true });
  }, [state.tabs.length, island]);

  const forceCloseTab = useCallback((id: string) => {
    setState(current => closeEditorTab(current, id));
  }, []);

  const requestCloseTab = useCallback((id: string) => {
    if (chromeStore.isDirty(id)) setClosingTabId(id);
    else setState(current => closeEditorTab(current, id));
  }, [chromeStore]);

  const handlePopOut = useCallback((tab: EditorTab) => {
    if (chromeStore.isDirty(tab.id)) return;
    // Open through the opener island so the popped-out island is a sibling rather than owned by this tabbed island.
    void openStandaloneDirectoryItem(openerIsland, tab);
    setState(current => closeEditorTab(current, tab.id));
  }, [chromeStore, openerIsland]);

  const closingTab = closingTabId ? state.tabs.find(tab => tab.id === closingTabId) ?? null : null;
  const panes = useMemo(() => state.tabs.map(tab => (
    <TabPane key={tab.id} tab={tab} active={tab.id === state.activeId} chromeStore={chromeStore} onCloseSelf={forceCloseTab} />
  )), [state.tabs, state.activeId, chromeStore, forceCloseTab]);

  return <>
    <TabbedIslandShell tabs={state.tabs} activeId={state.activeId} chromeStore={chromeStore}
      onActivate={id => setState(current => ({ ...current, activeId: id }))}
      onRequestClose={requestCloseTab}
      onPopOut={handlePopOut}>
      {panes}
    </TabbedIslandShell>
    <AlertDialog open={closingTab !== null} onOpenChange={open => { if (!open) setClosingTabId(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{i18n.text(messages.discardTabTitle)}</AlertDialogTitle>
          <AlertDialogDescription>{i18n.formatMessage(messages.discardTabDescription, { name: closingTab?.path ?? "" })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{i18n.text(formsMessages.keepEditing)}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => {
            if (closingTab) forceCloseTab(closingTab.id);
            setClosingTabId(null);
          }}>{i18n.text(messages.discardTabAction)}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
