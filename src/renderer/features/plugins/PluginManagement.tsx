import { createContext, Fragment, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useInView } from "motion/react";
import {
  ArrowUpCircle, ChevronDown, FolderOpen, FolderPlus,
  Package, Plus, Puzzle, RefreshCw, RotateCw, Search, ShieldAlert, Trash2, Undo2,
} from "lucide-react";
import { useRendererApplication, useRendererSettings, type PluginSettingsPage } from "@asterism-app/sdk/renderer";
import type { UiMessage, UiText } from "@asterism-app/sdk/contracts";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { ConfirmDialog, FormDialog } from "@asterism-app/ui/ui/action-dialog";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { Checkbox } from "@asterism-app/ui/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@asterism-app/ui/ui/dropdown-menu";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@asterism-app/ui/ui/field";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Input } from "@asterism-app/ui/ui/input";
import { ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { ListRow } from "@asterism-app/ui/ui/list-row";
import { OptimisticSwitch } from "@asterism-app/ui/ui/optimistic-switch";
import { FilterStrip } from "@asterism-app/ui/ui/filter-strip";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { StatusBadge, StatusIcon, StatusText } from "@asterism-app/ui/ui/status";
import { ToggleGroup, ToggleGroupItem } from "@asterism-app/ui/ui/toggle-group";
import { commonMessages } from "@asterism-app/ui/messages/common";
import type { AppSnapshot, Command, NpmOperation, PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { resolveListingIconUrl } from "@asterism-app/runtime/shared/marketplace";
import { errorDisplay } from "../../../shared/error-display";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import { pluginsMessages as messages } from "../../messages/plugins";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { runtime } from "../../runtime";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { host, hostCapabilities } from "../../host";
import { IslandPanel, panelIslandWidth } from "../../shared/weave/IslandPanel";
import { useCloseGuard, useIsland, useIslandCancel, useIslandStrip } from "../../shared/weave/Weave";
import { Row, Section } from "@asterism-app/ui/settings-layout";
import { SurfacePanel } from "@asterism-app/ui/surface-panel";
import { localized, packageActions } from "./catalog";
import { useMarketplace, usePackageDetail } from "./marketplace-context";
import { marketplaceDetailWidth, NpmPackageDocumentation } from "./MarketplaceDetail";
import { backgroundInstall, documentationName, filterCounts, installAction, matchesFilter, matchesQuery, pluginView, type PluginFilter, type PluginView } from "./model";
import { changes, conditions, TechnicalDetails, originLabels, PluginArtwork, pluginDiagnostics, PluginIcon, selectedVersion, useRestart } from "./parts";
import { PluginRegion } from "./scope";

const installLabels = {
  inspecting: messages.inspecting, installing: messages.installing, "awaiting-approval": messages.buildApproval, cancelling: messages.cancelling,
};

/** Package management state shared by the overview and the islands it opens. Each entry presents the failures of the operations it starts. */
function usePlugins(active: boolean) {
  const application = useRendererApplication();
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [readError, setReadError] = useState<UiText | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const execute = useCallback(async (command: Command): Promise<{ snapshot: AppSnapshot | null; error: UiText | null }> => {
    try {
      const result = await runtime.execute(command);
      if (!result.ok) return { snapshot: null, error: errorDisplay(result.error) };
      setSnapshot(result.snapshot);
      return { snapshot: result.snapshot, error: null };
    } catch { return { snapshot: null, error: messages.operationFailed }; }
  }, []);
  const submit = useCallback(async (command: Command) => {
    if (pending.current) return { snapshot: null, error: null };
    pending.current = true; setBusy(true);
    try { return await execute(command); }
    finally { pending.current = false; setBusy(false); }
  }, [execute]);
  const run = useCallback(async (command: Command) => (await submit(command)).error, [submit]);
  // Releasing a candidate must not be skipped when another command is pending.
  const discard = async (operationId: string) => (await execute({ type: "plugin.npm.discard", operationId })).error;
  /** Serializes immediate optimistic writes in order so rapid toggles are not dropped while another write is in flight. */
  const commit = useCallback((command: Command): Promise<UiText | null> => {
    const task = queue.current.then(async () => (await execute(command)).error);
    queue.current = task.catch(() => {});
    return task;
  }, [execute]);
  const read = useCallback(async () => { setReadError(await run({ type: "workspace.read" })); }, [run]);
  const operation = snapshot?.npmOperation ?? null;
  const [seenFailure, setSeenFailure] = useState<string | null>(null);
  const phase = operation?.phase;
  const progress = phase === "inspecting" || phase === "installing" || phase === "cancelling" ? phase : null;
  const npmPending = progress !== null || phase === "awaiting-approval";
  useEffect(() => {
    if (!active || !progress || readError !== null) return;
    let disposed = false;
    const poll = async () => {
      try {
        const result = await runtime.execute({ type: "workspace.read" });
        if (disposed) return;
        if (!result.ok) { setReadError(errorDisplay(result.error)); return; }
        setSnapshot(result.snapshot);
      } catch { if (!disposed) setReadError(messages.operationFailed); }
    };
    const timer = setTimeout(() => { void poll(); }, 350);
    return () => { disposed = true; clearTimeout(timer); };
  }, [active, progress, readError, snapshot]);
  useEffect(() => { if (active) void read(); }, [active, read]);
  const add = async (): Promise<UiText | null> => {
    try {
      const path = await application.pickDirectory();
      return path ? await run({ type: "plugin.add", path }) : null;
    } catch { return messages.operationFailed; }
  };
  return { operation, progress, seenFailure, setSeenFailure, npmPending, list: snapshot?.plugins ?? [], loaded: snapshot !== null,
    restartRequired: snapshot?.restartRequired ?? false, busy, readError, submit, run, discard, commit, read, add };
}
export type PluginManager = ReturnType<typeof usePlugins>;

/** Settings and Plugins share one manager, independently of catalog discovery. */
const PluginsContext = createContext<PluginManager | null>(null);
export function PluginsProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const manager = usePlugins(active);
  return <PluginsContext.Provider value={manager}>{children}</PluginsContext.Provider>;
}
export function usePluginManager(): PluginManager {
  const value = useContext(PluginsContext);
  if (!value) throw new Error("Plugin management requires PluginsProvider.");
  return value;
}

/** Plugin identity survives npm updates that replace the source; packages without a readable ID fall back to their source. */
const entryIdentity = (entry: PluginEntry) => entry.id ?? entry.source;
const detailKey = (identity: string) => `plugins:detail:${identity}`;
interface InstallTarget { name: string; source?: string; listingId?: string }
const installerKey = "plugins:installer";

export function usePluginIslands() {
  const island = useIsland();
  const manager = usePluginManager();
  const marketplace = useMarketplace();
  const i18n = useI18n();
  const installer = (operationId: string, origin: HTMLElement | null) => island.open({
    key: installerKey,
    label: messages.installNpm,
    width: panelIslandWidth,
    origin,
    render: navigation => <NpmInstallerPanel operationId={navigation?.target} />,
  }, { navigation: operationId });
  const review = async (target: InstallTarget, origin: HTMLElement | null) => {
    const result = await manager.submit({ type: "plugin.npm.preview", name: target.name, targetSource: target.source, listingId: target.listingId });
    const id = result.snapshot?.npmOperation?.id;
    if (!id) return { islandId: null, error: result.error ?? messages.operationFailed };
    const opened = await installer(id, origin).catch(() => null);
    if (!opened) return { islandId: null, error: await manager.discard(id) ?? messages.operationFailed };
    return { islandId: opened.id, error: null };
  };
  return {
    island,
    detail: (entry: PluginEntry, origin?: HTMLElement | null) => {
      const identity = entryIdentity(entry);
      const width = documentationName(entry, marketplace.byId) ? marketplaceDetailWidth : panelIslandWidth;
      return island.open({
        key: detailKey(identity),
        label: messages.details,
        width,
        origin,
        render: () => <PluginDetailPanel identity={identity} />,
      });
    },
    installer,
    review,
    preview: async (target: InstallTarget, origin: HTMLElement | null, onResult?: (error: UiText | null) => void) => {
      const { error } = await review(target, origin);
      if (onResult) onResult(error);
      else if (error) toast.error(i18n.text(error));
    },
  };
}

/* ---------- Overview ---------- */

export function PluginFeedback() {
  const i18n = useI18n();
  const manager = usePluginManager();
  const { renderers } = usePluginSettingsRegistry();
  const islands = usePluginIslands();
  const changeCount = manager.list.filter(entry => pluginView(entry, renderers).change).length;
  const operation = manager.operation;
  const strip = useIslandStrip();
  const panelId = useSyncExternalStore(strip.subscribe, () => strip.findByKey(installerKey)?.navigation?.target);
  const background = backgroundInstall(operation, panelId, manager.seenFailure);
  const failed = background === "failed";
  return <>
    {manager.restartRequired && <RestartBanner count={changeCount} />}
    {manager.readError && <Alert variant="destructive"><AlertDescription className="flex items-center justify-between gap-2">{i18n.text(manager.readError)}
      <Button variant="outline" size="sm" disabled={manager.busy} onClick={() => { void manager.read(); }}><RefreshCw />{i18n.text(messages.retry)}</Button>
    </AlertDescription></Alert>}
    {operation && background && <div className="surface bg-card-shell p-1">
      <ItemGroup className="surface-inset rounded-inset">
        <ListRow opens fullTitle={operation.name} media={<StatusIcon tone={failed ? "error" : background === "awaiting-approval" ? "warning" : "progress"} className="size-4" />}
          title={<span className="block truncate font-mono" translate="no">{operation.name}</span>}
          description={i18n.text(failed ? operation.preview ? messages.installFailed : messages.lookupFailed : installLabels[background])}
          actions={failed && <Button variant="ghost" size="xs" onClick={() => manager.setSeenFailure(operation.id)}>{i18n.text(commonMessages.close)}</Button>}
          onOpen={origin => { void islands.installer(operation.id, origin); }} />
      </ItemGroup>
    </div>}
  </>;
}

/** Framed surface panel matching Dashboard panels so LocalPlugins sits consistently on the window material. */
function PluginListSurface({ title, icon, count, children }: { title: string; icon: ReactNode; count: number; children: ReactNode }) {
  return <SurfacePanel title={title} icon={icon} count={count}>
    <ItemGroup>{children}</ItemGroup>
  </SurfacePanel>;
}

export function LocalPlugins() {
  const i18n = useI18n();
  const manager = usePluginManager();
  const marketplace = useMarketplace();
  const { renderers } = usePluginSettingsRegistry();
  const islands = usePluginIslands();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PluginFilter>("all");
  const [error, setError] = useState<UiText | null>(null);
  const act = async (command: Command) => setError(await manager.run(command));
  const toggle = async (source: string, enabled: boolean) => setError(await manager.commit({ type: "plugin.enable", source, enabled }));
  const views = manager.list.map(entry => pluginView(entry, renderers));
  const counts = filterCounts(views);
  const visible = views.filter(view => matchesFilter(view, filter) && matchesQuery(view, query, value => i18n.text(value)));
  const installed = visible.filter(view => view.installed), included = visible.filter(view => !view.installed);
  const filters: { value: PluginFilter; label: UiMessage; count?: number }[] = [
    { value: "all", label: messages.filterAll, count: views.length },
    { value: "enabled", label: messages.filterEnabled, count: counts.enabled },
    { value: "disabled", label: messages.filterDisabled, count: counts.disabled },
    { value: "issues", label: messages.filterIssues, count: counts.issues },
  ];

  const row = (view: PluginView) => {
    const name = view.entry.origin.kind === "npm" ? view.entry.origin.name : null;
    const { updateVersion } = packageActions(view.entry, name, name ? marketplace.byName.get(name)?.version : null);
    return <PluginRow
      key={view.entry.source}
      view={view}
      updateVersion={updateVersion}
      selected={islands.island.has(detailKey(entryIdentity(view.entry)))}
      onOpen={origin => { void islands.detail(view.entry, origin); }}
      onUpdate={name && updateVersion ? origin => { void islands.preview({ name, source: view.entry.source }, origin, setError); } : undefined}
      onAct={act}
      onToggle={toggle}
    />;
  };

  return <div className="flex flex-col gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <FilterStrip className="min-w-52 flex-1" value={query} onChange={setQuery} label={i18n.text(messages.search)} />
      <ToggleGroup type="single" variant="segmented" size="sm" aria-label={i18n.text(messages.filter)} value={filter}
        onValueChange={value => { if (value) setFilter(value as PluginFilter); }}>
        {filters.map(item => <ToggleGroupItem key={item.value} value={item.value} className="gap-1.5 px-2.5">
          {item.value === "issues" && item.count ? <StatusIcon tone="error" className="size-3.5" /> : null}
          {i18n.text(item.label)}
          {item.count !== undefined && <span className="tabular-nums text-muted-foreground">{item.count}</span>}
        </ToggleGroupItem>)}
      </ToggleGroup>
      <AddPluginMenu onError={setError} />
    </div>
    {error && <Alert variant="destructive"><AlertDescription className="select-text wrap-anywhere">{i18n.text(error)}</AlertDescription></Alert>}
    {!manager.loaded ? !manager.readError && <EmptyState className="surface min-h-60 bg-card-shell" icon={<Spinner />} label={i18n.text(commonMessages.loading)} />
      : !views.length ? <EmptyState className="surface min-h-60 bg-card-shell" icon={<Puzzle />} label={i18n.text(messages.empty)} />
      : !visible.length ? <EmptyState className="surface min-h-60 bg-card-shell" icon={<Search />} label={i18n.text(messages.noResults)} />
      : <div className="flex flex-col gap-4">
        {installed.length > 0 && <PluginListSurface title={i18n.text(messages.installed)} icon={<Package />} count={installed.length}>
          {installed.map((view, index) => <Fragment key={view.entry.source}>{index > 0 && <ItemSeparator />}{row(view)}</Fragment>)}
        </PluginListSurface>}
        {included.length > 0 && <PluginListSurface title={i18n.text(messages.includedGroup)} icon={<Puzzle />} count={included.length}>
          {included.map((view, index) => <Fragment key={view.entry.source}>{index > 0 && <ItemSeparator />}{row(view)}</Fragment>)}
        </PluginListSurface>}
      </div>}
  </div>;
}

function RestartBanner({ count }: { count: number }) {
  const i18n = useI18n();
  const { restart, restarting } = useRestart();
  return <div role="status" className="surface flex flex-wrap items-center gap-3 bg-card-shell py-2.5 pr-2.5 pl-4">
    <RotateCw className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
    <p className="type-body min-w-0 flex-1">{count ? i18n.formatMessage(messages.pendingChanges, { count }) : i18n.text(messages.restartHint)}</p>
    {hostCapabilities.restart && <StatefulButton size="sm" busy={restarting} onClick={restart}>{i18n.text(messages.restartNow)}</StatefulButton>}
  </div>;
}

function AddPluginMenu({ onError }: { onError(error: UiText | null): void }) {
  const i18n = useI18n();
  const manager = usePluginManager();
  const trigger = useRef<HTMLButtonElement>(null);
  const { npmPending } = manager;
  const islands = usePluginIslands();
  const [adding, setAdding] = useState(false);
  const strip = useIslandStrip();
  const reviewOnClose = useRef<string | null>(null);
  const [name, setName] = useState("");
  const id = useId();
  const option = (title: UiMessage, hint: UiMessage) => <span className="flex min-w-0 flex-col">
    <span>{i18n.text(title)}</span><span className="type-caption">{i18n.text(hint)}</span>
  </span>;
  return <>
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} size="sm" disabled={manager.busy}><Plus />{i18n.text(messages.add)}<ChevronDown className="opacity-60" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem disabled={npmPending} onSelect={() => { setName(""); setAdding(true); }}><Package />{option(messages.addNpm, messages.addNpmHint)}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { void manager.add().then(onError); }}><FolderPlus />{option(messages.addDirectory, messages.addDirectoryHint)}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <FormDialog open={adding} size="compact" title={messages.installNpm} action={messages.inspectPackage}
      disabled={!name.trim() || npmPending || manager.busy} onClose={() => setAdding(false)}
      onRestoreFocus={() => {
        if (reviewOnClose.current) strip.focus(reviewOnClose.current);
        else trigger.current?.focus({ preventScroll: true });
        reviewOnClose.current = null;
      }}
      onSubmit={async () => {
        const selected = manager.list.find(item => item.selection && item.origin.kind === "npm" && item.origin.name === name.trim());
        const { islandId, error } = await islands.review({ name: name.trim(), source: selected?.source }, trigger.current);
        reviewOnClose.current = islandId;
        return error ?? true;
      }}>
      <Field>
        <FieldLabel htmlFor={id}>{i18n.text(messages.packageSpec)}</FieldLabel>
        <Input id={id} autoFocus value={name} placeholder="@publisher/plugin" spellCheck={false} autoComplete="off"
          className="font-mono" translate="no" onChange={event => setName(event.target.value)} />
        <FieldDescription>{i18n.text(messages.packageSpecHint)}</FieldDescription>
      </Field>
    </FormDialog>
  </>;
}

