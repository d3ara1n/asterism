import { useCallback, useMemo, useState } from "react";
import { ArrowUpCircle, ArrowUpDown, BadgeCheck, Download, History, RefreshCw, Scale, Search, Star, Store, X } from "lucide-react";
import { formatFileSize } from "@asterism-app/ui/format-file-size";
import { StatusBadge } from "@asterism-app/ui/ui/status";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@asterism-app/ui/ui/select";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import { resolveListingIconUrl, type Listing } from "@asterism-app/runtime/shared/marketplace";
import { pluginsMessages as msg } from "../../messages/plugins";
import { useI18n } from "../../shared/i18n";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { IslandPanel } from "../../shared/weave/IslandPanel";
import { useIsland, useIslandCancel, useIslandOpen } from "../../shared/weave/Weave";
import {
  extractPopularKeywords, filterCatalog, localized, localPackage, official, officialTag, packageActions,
  type CatalogFilter, type CatalogSort, type CatalogTag,
} from "./catalog";
import { useMarketplace, usePackageDetail } from "./marketplace-context";
import { marketplaceDetailWidth, NpmPackageDocumentation } from "./MarketplaceDetail";
import { pluginView } from "./model";
import { CopyPackageButton, formatRelativeDate, MetricCell, PluginArtwork, conditions, selectedVersion } from "./parts";
import { usePluginIslands, usePluginManager } from "./PluginManagement";

const pageSize = 24;
const initialFilter: CatalogFilter = { query: "", tags: [], sort: "popular" };
const detailKeyPrefix = "marketplace:";
const detailKey = (name: string) => `${detailKeyPrefix}${name}`;

const sortOptions: { value: CatalogSort; label: typeof msg.sortPopular }[] = [
  { value: "popular", label: msg.sortPopular },
  { value: "stars", label: msg.sortStars },
  { value: "updated", label: msg.sortUpdated },
  { value: "newest", label: msg.newest },
  { value: "title", label: msg.byName },
];

