import { DialogSlot } from "@asterism-app/ui/ui/dialog-slot";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { ListRow, ListRowAction } from "@asterism-app/ui/ui/list-row";
import { VirtualList } from "@asterism-app/ui/ui/virtual-list";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuSeparator, ActionMenuTrigger, ActionMenuTarget } from "@asterism-app/ui/ui/action-menu";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { BarChart3, ChevronRight, Folder as FolderIcon, FolderPlus, House, MoreHorizontal, PanelLeftClose, Pencil, Puzzle, Trash2 } from "lucide-react";
import { cn } from "@asterism-app/ui/utils";

import { appMessages } from "../messages/app";
import { pluginsMessages } from "../messages/plugins";
import { dashboardMessages } from "../messages/dashboard";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { useI18n } from "../shared/i18n";
import { folderMessages } from "@asterism-app/runtime/shared/folder-messages";
import type { Folder } from "@asterism-app/runtime/shared/folders";

import type { AppSnapshot, RuntimeStatus } from "@asterism-app/runtime/shared/contracts";
import type { SessionResult } from "@asterism-app/runtime/shared/session";
import { SessionActions } from "./SessionActions";
import { indicatorItem, SelectionIndicator } from "../shared/selection-indicator";
import { SessionGlyph, SessionStatusLabel } from "./SessionStatus";
import { SessionPreviewCard } from "./SessionPreview";
import { SessionPreviewCache } from "./session-preview-cache";
import { sessionIndicator, type ResourceNoticeMark } from "./resource-status";
import { runtime } from "../runtime";
import type { ResourceActivity } from "@asterism-app/sdk/contracts";
import { useFolders } from "../features/folders/context";
import { groupByFolder, type FolderGroup } from "../features/folders/grouping";
import { FolderDot } from "../features/folders/marks";
import { DeleteFolder, FolderDialog } from "../features/folders/FolderDialog";
import { sidebarViews, type SidebarView } from "./sidebar-state";
import { useConfiguration } from "../features/configuration/state";
import { sidebarListRows, type SidebarListRow } from "./sidebar-list";
import type { RegisteredMainView } from "../features/plugins/PluginMainView";
import { formatUpdatedTime } from "./updated-time";
import { useVisibleClock } from "../shared/visible-clock";

export { noFolderGroup } from "./sidebar-list";

const UsagePanel = lazy(() => import("../features/usage/UsagePanel").then(module => ({ default: module.UsagePanel })));

/** One clock for every row's relative time: ticks each minute while the window is visible. */
function useMinuteClock(active: boolean): number {
  return useVisibleClock(60_000, active);
}

type SessionSummary = AppSnapshot["sessions"][number];
type SidebarRow = SidebarListRow<SessionSummary> | { kind: "empty-list" | "loading" | "unavailable" | "retry"; key: string };
type FolderAction = { kind: "edit" | "delete"; folder: Folder; trigger: HTMLButtonElement | null };

const viewLabels = { folders: appMessages.sidebarViewFolders, recent: appMessages.sidebarViewRecent } as const;