function ChangeBadge({ change }: { change: NonNullable<PluginView["change"]> }) {
  const i18n = useI18n();
  return <Badge variant="secondary" className="font-normal"><RotateCw />{i18n.text(changes[change])}</Badge>;
}

/** Issues outrank pending changes and available updates in the row; the detail island shows all of them. */
function PluginRow({ view, updateVersion, selected, onOpen, onUpdate, onAct, onToggle }: {
  view: PluginView;
  updateVersion: string | null;
  selected: boolean;
  onOpen(origin: HTMLElement): void;
  onUpdate?(origin: HTMLElement): void;
  onAct(command: Command): Promise<void>;
  onToggle(source: string, enabled: boolean): Promise<void>;
}) {
  const i18n = useI18n();
  const manager = usePluginManager();
  const { entry } = view;
  const name = i18n.text(pluginName(entry));
  const condition = conditions[view.condition];
  const version = selectedVersion(entry);
  const restore = () => { void onAct({ type: "plugin.restore", source: entry.source }); };

  const trailing = view.issue
    ? entry.metadataError && condition.tone !== "error" && condition.tone !== "warning"
      ? <StatusBadge tone="warning">{i18n.text(messages.metadataIssue)}</StatusBadge>
      : <StatusBadge tone={condition.tone}>{i18n.text(condition.label)}</StatusBadge>
    : view.change
      ? <ChangeBadge change={view.change} />
      : updateVersion
        ? <Badge variant="secondary" className="gap-1 font-normal text-primary-text">
            <ArrowUpCircle className="size-3" aria-hidden="true" />
            <span translate="no">v{updateVersion}</span>
          </Badge>
        : null;

  return <ListRow opens fullTitle={name} selected={selected} inactive={view.installed && !entry.selection?.enabled} onOpen={onOpen}
    media={<PluginIcon entry={entry} />}
    title={<span className="block truncate">{name}</span>}
    description={entry.metadata.description ? i18n.text(entry.metadata.description) : <span className="font-mono text-xs" translate="no">{entry.id ?? entry.source}</span>}
    details={[version ? `v${version}` : null, entry.metadata.author, i18n.text(originLabels[entry.origin.kind])].filter(Boolean).join(" · ")}
    trailing={trailing}
    actions={<div className="flex items-center gap-2">
      {updateVersion && onUpdate && !view.change && <Button variant="outline" size="xs" disabled={manager.busy || manager.npmPending}
        onClick={event => onUpdate(event.currentTarget)}>
        {i18n.text(messages.updateShort)}
      </Button>}
      {entry.selection
        ? <OptimisticSwitch checked={entry.selection.enabled} aria-label={i18n.formatMessage(messages.enablePlugin, { plugin_name: name })}
          onCommit={enabled => onToggle(entry.source, enabled)} />
        : view.installed
          ? <Button variant="ghost" size="sm" disabled={manager.busy} aria-label={i18n.formatMessage(messages.undoRemoveLabel, { plugin_name: name })} onClick={restore}>
            <Undo2 data-icon="inline-start" />{i18n.text(messages.undoRemove)}
          </Button>
          : <Button variant="outline" size="sm" disabled={manager.busy} onClick={restore}><Plus data-icon="inline-start" />{i18n.text(messages.addBundled)}</Button>}
    </div>} />;
}

