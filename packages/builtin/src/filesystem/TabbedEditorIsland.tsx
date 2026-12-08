import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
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
import { formsMessages } from "@asterism-app/ui/messages/forms";
import { cn } from "@asterism-app/ui/utils";
import { FileText, GitCompare, PanelRightOpen, X } from "lucide-react";
import { editorMessages as messages } from "../messages/editor";
import {
  closeEditorTab, editorTabId, editorTabLabels, openEditorTab, removeResourceEditorTabs,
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
    render: () => <Suspense fallback={<IslandPanel title={request.path}><Spinner /></IslandPanel>}>
      <DirectoryDiff resource={request.resource} path={request.path} store={request.store} />
    </Suspense>,
  });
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
            : <DirectoryDiff resource={tab.resource} path={tab.path} store={tab.store} />}
        </Suspense>
      </RendererIslandPanelProvider>
    </RendererIslandProvider>
  </div>;
});

/** Subscribes to per-tab chrome updates so editor edits refresh the outer titlebar and tab bar without re-rendering panes. */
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
  const labels = useMemo(() => editorTabLabels(tabs), [tabs]);
  const activeButtonRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId]);

  const title = activeChrome?.title ?? activeTab?.path ?? "";
  const tabBar = <div className="flex min-w-0 flex-col">
    <div role="tablist" aria-label={i18n.text(messages.tabsLabel)}
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto px-1.5 py-1" style={{ scrollbarWidth: "thin" }}>
      {tabs.map(tab => {
        const selected = tab.id === activeTab?.id;
        const dirty = chromeStore.isDirty(tab.id);
        const shortLabel = labels.get(tab.id) ?? tab.path;
        const Icon = tab.kind === "diff" ? GitCompare : FileText;
        return <div key={tab.id} ref={selected ? activeButtonRef : null}
          className={cn("group flex h-7 max-w-52 shrink-0 items-center rounded-md border text-xs transition-colors",
            selected
              ? "border-border bg-card text-foreground shadow-2xs"
              : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground")}>
          <button type="button" role="tab" aria-selected={selected} title={tab.path}
            onClick={() => onActivate(tab.id)}
            onAuxClick={event => {
              if (event.button === 1) { event.preventDefault(); onRequestClose(tab.id); }
            }}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-l-md">
            <Icon className="size-3.5 shrink-0 opacity-75" aria-hidden />
            <span className="truncate">{shortLabel}</span>
            {tab.kind === "diff" && <span className="shrink-0 rounded bg-muted px-1 text-[10px] leading-4 text-muted-foreground">{i18n.text(messages.tabDiffBadge)}</span>}
            {dirty && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label={i18n.text(messages.unsaved)} />}
          </button>
          <button type="button" aria-label={i18n.formatMessage(messages.closeTab, { name: shortLabel })}
            onClick={event => { event.stopPropagation(); onRequestClose(tab.id); }}
            className={cn("mr-1 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "opacity-80" : "opacity-0 group-hover:opacity-80 focus-visible:opacity-100")}>
            <X className="size-3" />
          </button>
        </div>;
      })}
    </div>
    {activeChrome?.toolbar && <div className="border-t">{activeChrome.toolbar}</div>}
  </div>;

  const popOutButton = activeTab ? <TooltipHint content={i18n.text(activeDirty ? messages.popOutUnsavedHint : messages.popOutTab)}>
    <span className="inline-flex">
      <IconButton label={i18n.text(messages.popOutTab)} disabled={activeDirty}
        onClick={() => onPopOut(activeTab)}>
        <PanelRightOpen />
      </IconButton>
    </span>
  </TooltipHint> : null;

  return <IslandPanel title={title} source={activeChrome?.source} description={activeChrome?.description}
    dirty={anyDirty} layout="fill" toolbar={tabBar}
    action={<>{activeChrome?.action}{popOutButton}</>}>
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