/** Application navigation consumes only session summaries; after selecting a session, the application layer explicitly loads the workbench. */
export function Sidebar({ snapshot, status, busy, resourceActivities, resourceNotices, selectedSessionId, renameDisabledSessionId, homeActive, dashboardActive, pluginsActive, onPlugins, mainViews, selectedMainView, onMainView, view, onViewChange, collapsed, onToggleGroup, onHome, onDashboard, onSession, onRename, onArchive, onCompletedChange, onKeepAwakeChange, onTemplateSaved, onHide, onRetry }: {
  snapshot: AppSnapshot | null; status: RuntimeStatus; busy: boolean; selectedSessionId: string | null;
  resourceActivities: readonly ResourceActivity[];
  resourceNotices: readonly ResourceNoticeMark[];
  renameDisabledSessionId: string | null; onRename: (sessionId: string, title: string) => Promise<SessionResult>;
  onArchive: (sessionId: string) => Promise<SessionResult>;
  onTemplateSaved: () => void;
  onCompletedChange: (sessionId: string, completed: boolean) => Promise<void>;
  onKeepAwakeChange: (sessionId: string, keepAwake: boolean) => Promise<void>;
  view: SidebarView; onViewChange: (view: SidebarView) => void;
  /** Collapsed group keys: folder identities or `noFolderGroup`. */
  collapsed: ReadonlySet<string>; onToggleGroup: (key: string) => void;
  homeActive: boolean; dashboardActive: boolean; pluginsActive: boolean; onPlugins: () => void; onHome: () => void; onDashboard: () => void; onSession: (id: string) => void;
  mainViews: readonly RegisteredMainView[]; selectedMainView: string | null; onMainView: (entry: RegisteredMainView) => void;
  onHide: () => void; onRetry: () => void;
}) {
  const i18n = useI18n();
  const { folders, ready } = useFolders();
  const { snapshot: configuration } = useConfiguration(status === "ready");
  const now = useMinuteClock((snapshot?.sessions.length ?? 0) > 0);
  const previewCache = useMemo(() => new SessionPreviewCache(command => runtime.session.execute(command)), []);
  useEffect(() => {
    if (status !== "ready") { previewCache.clear(); return; }
    return runtime.session.onChanged(event => {
      if (event.kind === "session.committed" || event.kind === "session.changed"
        || event.kind === "session.lifecycle" || event.kind === "session.snapshot" || event.kind === "session.catalog") {
        previewCache.invalidate(event.sessionId);
      }
    });
  }, [previewCache, status]);
  const [creating, setCreating] = useState(false);
  const createTrigger = useRef<HTMLButtonElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [folderAction, setFolderAction] = useState<FolderAction | null>(null);
  // Keep the last interacted row mounted while its menu or portaled session dialog owns focus.
  const [focusedRow, setFocusedRow] = useState<string | null>(null);
  const restoreFolderFocus = () => {
    const target = folderAction?.trigger;
    if (target?.isConnected && !target.disabled) target.focus({ preventScroll: true });
    else listHeading.current?.focus({ preventScroll: true });
  };
  const disabled = busy || status !== "ready";
  // Main views and the open session share one selection that travels between them.
  const selection = useId();
  // Without folders both arrangements are the same flat list, so the switch is omitted.
  const grouped = folders.length > 0 && view === "folders";
  const groups = snapshot && grouped ? groupByFolder(folders, snapshot.sessions, session => session.folder_id, i18n.locale) : [];
  const rows: SidebarRow[] = sidebarListRows(snapshot?.sessions ?? [], grouped ? groups : null, collapsed);
  if (snapshot?.sessions.length === 0 && !grouped) rows.push({ kind: "empty-list", key: "empty-list" });
  if (!snapshot && status !== "unavailable") rows.push({ kind: "loading", key: "loading" });
  if (status === "unavailable") rows.push({ kind: "unavailable", key: "unavailable" });
  if (!snapshot && !busy && status !== "unavailable") rows.push({ kind: "retry", key: "retry" });
  const focusedIndex = rows.findIndex(item => item.key === focusedRow);
  // The flat list marks folder membership with the folder's dot once folders exist.
  const marked = folders.length > 0 && !grouped;
  const folderById = new Map(folders.map(folder => [folder.id, folder]));
  const row = (session: SessionSummary) => {
    const activities = resourceActivities.filter(activity => activity.resource.sessionId === session.id);
    const notices = resourceNotices.filter(notice => notice.resource.sessionId === session.id);
    const sessionFolder = session.folder_id !== null ? folderById.get(session.folder_id) : undefined;
    const folder = marked ? sessionFolder : undefined;
    const indicator = sessionIndicator(activities, notices);
    const selected = selectedSessionId === session.id;
    const icon = <SessionGlyph session={session} indicator={indicator} />;
    // Sessions without a folder keep the dot slot so titles align.
    const media = !marked ? icon : <span className="flex items-center gap-1.5">
      {folder ? <FolderDot color={folder.color} /> : <span aria-hidden="true" className="size-2 shrink-0" />}
      {icon}
    </span>;
    return <SessionActions key={session.id} sessionId={session.id} title={session.title} folderId={session.folder_id} disabled={disabled} sleeping={session.sleeping}
      keepAwake={session.keepAwake} onKeepAwakeChange={value => onKeepAwakeChange(session.id, value)}
      completed={session.completed} onCompletedChange={completed => onCompletedChange(session.id, completed)}
      renameDisabled={renameDisabledSessionId === session.id}
      onRename={title => onRename(session.id, title)} onArchive={() => onArchive(session.id)} onTemplateSaved={onTemplateSaved} templates={snapshot?.templates ?? []}>
      {(trigger, menuOpen) => <SessionPreviewCard session={session} folder={sessionFolder}
        activities={activities} notices={notices} now={now} ready={status === "ready"} menuOpen={menuOpen} cache={previewCache}>
        {dismiss => (
          <div className="relative">
            {selected && <SelectionIndicator layoutId={selection} />}
            <ListRow variant="navigation" selected={selected} className="relative bg-transparent"
              disabled={disabled} inactive={session.sleeping} onOpen={() => { dismiss(); onSession(session.id); }}
              buttonProps={{ "aria-current": selected ? "page" : undefined }}
              media={media}
              title={<span className="flex min-w-0 items-center">
                <span className="relative block min-w-0 flex-1 truncate">
                  {session.title}{folder && <span className="sr-only">, {folder.name}</span>}
                  {session.sleeping && <span className="sr-only">, {i18n.text(appMessages.sleeping)}</span>}
                  {!session.sleeping && session.keepAwake && <span className="sr-only">, {i18n.text(appMessages.keepAwake)}</span>}
                  {session.completed && <span className="sr-only">, {i18n.text(appMessages.completed)}</span>}
                  <SessionStatusLabel indicator={indicator} />
                </span>
                {/* The update time, spacing included, yields its place to the row actions whenever they are revealed. */}
                <time dateTime={session.updated_at}
                  className="ms-[calc(--spacing(2)*(1-var(--list-row-action-reveal,0)))] max-w-[calc(5rem*(1-var(--list-row-action-reveal,0)))] shrink-0 overflow-hidden text-xs font-normal text-muted-foreground tabular-nums opacity-[calc(1-var(--list-row-action-reveal,0))] transition-[opacity,max-width,margin]">
                  <span className="sr-only">, </span>{formatUpdatedTime(i18n.locale, Date.parse(session.updated_at), now)}
                </time>
              </span>}
              actions={trigger} />
          </div>
        )}
      </SessionPreviewCard>}
    </SessionActions>;
  };
  return <aside id="app-sidebar" className="app-sidebar" aria-label={i18n.formatMessage(appMessages.appNavigation)}>
    <header className="flex items-center justify-between gap-2 px-2 pb-5 pt-1">
      <span className="flex items-center gap-2 text-sm font-semibold"><span aria-hidden="true" className="shrink-0 text-xl leading-none font-normal">⁂</span>{i18n.formatMessage(appMessages.appName)}</span>
      <IconButton size="icon-xs" label={i18n.formatMessage(appMessages.hideSidebar)} onClick={onHide}><PanelLeftClose /></IconButton>
    </header>
    <nav className={cn("flex flex-col gap-1", mainViews.length > 0 && "max-h-[45%] overflow-y-auto")} aria-label={i18n.formatMessage(appMessages.mainViews)}>
      <span className="relative">{homeActive && <SelectionIndicator layoutId={selection} />}<Button variant="ghost" className={cn("w-full justify-start disabled:opacity-100", indicatorItem(homeActive))} aria-current={homeActive ? "page" : undefined} disabled={homeActive} onClick={onHome}><House />{i18n.formatMessage(commonMessages.home)}</Button></span>
      <span className="relative">{dashboardActive && <SelectionIndicator layoutId={selection} />}<Button variant="ghost" className={cn("w-full justify-start disabled:opacity-100", indicatorItem(dashboardActive))} aria-current={dashboardActive ? "page" : undefined} disabled={dashboardActive} onClick={onDashboard}><BarChart3 />{i18n.formatMessage(dashboardMessages.title)}</Button></span>
      <span className="relative">{pluginsActive && <SelectionIndicator layoutId={selection} />}<Button variant="ghost" className={cn("w-full justify-start disabled:opacity-100", indicatorItem(pluginsActive))} aria-current={pluginsActive ? "page" : undefined} disabled={pluginsActive} onClick={onPlugins}><Puzzle />{i18n.text(pluginsMessages.plugins)}</Button></span>
      {mainViews.map(entry => {
        const selected = selectedMainView === entry.key;
        const Icon = entry.icon ?? Puzzle;
        return <span className="relative" key={entry.key}>
          {selected && <SelectionIndicator layoutId={selection} />}
          <Button variant="ghost" className={cn("w-full justify-start disabled:opacity-100", indicatorItem(selected))}
            aria-current={selected ? "page" : undefined} disabled={selected} onClick={() => onMainView(entry)}>
            <Icon aria-hidden /><span className="truncate">{i18n.text(entry.title)}</span>
          </Button>
        </span>;
      })}
    </nav>
    <section className="mt-6 flex min-h-0 flex-1 flex-col" aria-labelledby="conversation-list-title">
      <div className="mb-1 flex items-center justify-between gap-2 pl-2">
        <h2 ref={listHeading} tabIndex={-1} id="conversation-list-title" className="type-label">{i18n.formatMessage(commonMessages.conversations)}</h2>
        <IconButton ref={createTrigger} size="icon-xs" label={i18n.text(folderMessages.create)} disabled={!ready} onClick={() => setCreating(true)}><FolderPlus /></IconButton>
      </div>
      {folders.length > 0 && <ToggleGroup type="single" variant="segmented" size="sm" className="mb-2 w-full" aria-label={i18n.text(appMessages.sidebarView)}
        value={view} onValueChange={value => { if (value) onViewChange(value as SidebarView); }}>
        {sidebarViews.map(item => <ToggleGroupItem key={item} value={item} className="h-7 flex-1">{i18n.text(viewLabels[item])}</ToggleGroupItem>)}
      </ToggleGroup>}
      <VirtualList data={rows} className="-mx-1" viewportClassName="overflow-x-hidden"
        keepMounted={focusedIndex < 0 ? [] : [focusedIndex]}>
        {(item, index) => <div key={item.key} className={cn("px-1", index === rows.length - 1 && "pb-2")}
          onFocusCapture={() => setFocusedRow(item.key)}>
          {item.kind === "session" && <div className={cn(item.nested && "ml-[15px] border-l pl-1.5")}>{row(item.session)}</div>}
          {item.kind === "group" && <SidebarGroupHeader group={item.group} open={item.open} spaced={index > 0}
            onToggle={() => onToggleGroup(item.groupKey)} onAction={(kind, folder, trigger) => setFolderAction({ kind, folder, trigger })} />}
          {item.kind === "empty-group" && <div className="ml-[15px] border-l pl-1.5"><p className="type-caption px-2 py-1.5">{i18n.text(folderMessages.empty)}</p></div>}
          {item.kind === "empty-list" && <p className="type-caption px-2 py-3">{i18n.formatMessage(appMessages.noConversations)}</p>}
          {item.kind === "loading" && <p role="status" className="type-caption px-2 py-3">{i18n.formatMessage(appMessages.loadingConversations)}</p>}
          {item.kind === "unavailable" && <p role="status" className="type-caption px-2 py-3">{i18n.formatMessage(commonMessages.statusUnavailable)}</p>}
          {item.kind === "retry" && <Button variant="ghost" size="sm" onClick={onRetry}>{i18n.formatMessage(commonMessages.retry)}</Button>}
        </div>}
      </VirtualList>
    </section>
    {status === "ready" && configuration?.showUsage === true && <Suspense fallback={null}>
      <UsagePanel languageModelProviders={configuration.languageModelProviders} />
    </Suspense>}
    <DialogSlot>{folderAction?.kind === "edit" && <FolderDialog folder={folderAction.folder} onClose={() => setFolderAction(null)} onRestoreFocus={restoreFolderFocus} />}</DialogSlot>
    <DialogSlot>{folderAction?.kind === "delete" && <DeleteFolder folder={folderAction.folder} onClose={() => { setFolderAction(null); listHeading.current?.focus({ preventScroll: true }); }} onRestoreFocus={restoreFolderFocus} />}</DialogSlot>
    <DialogSlot>{creating && <FolderDialog onClose={() => setCreating(false)} onRestoreFocus={() => createTrigger.current?.focus({ preventScroll: true })} />}</DialogSlot>
  </aside>;
}