/* ---------- Detail island ---------- */

function PluginDetailPanel({ identity }: { identity: string }) {
  const i18n = useI18n();
  const manager = usePluginManager();
  const marketplace = useMarketplace();
  const settings = useRendererSettings();
  const { renderers, pages } = usePluginSettingsRegistry();
  const islands = usePluginIslands();
  const [error, setError] = useState<UiText | null>(null);
  const [removing, setRemoving] = useState(false);
  useIslandCancel(async () => { await islands.island.close(); });
  const entry = manager.list.find(item => entryIdentity(item) === identity);

  const npmName = entry?.origin.kind === "npm" ? entry.origin.name : null;
  const catalogListing = npmName ? marketplace.byName.get(npmName) : entry?.id ? marketplace.byId.get(entry.id) : undefined;
  const docsName = documentationName(entry, marketplace.byId);
  const npmDetail = usePackageDetail(docsName);

  if (!entry) return <IslandPanel title={i18n.text(messages.details)}>
    <p className="type-caption" role="status">{i18n.text(messages.gone)}</p>
  </IslandPanel>;

  const view = pluginView(entry, renderers);
  const name = i18n.text(pluginName(entry));
  const condition = conditions[view.condition];
  const diagnostics = pluginDiagnostics(view, renderers, i18n);
  const ownPages = entry.id ? [...pages].filter(([, page]) => page.pluginId === entry.id) : [];
  const version = selectedVersion(entry);
  const running = entry.startup?.status === "loaded" && entry.startup.version !== version ? entry.startup.version : null;
  const latestVersion = catalogListing?.version ?? npmDetail.detail?.latest;
  const { updateVersion, canInstall } = packageActions(entry, npmName, latestVersion);
  const { npmPending } = manager;
  const act = async (command: Command) => setError(await manager.run(command));
  const toggle = async (enabled: boolean) => setError(await manager.commit({ type: "plugin.enable", source: entry.source, enabled }));

  const openUpdate = (origin: HTMLElement) => {
    if (npmName && canInstall) void islands.preview({ name: npmName, source: entry.source }, origin, setError);
  };
  const reveal = (path: string) => host.showLocalFile(path, true)
    .then(failure => { if (failure) toast.error(failure); }, () => { toast.error(i18n.text(messages.operationFailed)); });
  const removeHint = entry.origin.kind === "bundled" ? messages.removeBundledHint : entry.origin.kind === "npm" ? messages.removeNpmHint : messages.removeHint;

  const iconSrc = entry.metadata.icon ?? resolveListingIconUrl(catalogListing?.icon);

  const stage = entry.startup?.diagnostic?.stage;
  const frontend = entry.id ? renderers.get(entry.id) : undefined;
  const dependency = stage === "dependency" || frontend?.diagnostics.some(item => item.stage === "dependency");
  const issueHint = () => {
    if (stage === "storage") return messages.storageHint;
    if (dependency) return messages.dependencyHint;
    switch (view.condition) {
      case "interfaceFailed": return frontend?.diagnostics.some(item => item.stage === "style") ? messages.stylesheetHint : messages.frontendFailedHint;
      case "interfacePartial": return messages.partialHint;
      case "invalid": return messages.invalidHint;
      case "failed": return messages.backendHint;
      default: return messages.metadataHint;
    }
  };
  const showRepair = view.issue && !dependency && stage !== "storage" && !updateVersion && !view.change;
  const reinstall = canInstall && <Button variant="outline" size="sm" disabled={manager.busy || npmPending}
    onClick={event => openUpdate(event.currentTarget)}><RotateCw />{i18n.text(messages.reinstall)}</Button>;
  const action = <div className="flex items-center gap-1.5">
    {docsName && <IconButton size="icon-sm" label={i18n.text(messages.refreshDetails)} disabled={npmDetail.loading || npmDetail.refreshing}
      onClick={npmDetail.refresh}>
      {npmDetail.refreshing ? <Spinner /> : <RefreshCw />}
    </IconButton>}
    {updateVersion && <Button size="sm" disabled={manager.busy || npmPending}
      onClick={event => openUpdate(event.currentTarget)}>
      <ArrowUpCircle data-icon="inline-start" />{i18n.text(messages.updateShort)}
    </Button>}
    {entry.selection
      ? <IconButton className="text-destructive" label={i18n.text(messages.remove)} disabled={manager.busy} onClick={() => setRemoving(true)}><Trash2 /></IconButton>
      : <Button size="sm" variant={entry.pending ? "outline" : "default"} disabled={manager.busy} onClick={() => { void act({ type: "plugin.restore", source: entry.source }); }}>
        {entry.pending ? <Undo2 data-icon="inline-start" /> : <Plus data-icon="inline-start" />}{i18n.text(entry.pending ? messages.undoRemove : messages.addBundled)}
      </Button>}
  </div>;

  return <IslandPanel title={name} description={version ? `v${version}` : undefined} action={action}>
    <div className="flex flex-col gap-4">
      <section className="flex items-start gap-4">
        <PluginArtwork src={iconSrc} name={name} seed={entry.id ?? entry.source} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {entry.selection || entry.startup
              ? <StatusBadge tone={condition.tone}>{i18n.text(condition.label)}</StatusBadge>
              : <Badge variant="outline" className="font-normal">{i18n.text(messages.notAdded)}</Badge>}
            {view.change && <ChangeBadge change={view.change} />}
            <Badge variant="outline" className="font-normal">{i18n.text(originLabels[entry.origin.kind])}</Badge>
          </div>
          {entry.metadata.description && <p className="type-body text-pretty select-text text-muted-foreground">{i18n.text(entry.metadata.description)}</p>}
          {entry.metadata.author && <p className="type-caption select-text wrap-anywhere">{entry.metadata.author}</p>}
          {running && <p className="type-caption tabular-nums">{i18n.text(messages.runningVersion)} · <span translate="no">v{running}</span></p>}
          {updateVersion && <p className="type-caption tabular-nums">{i18n.text(messages.metricVersion)} · <span translate="no">v{updateVersion}</span></p>}
          {!entry.selection && <p className="type-caption">{i18n.text(entry.pending ? messages.removedHint : messages.availableHint)}</p>}
        </div>
      </section>

      {view.issue && <Alert variant={condition.tone === "error" ? "destructive" : "default"}>
        <StatusIcon tone={condition.tone === "error" ? "error" : "warning"} />
        <AlertDescription className="min-w-0 gap-2">
          <p>{i18n.text(issueHint())}</p>
          {showRepair && reinstall}
          {diagnostics.length > 0 && <TechnicalDetails text={diagnostics.join("\n")} />}
        </AlertDescription>
      </Alert>}
      {error && <Alert variant="destructive"><AlertDescription className="select-text wrap-anywhere">{i18n.text(error)}</AlertDescription></Alert>}

      {entry.selection && <ItemGroup className="surface-group">
        <Row label={i18n.text(messages.enabled)} hint={i18n.text(messages.enabledHint)}>
          <OptimisticSwitch checked={entry.selection.enabled} aria-label={i18n.formatMessage(messages.enablePlugin, { plugin_name: name })}
            onCommit={toggle} />
        </Row>
      </ItemGroup>}

      {ownPages.length > 0 && <Section title={i18n.text(messages.settingsPages)}>
        <ItemGroup className="surface-group">{ownPages.map(([key, page], index) => <Fragment key={key}>
          {index > 0 && <ItemSeparator />}
          <PageRow page={page} onOpen={() => { settings.open(page.pluginId, page.id); }} />
        </Fragment>)}</ItemGroup>
      </Section>}

      {!npmName && (entry.id || entry.origin.kind === "path") && <dl className="surface-group type-body grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 px-4 py-3">
        {entry.origin.kind === "path" && <>
          <dt className="type-label">{i18n.text(messages.source)}</dt>
          <dd className="flex min-w-0 items-center gap-1.5">
            <span className="type-caption font-mono select-text wrap-anywhere" translate="no">{entry.origin.path}</span>
            {hostCapabilities.showLocalFile && <IconButton size="icon-xs" label={i18n.text(commonMessages.showInFileManager)}
              onClick={() => { if (entry.origin.kind === "path") void reveal(entry.origin.path); }}><FolderOpen /></IconButton>}
          </dd>
        </>}
        {entry.id && <><dt className="type-label">{i18n.text(messages.pluginId)}</dt><dd className="type-caption font-mono select-text wrap-anywhere" translate="no">{entry.id}</dd></>}
      </dl>}

      {docsName && <NpmPackageDocumentation
        name={docsName}
        detail={npmDetail.detail}
        loading={npmDetail.loading}
        stale={npmDetail.stale}
        failed={npmDetail.failed}
        onRetry={npmDetail.refresh}
        listing={catalogListing}
        pluginId={npmName ? entry.id : null}
        packageAction={!showRepair && !updateVersion && reinstall}
      />}
    </div>
    <ConfirmDialog destructive open={removing} title={messages.removeTitle} description={removeHint}
      action={messages.remove} disabled={manager.busy} onClose={() => setRemoving(false)}
      onConfirm={async () => (await manager.run({ type: "plugin.remove", source: entry.source })) ?? true}>
      <p className="type-body">{name}</p>
    </ConfirmDialog>
  </IslandPanel>;
}

