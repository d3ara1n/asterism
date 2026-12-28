import { useEffect, useMemo, useRef, useState } from "react";
import { useInView } from "motion/react";
import { BadgeCheck, Download, ExternalLink, RefreshCw, Search, Store, X } from "lucide-react";
import { Markdown } from "@asterism-app/ui/markdown";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Button } from "@asterism-app/ui/ui/button";
import { Card } from "@asterism-app/ui/ui/card";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { SearchInput } from "@asterism-app/ui/ui/search-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@asterism-app/ui/ui/select";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import type { Listing } from "@asterism-app/runtime/shared/marketplace";
import { pluginsMessages as msg } from "../../messages/plugins";
import { runtime } from "../../runtime";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { IslandPanel, panelIslandWidth } from "../../shared/weave/IslandPanel";
import { useIsland, useIslandCancel, useIslandOpen } from "../../shared/weave/Weave";
import { filterCatalog, localized, localPackage, official, officialTag, type CatalogFilter, type CatalogTag } from "./catalog";
import { usePluginIslands, usePluginManager } from "./PluginManagement";
import { PluginInitial } from "./parts";
import { usePackageStats } from "./use-package-stats";

function useCatalog(active: boolean) {
  const [plugins, setPlugins] = useState<Listing[] | null>(null);
  const [pending, setPending] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshes, setRefreshes] = useState(0);
  useEffect(() => {
    if (!active) { setRefreshes(0); return; }
    let disposed = false;
    async function load() {
      setPending(true);
      setFailed(false);
      if (!refreshes) {
        const cached = await runtime.marketplace({ type: "cached" });
        if (disposed) return;
        if (cached.ok && cached.kind === "catalog" && cached.plugins) {
          setPlugins(cached.plugins);
          if (cached.fresh) { setPending(false); return; }
        }
      }
      const result = await runtime.marketplace({ type: "refresh" });
      if (disposed) return;
      if (result.ok && result.kind === "catalog") setPlugins(result.plugins);
      else setFailed(true);
      setPending(false);
    }
    void load();
    return () => { disposed = true; };
  }, [active, refreshes]);
  return { plugins, pending, failed, refresh: () => setRefreshes(n => n + 1) };
}

const pageSize = 24;
const initialFilter: CatalogFilter = { query: "", tags: [], newest: false };

function TagButton({ tag, selected, remove, onToggle }: {
  tag: CatalogTag; selected: boolean; remove?: boolean; onToggle(tag: CatalogTag): void;
}) {
  const i18n = useI18n();
  const label = tag === officialTag ? i18n.text(msg.official) : tag;
  return <Button size="xs" className="relative max-w-full" variant={selected ? "selected" : "secondary"}
    aria-label={remove ? i18n.formatMessage(msg.removeTag, { name: label }) : undefined}
    aria-pressed={remove ? undefined : selected} onClick={() => onToggle(tag)}>
    {tag === officialTag && <BadgeCheck aria-hidden />}
    <span className="truncate" translate="no">{label}</span>
    {remove && <X aria-hidden />}
  </Button>;
}

export default function Marketplace({ active }: { active: boolean }) {
  const i18n = useI18n();
  const { plugins, pending, failed, refresh } = useCatalog(active);
  const [filter, setFilter] = useState(initialFilter);
  const [limit, setLimit] = useState(pageSize);
  const results = useMemo(() => filterCatalog(plugins ?? [], filter, i18n.locale), [plugins, filter, i18n.locale]);
  const update = (change: Partial<CatalogFilter>) => {
    setFilter(current => ({ ...current, ...change }));
    setLimit(pageSize);
  };
  const toggleTag = (tag: CatalogTag) => {
    const { tags } = filter;
    update({ tags: tags.includes(tag) ? tags.filter(item => item !== tag) : [...tags, tag] });
  };
  const retry = <Button variant="outline" size="sm" onClick={refresh}>{i18n.text(msg.retry)}</Button>;
  if (!plugins) return <EmptyState className="min-h-72" icon={pending ? <Spinner /> : <Store />}
    label={i18n.text(pending ? commonMessages.loading : msg.marketFailed)} action={!pending && retry} />;

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-48 flex-1"><SearchInput value={filter.query} onChange={query => update({ query })} label={i18n.text(msg.marketSearch)} /></div>
      <Select value={filter.newest ? "newest" : "title"} onValueChange={value => update({ newest: value === "newest" })}>
        <SelectTrigger size="sm" aria-label={i18n.text(msg.sort)}><SelectValue /></SelectTrigger>
        <SelectContent align="end">
          <SelectItem value="title">{i18n.text(msg.byName)}</SelectItem>
          <SelectItem value="newest">{i18n.text(msg.newest)}</SelectItem>
        </SelectContent>
      </Select>
      <IconButton label={i18n.text(msg.refreshCatalog)} disabled={pending} onClick={refresh}>{pending ? <Spinner /> : <RefreshCw />}</IconButton>
    </div>
    {failed && <Alert><AlertDescription>{i18n.text(msg.marketStale)}{retry}</AlertDescription></Alert>}
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="type-caption shrink-0" role="status">{i18n.formatMessage(msg.count, { count: results.length })}</span>
      {filter.tags.map(tag => <TagButton key={tag === officialTag ? "scope" : `keyword:${tag}`} tag={tag} selected remove onToggle={toggleTag} />)}
    </div>
    {results.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-3">
      {results.slice(0, limit).map(plugin => <ListingCard key={plugin.name} plugin={plugin} active={active}
        selectedTags={filter.tags} onToggle={toggleTag} />)}
    </div> : <EmptyState icon={<Search />} label={i18n.text(plugins.length ? msg.noResults : msg.marketEmpty)} />}
    {limit < results.length && <Button className="self-center" variant="outline" onClick={() => setLimit(n => n + pageSize)}>{i18n.text(msg.more)}</Button>}
  </>;
}