/** Only the header is virtualized here; child rows independently carry the group's guide line. */
function SidebarGroupHeader({ group, open, spaced, onToggle, onAction }: {
  group: FolderGroup<SessionSummary>; open: boolean; spaced: boolean; onToggle: () => void;
  onAction: (kind: FolderAction["kind"], folder: Folder, trigger: HTMLButtonElement | null) => void;
}) {
  const i18n = useI18n();
  const name = group.folder?.name ?? i18n.text(folderMessages.noFolder);
  const header = (actions: ReactNode) => <ListRow variant="navigation" onOpen={onToggle} buttonProps={{ "aria-expanded": open }}
    className={cn("h-8 font-normal [--list-row-x:--spacing(2)] [--list-row-action-inset:--spacing(1)]", !group.folder && "text-muted-foreground")}
    title={<span className="flex items-center gap-2 pr-1">
      <ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform", open && "rotate-90")} />
      {group.folder ? <FolderDot color={group.folder.color} className="mx-0.5" /> : <FolderIcon aria-hidden="true" className="size-3.5 shrink-0" />}
      <span className={cn("min-w-0 flex-1 truncate", group.folder && "font-medium")}>{name}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{group.items.length}</span>
    </span>}
    actions={actions} />;
  return <div className={cn(spaced && "pt-1")}>
    {group.folder ? <FolderGroupActions folder={group.folder} onAction={onAction}>{header}</FolderGroupActions> : header(null)}
  </div>;
}