function PageRow({ page, onOpen }: { page: PluginSettingsPage; onOpen(): void }) {
  const i18n = useI18n();
  const Icon = page.icon ?? Puzzle;
  return <ListRow opens onOpen={onOpen} media={<Icon className="size-4" aria-hidden="true" />}
    title={i18n.text(page.title)} description={i18n.text(page.summary)} />;
}

/* ---------- npm installer island ---------- */

/** Only an explicit review or reopen navigates this panel. A host read may report another client's operation. */
function NpmInstallerPanel({ operationId }: { operationId: unknown }) {
  const i18n = useI18n();
  const island = useIsland();
  const { operation } = usePluginManager();
  useIslandCancel(async () => { await island.close(); });
  if (!operation || operation.id !== operationId) return <IslandPanel title={i18n.text(messages.installNpm)}>
    <p className="type-caption" role="status">{i18n.text(messages.operationGone)}</p>
  </IslandPanel>;
  return <Installer key={operation.id} operation={operation} />;
}

function Installer({ operation }: { operation: NpmOperation }) {
  const i18n = useI18n();
  const manager = usePluginManager();
  const island = useIsland();
  const { restart, restarting } = useRestart();
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [error, setError] = useState<UiText | null>(null);
  const { id, name, phase, preview } = operation;
  const listing = useMarketplace().byName.get(name);
  const action = installAction(operation, manager.list);
  const selected = manager.list.find(entry => entry.source === operation.targetSource);
  const title = phase === "preview" && action === "reinstall" ? messages.confirmReinstall
    : operation.targetSource ? messages.updateNpm : messages.installNpm;
  const run = async (command: Command) => setError(await manager.run(command));
  const cancel = () => run({ type: "plugin.npm.cancel", operationId: id });
  useCloseGuard(phase === "inspecting" || phase === "preview" ? async () => {
    const failure = await manager.discard(id);
    setError(failure);
    return !failure;
  } : null);
  useEffect(() => {
    island.setMeta({ label: title, description: name });
  }, [island, title, name]);

  const confirm = action === "update" ? messages.confirmUpdate : action === "reinstall" ? messages.confirmReinstall : messages.installShort;
  const header = phase === "preview" && action
    ? <Button size="sm" disabled={manager.busy} onClick={() => { void run({ type: "plugin.npm.install", operationId: id }); }}>{i18n.text(confirm)}</Button>
    : phase === "installing" || phase === "awaiting-approval"
      ? <Button variant="outline" size="sm" disabled={manager.busy} onClick={() => { void cancel(); }}>{i18n.text(messages.cancelInstallation)}</Button>
      : phase === "succeeded" && hostCapabilities.restart
        ? <StatefulButton size="sm" busy={restarting} onClick={restart}>{i18n.text(messages.restartNow)}</StatefulButton>
        : undefined;
  const details = [operation.error, preview?.integrity && `${i18n.text(messages.integrity)}: ${preview.integrity}`, operation.output].filter(Boolean).join("\n\n");
  const display = selected ? i18n.text(pluginName(selected)) : listing ? localized(listing.title, i18n.locale) : name;
  const author = selected?.metadata.author ?? listing?.author;
  return <IslandPanel title={i18n.text(title)} action={header}>
    <div className="flex flex-col gap-4">
      <div className="surface-group flex items-start gap-3 p-4">
        <PluginArtwork src={selected?.metadata.icon ?? resolveListingIconUrl(listing?.icon)} name={display} seed={selected?.id ?? listing?.id ?? name} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="type-section select-text wrap-anywhere">{display}</h3>
          {display !== name && <span className="type-caption font-mono select-text wrap-anywhere" translate="no">{name}</span>}
          {author && <span className="type-caption wrap-anywhere">{author}</span>}
          {preview && <span className="type-body tabular-nums select-text wrap-anywhere" translate="no">
            {phase === "preview" && action === "update" && selected?.origin.kind === "npm" && `v${selected.origin.version} → `}v{preview.version}
          </span>}
        </div>
      </div>
      {phase === "preview" && (action
        ? <div className="flex flex-col gap-2">
            {action === "reinstall" && <p className="type-body">{i18n.text(messages.sameVersion)}</p>}
            <p className="type-caption flex gap-2"><ShieldAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />{i18n.text(messages.npmTrust)}</p>
          </div>
        : <StatusText tone="warning">{i18n.text(messages.gone)}</StatusText>)}
      <div role="status" className="empty:hidden">
        {manager.progress && <StatusText tone="progress">{i18n.text(installLabels[manager.progress])}</StatusText>}
        {phase === "succeeded" && <StatusText tone="success">{i18n.text(messages.installSucceeded)}</StatusText>}
        {phase === "cancelled" && <StatusText tone="neutral">{i18n.text(messages.installCancelled)}</StatusText>}
      </div>
      {phase === "awaiting-approval" && <FieldSet className="gap-3">
        <FieldLegend variant="label" className="flex items-center gap-2"><StatusIcon tone="warning" className="size-4" />{i18n.text(messages.buildApproval)}</FieldLegend>
        <FieldDescription>{i18n.text(messages.buildTrust)}</FieldDescription>
        {operation.blockedBuilds.map(pkg => <FieldLabel key={pkg}>
          <Field orientation="horizontal">
            <Checkbox checked={approved.has(pkg)} disabled={manager.busy} onCheckedChange={checked => setApproved(previous => {
              const next = new Set(previous); if (checked === true) next.add(pkg); else next.delete(pkg); return next;
            })} />
            <span className="min-w-0 font-mono wrap-anywhere" translate="no">{pkg}</span>
          </Field>
        </FieldLabel>)}
        <Button size="sm" className="self-start" disabled={manager.busy || !operation.blockedBuilds.some(pkg => approved.has(pkg))} onClick={() => {
          void run({ type: "plugin.npm.approve", operationId: id, packages: operation.blockedBuilds.filter(pkg => approved.has(pkg)) });
        }}>{i18n.text(messages.approveBuilds)}</Button>
      </FieldSet>}
      {phase === "failed" && <InstallFailure operation={operation} details={details} />}
      {error && <Alert variant="destructive"><AlertDescription className="select-text wrap-anywhere">{i18n.text(error)}</AlertDescription></Alert>}
      {details && phase !== "failed" && <TechnicalDetails text={details} />}
    </div>
  </IslandPanel>;
}