function PackageAction({ plugin }: { plugin: Listing }) {
  const manager = usePluginManager();
  const islands = usePluginIslands();
  const i18n = useI18n();
  const local = localPackage(plugin, manager.list);
  if (local) return <Button size="sm" variant="outline" onClick={event => void islands.detail(local, event.currentTarget)}>
    {i18n.text(local.selection ? msg.installed : msg.local)}
  </Button>;
  const install = async (origin: HTMLElement) => {
    if (!await islands.installer({ name: plugin.name }, origin)) return;
    const error = await manager.run({ type: "plugin.npm.preview", spec: `${plugin.name}@latest` });
    if (error) toast.error(i18n.text(error));
  };
  return <Button size="sm" disabled={!manager.loaded || manager.busy || manager.npmPending}
    onClick={event => void install(event.currentTarget)}>{i18n.text(msg.install)}</Button>;
}

function Stats({ name, visible }: { name: string; visible: boolean }) {
  const stats = usePackageStats(name, visible);
  const i18n = useI18n();
  return <div className="type-caption flex min-h-5 flex-wrap items-center gap-x-3 tabular-nums">
    {stats?.latest && <span translate="no">v{stats.latest}</span>}
    {stats?.weekly != null && <span className="inline-flex items-center gap-1"><Download className="size-3.5" aria-hidden />
      {i18n.formatMessage(msg.weekly, { count: i18n.formatNumber(stats.weekly, { notation: "compact" }) })}</span>}
  </div>;
}

function ListingCard({ plugin, active, selectedTags, onToggle }: {
  plugin: Listing; active: boolean; selectedTags: CatalogTag[]; onToggle(tag: CatalogTag): void;
}) {
  const i18n = useI18n();
  const island = useIsland();
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  const title = localized(plugin.title, i18n.locale);
  const key = `marketplace:${plugin.name}`;
  const selected = useIslandOpen(key);
  const open = (origin: HTMLElement) => island.open({ key, label: title, origin, width: panelIslandWidth,
    render: () => <ListingDetail plugin={plugin} /> });
  return <Card ref={ref} className={cn("relative min-w-0 gap-3 rounded-lg bg-card-shell p-4 shadow-none", selected && "border-ring")}>
    <div className="flex items-start gap-3">
      <PluginInitial name={title} className="size-10 rounded-lg bg-card text-lg" />
      <div className="min-w-0 flex-1">
        <h2 className="type-section truncate">
          <button className="max-w-full cursor-pointer truncate text-left hover:text-primary-text after:absolute after:inset-0 after:rounded-lg"
            onClick={event => void open(event.currentTarget)}>{title}</button>
        </h2>
        <p className="type-caption truncate" translate="no">{plugin.author || plugin.name}</p>
      </div>
      <div className="relative"><PackageAction plugin={plugin} /></div>
    </div>
    <p className="type-body line-clamp-3 wrap-anywhere">{localized(plugin.description, i18n.locale)}</p>
    <div className="mt-auto flex flex-wrap items-center gap-1">
      {official(plugin.name) && <TagButton tag={officialTag} selected={selectedTags.includes(officialTag)} onToggle={onToggle} />}
      {plugin.keywords.map(word => <TagButton key={word} tag={word} selected={selectedTags.includes(word)} onToggle={onToggle} />)}
    </div>
    <Stats name={plugin.name} visible={active && visible} />
  </Card>;
}

function ListingDetail({ plugin }: { plugin: Listing }) {
  const i18n = useI18n();
  const island = useIsland();
  useIslandCancel(async () => { await island.close(); });
  const [readme, setReadme] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    void runtime.marketplace({ type: "readme", name: plugin.name }).then(result => {
      if (disposed) return;
      if (result.ok && result.kind === "readme") setReadme(result.readme);
      else setFailed(true);
    });
    return () => { disposed = true; };
  }, [plugin.name]);
  return <IslandPanel title={localized(plugin.title, i18n.locale)} description={plugin.name} action={<PackageAction plugin={plugin} />}>
    <div className="flex flex-col gap-4">
      <div className="surface-group flex flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {official(plugin.name) && <span className="type-label inline-flex items-center gap-1 text-primary-text"><BadgeCheck className="size-4" />{i18n.text(msg.official)}</span>}
          {plugin.author && <span className="type-label">{plugin.author}</span>}
          <Button className="ml-auto" size="xs" variant="ghost" asChild>
            <a href={`https://www.npmjs.com/package/${plugin.name}`} target="_blank" rel="noopener noreferrer">npm<ExternalLink /></a>
          </Button>
        </div>
        <p className="type-body select-text wrap-anywhere">{localized(plugin.description, i18n.locale)}</p>
        <Stats name={plugin.name} visible />
      </div>
      {failed ? <p className="type-caption">{i18n.text(msg.readmeFailed)}</p>
        : readme === undefined ? <Spinner className="mx-auto" />
        : readme ? <div className="min-w-0 select-text"><Markdown document>{readme}</Markdown></div>
        : <p className="type-caption">{i18n.text(msg.noReadme)}</p>}
    </div>
  </IslandPanel>;
}