function FolderGroupActions({ folder, onAction, children }: {
  children: (trigger: ReactNode) => ReactElement;
  folder: Folder; onAction: (kind: FolderAction["kind"], folder: Folder, trigger: HTMLButtonElement | null) => void;
}) {
  const i18n = useI18n();
  const { ready } = useFolders();
  const trigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  return <ActionMenu modal={false} onOpenChange={open => { if (open) openingDialog.current = false; }}>
    <ActionMenuTarget asChild disabled={!ready}>
      <div>{children(<ActionMenuTrigger asChild>
        <ListRowAction ref={trigger} disabled={!ready} aria-label={i18n.formatMessage(folderMessages.actions, { name: folder.name })}>
          <MoreHorizontal />
        </ListRowAction>
      </ActionMenuTrigger>)}</div>
    </ActionMenuTarget>
    <ActionMenuContent align="end" onCloseAutoFocus={event => { if (openingDialog.current) event.preventDefault(); }}>
      <ActionMenuItem onSelect={() => { openingDialog.current = true; onAction("edit", folder, trigger.current); }}><Pencil />{i18n.text(folderMessages.edit)}…</ActionMenuItem>
      <ActionMenuSeparator />
      <ActionMenuItem variant="destructive" onSelect={() => { openingDialog.current = true; onAction("delete", folder, trigger.current); }}><Trash2 />{i18n.text(folderMessages.delete)}…</ActionMenuItem>
    </ActionMenuContent>
  </ActionMenu>;
}