/** An installer can stay mounted outside the viewport while its owner is active. */
function InstallFailure({ operation, details }: { operation: NpmOperation; details: string }) {
  const i18n = useI18n();
  const { setSeenFailure } = usePluginManager();
  const alert = useRef<HTMLDivElement>(null);
  const seen = useInView(alert, { once: true });
  useEffect(() => { if (seen) setSeenFailure(operation.id); }, [seen, operation.id, setSeenFailure]);
  return <Alert ref={alert} variant="destructive">
    <StatusIcon tone="error" />
    <AlertDescription className="min-w-0 gap-2">
      {i18n.text(operation.preview ? messages.installFailed : messages.lookupFailed)}
      {details && <TechnicalDetails text={details} />}
    </AlertDescription>
  </Alert>;
}

/* ---------- Plugin-owned settings pages ---------- */

/** Page communication and opened islands follow the page lifetime; a failed page can be retried independently. */
export function PluginSettingsContent({ pluginId, page, location }: { pluginId: string; page: PluginSettingsPage; location?: string }) {
  const i18n = useI18n();
  const [generation, setGeneration] = useState(0);
  const Body = page.Body;
  return <PluginRegion key={generation} pluginId={pluginId} page fallback={<Alert variant="destructive"><AlertDescription>{i18n.text(messages.pageFailed)}
    <Button variant="outline" size="sm" onClick={() => setGeneration(value => value + 1)}>{i18n.text(messages.retry)}</Button>
  </AlertDescription></Alert>}><Body location={location} /></PluginRegion>;
}