export default function Marketplace() {
  const i18n = useI18n();
  const island = useIsland();
  const { plugins, pending, failed, refresh } = useMarketplace();
  const [filter, setFilter] = useState<CatalogFilter>(initialFilter);
  const [limit, setLimit] = useState(pageSize);

  const popularKeywords = useMemo(() => extractPopularKeywords(plugins ?? [], 10), [plugins]);
  const hasOfficial = useMemo(() => (plugins ?? []).some(plugin => official(plugin.name)), [plugins]);

  const results = useMemo(
    () => filterCatalog(plugins ?? [], filter, i18n.locale),
    [plugins, filter, i18n.locale],
  );

  const update = useCallback((change: Partial<CatalogFilter>) => {
    setFilter(current => ({ ...current, ...change }));
    setLimit(pageSize);
  }, []);

  const toggleTag = useCallback((tag: CatalogTag) => {
    setFilter(current => {
      const tags = (current.tags.includes(tag) ? current.tags.filter(item => item !== tag) : [...current.tags, tag]) as CatalogTag[];
      return { ...current, tags };
    });
    setLimit(pageSize);
  }, []);

  const openListing = useCallback((plugin: Listing, origin: HTMLElement) => {
    const key = detailKey(plugin.name);
    const title = localized(plugin.title, i18n.locale);
    const spec = {
      key,
      label: title,
      origin,
      width: marketplaceDetailWidth,
      render: () => <ListingDetail plugin={plugin} onSelectTag={tag => {
        setFilter(current => current.tags.includes(tag) ? current : { ...current, tags: [...current.tags, tag] as CatalogTag[] });
      }} />,
    };
    // Focus an existing detail island in place; otherwise replace the previous detail island to avoid stacking duplicates.
    if (island.has(key)) void island.open(spec);
    else void island.closeOwned({ force: true }).then(() => island.open(spec));
  }, [island, i18n.locale]);

  const clearFilters = () => update({ query: "", tags: [] });
  const hasFilters = filter.query.trim().length > 0 || filter.tags.length > 0;

  const retry = <Button variant="outline" size="sm" onClick={refresh}>{i18n.text(msg.retry)}</Button>;
  if (!plugins) {
    return <EmptyState className="surface min-h-80 bg-card-shell" icon={pending ? <Spinner /> : <Store />}
      label={i18n.text(pending ? commonMessages.loading : msg.marketFailed)} action={!pending && retry} />;
  }

  // Put active keyword tags first, followed by popular keywords from the catalog.
  const keywordChips = [
    ...filter.tags.filter((tag): tag is string => typeof tag === "string"),
    ...popularKeywords.filter(word => !filter.tags.includes(word)),
  ];
  const officialSelected = filter.tags.includes(officialTag);

  return <div className="flex flex-col gap-4">
    {/* Search, sort and refresh toolbar */}
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-52 flex-1">
          <SearchInput value={filter.query} onChange={query => update({ query })} label={i18n.text(msg.marketSearch)} />
        </div>
        <Select value={filter.sort} onValueChange={value => update({ sort: value as CatalogSort })}>
          <SelectTrigger size="sm" className="w-auto min-w-32 gap-1.5" aria-label={i18n.text(msg.sort)}>
            <ArrowUpDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {sortOptions.map(option => <SelectItem key={option.value} value={option.value}>{i18n.text(option.label)}</SelectItem>)}
          </SelectContent>
        </Select>
        <IconButton label={i18n.text(msg.refreshCatalog)} disabled={pending} onClick={refresh}>
          {pending ? <Spinner /> : <RefreshCw />}
        </IconButton>
      </div>

      {/* Browseable official + keyword filter rail + result count */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="type-caption mr-1 shrink-0 tabular-nums" role="status">
          {i18n.formatMessage(msg.count, { count: results.length })}
        </span>
        {(hasOfficial || officialSelected) && <Button size="xs" variant={officialSelected ? "selected" : "ghost"}
          className={cn("h-6 gap-1 px-2 text-xs font-normal", !officialSelected && "bg-foreground/[0.04] text-muted-foreground hover:text-foreground dark:bg-foreground/[0.06]")}
          aria-pressed={officialSelected} onClick={() => toggleTag(officialTag)}>
          <BadgeCheck className="size-3.5 text-primary-text" aria-hidden="true" />
          <span>{i18n.text(msg.official)}</span>
          {officialSelected && <X className="size-3" aria-hidden="true" />}
        </Button>}
        {keywordChips.map(word => {
          const selected = filter.tags.includes(word);
          return <Button key={word} size="xs" variant={selected ? "selected" : "ghost"}
            className={cn("h-6 px-2 text-xs font-normal", !selected && "bg-foreground/[0.04] text-muted-foreground hover:text-foreground dark:bg-foreground/[0.06]")}
            aria-pressed={selected} onClick={() => toggleTag(word)}>
            <span className="truncate" translate="no">#{word}</span>
            {selected && <X className="size-3" aria-hidden="true" />}
          </Button>;
        })}
        {hasFilters && <Button size="xs" variant="link" className="ml-auto h-6 px-1 text-xs" onClick={clearFilters}>
          {i18n.text(msg.clearFilters)}
        </Button>}
      </div>
    </div>

    {failed && <Alert>
      <AlertDescription className="flex items-center justify-between gap-2">
        <span>{i18n.text(msg.marketStale)}</span>
        {retry}
      </AlertDescription>
    </Alert>}

    {/* Plugin cards grid */}
    {results.length > 0 ? <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-3">
      {results.slice(0, limit).map(plugin => <ListingCard
        key={plugin.name}
        plugin={plugin}
        onOpen={origin => openListing(plugin, origin)}
        onToggleTag={toggleTag}
        selectedTags={filter.tags}
      />)}
    </div> : <EmptyState className="surface min-h-60 bg-card-shell" icon={<Search />}
      label={i18n.text(plugins.length ? msg.noResults : msg.marketEmpty)}
      action={hasFilters ? <Button variant="outline" size="sm" onClick={clearFilters}>{i18n.text(msg.clearFilters)}</Button> : undefined} />}

    {limit < results.length && <Button className="self-center" variant="outline" size="sm" onClick={() => setLimit(n => n + pageSize)}>
      {i18n.text(msg.more)}
    </Button>}
  </div>;
}

function useListingActions(plugin: Listing) {
  const manager = usePluginManager();
  const islands = usePluginIslands();
  const local = localPackage(plugin, manager.list);
  const { canInstallVersion, updateVersion } = packageActions(local, plugin.name, plugin.version);
  const canAct = manager.loaded && !manager.busy && !manager.npmPending;
  const install = (version: string, origin: HTMLElement) => {
    if (canInstallVersion) void islands.preview(plugin.name, version, origin, local?.source);
  };
  return { local, updateVersion, canAct, canInstallVersion, install, islands };
}

function CardAction({ plugin }: { plugin: Listing }) {
  const i18n = useI18n();
  const { local, updateVersion, canAct, install, islands } = useListingActions(plugin);

  if (local && updateVersion) {
    return <Button size="xs" disabled={!canAct}
      onClick={event => install(updateVersion, event.currentTarget)}>
      <ArrowUpCircle data-icon="inline-start" />{i18n.text(msg.updateShort)}
    </Button>;
  }
  if (local) {
    return <Button size="xs" variant="secondary" onClick={event => void islands.detail(local, event.currentTarget)}>
      {i18n.text(local.selection ? msg.installed : msg.local)}
    </Button>;
  }
  return <Button size="xs" variant="outline" disabled={!canAct}
    onClick={event => install(plugin.version ?? "latest", event.currentTarget)}>
    {i18n.text(msg.installShort)}
  </Button>;
}

function ListingCard({
  plugin,
  selectedTags,
  onOpen,
  onToggleTag,
}: {
  plugin: Listing;
  selectedTags: readonly CatalogTag[];
  onOpen(origin: HTMLElement): void;
  onToggleTag(tag: CatalogTag): void;
}) {
  const i18n = useI18n();
  const title = localized(plugin.title, i18n.locale);
  const description = localized(plugin.description, i18n.locale);
  const iconUrl = resolveListingIconUrl(plugin.icon);
  const selected = useIslandOpen(detailKey(plugin.name));
  const isOfficial = official(plugin.name);
  const visibleKeywords = plugin.keywords.slice(0, 3);
  const updatedLabel = formatRelativeDate(i18n, plugin.publishedAt);

  return <article className={cn(
    "group relative flex min-w-0 flex-col rounded-lg border bg-card-shell p-1 transition-colors",
    selected ? "border-ring" : "hover:border-foreground/20",
  )}>
    {/* Inner sheet: follows Asterism's shell + inset surface language */}
    <div className={cn(
      "surface-inset flex min-h-0 flex-1 flex-col gap-3 rounded-inset p-3.5 transition-colors",
      selected && "bg-card",
    )}>
      <div className="flex items-start gap-3">
        <PluginArtwork src={iconUrl} name={title} seed={plugin.id} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="type-section min-w-0 truncate">
              <button type="button"
                className="max-w-full cursor-pointer truncate text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-lg group-hover:text-primary-text"
                onClick={event => onOpen(event.currentTarget)}>
                {title}
              </button>
            </h2>
            {isOfficial && <BadgeCheck className="size-3.5 shrink-0 text-primary-text" aria-label={i18n.text(msg.official)} />}
          </div>
          <p className="type-caption truncate" translate="no">{plugin.author || plugin.name}</p>
        </div>
        <div className="relative z-10 shrink-0"><CardAction plugin={plugin} /></div>
      </div>

      <p className="type-body line-clamp-2 min-h-[2.6rem] text-pretty text-muted-foreground">{description}</p>

      {visibleKeywords.length > 0 && <div className="relative z-10 mt-auto flex flex-wrap items-center gap-1">
        {visibleKeywords.map(word => {
          const active = selectedTags.includes(word);
          return <button key={word} type="button" onClick={() => onToggleTag(word)}
            className={cn(
              "inline-flex h-5 max-w-full cursor-pointer items-center rounded px-1.5 text-[11px] transition-colors",
              active ? "bg-selected text-selected-foreground font-medium"
                : "bg-secondary/70 text-muted-foreground hover:bg-accent hover:text-foreground",
            )}>
            <span className="truncate" translate="no">#{word}</span>
            {active && <X className="size-3" aria-hidden="true" />}
          </button>;
        })}
        {plugin.keywords.length > visibleKeywords.length && <Badge variant="ghost" className="h-5 px-1 text-[11px] font-normal text-muted-foreground">
          +{plugin.keywords.length - visibleKeywords.length}
        </Badge>}
      </div>}
    </div>

    {/* Quiet shell footer for stable, jump-free cached metrics */}
    <div className="type-caption flex min-h-7 items-center gap-x-3 px-2.5 pt-1 pb-0.5 tabular-nums">
      {plugin.version && <span translate="no">v{plugin.version}</span>}
      {plugin.weeklyDownloads != null && <span className="inline-flex items-center gap-1" title={i18n.text(msg.metricDownloads)}>
        <Download className="size-3" aria-hidden="true" />
        {i18n.formatNumber(plugin.weeklyDownloads, { notation: "compact" })}
      </span>}
      {plugin.stars != null && <span className="inline-flex items-center gap-1" title={i18n.text(msg.metricStars)}>
        <Star className="size-3" aria-hidden="true" />
        {i18n.formatNumber(plugin.stars, { notation: "compact" })}
      </span>}
      {updatedLabel && <span className="ml-auto truncate">{updatedLabel}</span>}
    </div>
  </article>;
}

/** Wide Marketplace plugin detail island: rich hero header, metric strip, tabbed README & versions/metadata. */
function ListingDetail({
  plugin: initial,
  onSelectTag,
}: {
  plugin: Listing;
  onSelectTag?: (tag: CatalogTag) => void;
}) {
  const i18n = useI18n();
  const island = useIsland();
  const plugin = useMarketplace().byName.get(initial.name) ?? initial;
  const { local, updateVersion, canAct, canInstallVersion, install, islands } = useListingActions(plugin);
  const { renderers } = usePluginSettingsRegistry();
  useIslandCancel(async () => { await island.close(); });

  const { detail, loading, refreshing, stale, failed, refresh } = usePackageDetail(plugin.name);
  const title = localized(plugin.title, i18n.locale);
  const description = localized(plugin.description, i18n.locale);
  const iconUrl = resolveListingIconUrl(plugin.icon);

  const localView = local ? pluginView(local, renderers) : null;
  const installedVersion = local ? selectedVersion(local) : null;
  const { version: latestVersion, weeklyDownloads, publishedAt, license, stars } = plugin;
  const isOfficial = official(plugin.name);

  const titlebarAction = <div className="flex items-center gap-1.5">
    <IconButton size="icon-sm" label={i18n.text(msg.refreshDetails)} disabled={loading || refreshing} onClick={refresh}>
      {refreshing ? <Spinner /> : <RefreshCw />}
    </IconButton>
    {local && updateVersion ? <>
      <Button size="sm" variant="outline" onClick={event => void islands.detail(local, event.currentTarget)}>
        {i18n.text(msg.manage)}
      </Button>
      <Button size="sm" disabled={!canAct}
        onClick={event => install(updateVersion, event.currentTarget)}>
        <ArrowUpCircle data-icon="inline-start" />
        {i18n.formatMessage(msg.updateTo, { version: updateVersion })}
      </Button>
    </> : local ? <Button size="sm" variant="outline" onClick={event => void islands.detail(local, event.currentTarget)}>
      {i18n.text(msg.manage)}
    </Button> : <Button size="sm" disabled={!canAct}
      onClick={event => install(latestVersion ?? "latest", event.currentTarget)}>
      {latestVersion ? i18n.formatMessage(msg.installExact, { version: latestVersion }) : i18n.text(msg.install)}
    </Button>}
  </div>;

  return <IslandPanel title={title} description={latestVersion ? `v${latestVersion}` : plugin.name} action={titlebarAction}>
    <div className="flex flex-col gap-5">
      {/* Hero section */}
      <section className="flex items-start gap-4">
        <PluginArtwork src={iconUrl} name={title} seed={plugin.id} size="lg" className="size-14 rounded-xl text-xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="type-page min-w-0 truncate">{title}</h1>
            {isOfficial && <Badge variant="secondary" className="gap-1 font-normal text-primary-text">
              <BadgeCheck className="size-3.5" aria-hidden="true" />{i18n.text(msg.official)}
            </Badge>}
            {localView && <StatusBadge tone={conditions[localView.condition].tone}>
              {i18n.text(conditions[localView.condition].label)}
              {installedVersion && ` · v${installedVersion}`}
            </StatusBadge>}
          </div>
          <p className="type-body text-pretty select-text text-muted-foreground">{description}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
            {plugin.author && <span className="type-caption text-foreground">{plugin.author}</span>}
            {plugin.author && <span aria-hidden="true" className="type-caption">·</span>}
            <CopyPackageButton name={plugin.name} />
          </div>
        </div>
      </section>

      {/* Update callout when installed and behind */}
      {local && updateVersion && <div role="status" className="surface-group flex items-center gap-3 px-4 py-2.5">
        <ArrowUpCircle className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
        <p className="type-body min-w-0 flex-1">
          {i18n.formatMessage(msg.updateAvailableBanner, { current: installedVersion ?? "?", latest: updateVersion })}
        </p>
        <Button size="sm" disabled={!canAct}
          onClick={event => install(updateVersion, event.currentTarget)}>
          {i18n.text(msg.updateNow)}
        </Button>
      </div>}

      {/* Metric strip */}
      <div className="surface-group grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <MetricCell
          label={i18n.text(msg.metricVersion)}
          icon={<History />}
          value={latestVersion ? <span translate="no">v{latestVersion}</span> : "—"}
          detail={formatRelativeDate(i18n, publishedAt) ?? undefined}
        />
        <MetricCell
          label={i18n.text(msg.metricDownloads)}
          icon={<Download />}
          value={weeklyDownloads != null ? i18n.formatNumber(weeklyDownloads, { notation: "compact" }) : "—"}
          detail={weeklyDownloads != null ? i18n.text(msg.perWeek) : undefined}
        />
        <MetricCell
          label={i18n.text(msg.metricStars)}
          icon={<Star />}
          value={stars != null ? i18n.formatNumber(stars, { notation: "compact" }) : "—"}
          detail={plugin.links?.repository ? "GitHub" : undefined}
        />
        <MetricCell
          label={i18n.text(msg.license)}
          icon={<Scale />}
          value={license ? <span translate="no">{license}</span> : "—"}
          detail={detail?.latest === latestVersion && detail?.unpackedSize != null ? formatFileSize(i18n, detail.unpackedSize) : undefined}
        />
      </div>

      {/* Tabbed documentation, metadata & versions */}
      <NpmPackageDocumentation
        name={plugin.name}
        detail={detail}
        loading={loading}
        stale={stale}
        failed={failed}
        onRetry={refresh}
        listing={plugin}
        onSelectTag={onSelectTag}
        installDisabled={!canAct}
        onInstallVersion={canInstallVersion ? install : undefined}
      />
    </div>
  </IslandPanel>;
}
