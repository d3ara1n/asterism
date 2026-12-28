import { useState } from "react";
import {
  ArrowUpCircle, BadgeCheck, BookOpen, Bug, Download, ExternalLink,
  FileText, GitBranch, Globe, History, Info, Package, RefreshCw, Scale, Star, Tag,
} from "lucide-react";
import { formatFileSize } from "@asterism-app/ui/format-file-size";
import { Markdown } from "@asterism-app/ui/markdown";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { Skeleton } from "@asterism-app/ui/ui/skeleton";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { StatusBadge } from "@asterism-app/ui/ui/status";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@asterism-app/ui/ui/tabs";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { resolveListingIconUrl, type Listing, type PackageDetail } from "@asterism-app/runtime/shared/marketplace";
import { Section } from "@asterism-app/ui/settings-layout";
import { pluginsMessages as msg } from "../../messages/plugins";
import { useI18n } from "../../shared/i18n";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { toast } from "../../shared/toast";
import { IslandPanel } from "../../shared/weave/IslandPanel";
import type { IslandWidth } from "../../shared/weave/model";
import { useIsland, useIslandCancel } from "../../shared/weave/Weave";
import { availableUpdate, localized, localPackage, official, type CatalogTag } from "./catalog";
import { usePackageDetail } from "./marketplace-context";
import { pluginView } from "./model";
import { CopyPackageButton, formatRelativeDate, MetricCell, PluginArtwork, conditions, selectedVersion } from "./parts";
import { usePluginIslands, usePluginManager } from "./PluginManagement";

export const marketplaceDetailWidth: IslandWidth = { min: 540, grow: 1.4, max: 760 };

function ReadmeSkeleton() {
  return <div className="flex flex-col gap-3 py-2" aria-hidden="true">
    <Skeleton className="h-6 w-2/5" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-11/12" />
    <Skeleton className="h-4 w-4/5" />
    <Skeleton className="mt-3 h-28 w-full rounded-lg" />
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-4 w-5/6" />
  </div>;
}

function ExternalLinkButton({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Button size="xs" variant="outline" className="gap-1.5 font-normal" asChild>
    <a href={href} target="_blank" rel="noopener noreferrer">
      {icon}
      <span>{label}</span>
      <ExternalLink className="size-3 opacity-60" />
    </a>
  </Button>;
}

/** Shared README + metadata + versions body reused by the Marketplace detail island and installed npm detail view. */
export function NpmPackageDocumentation({
  name,
  detail,
  loading,
  stale,
  failed,
  onRetry,
  onInstallVersion,
  canInstallVersion,
  listing,
  onSelectTag,
}: {
  name: string;
  detail: PackageDetail | null;
  loading: boolean;
  stale: boolean;
  failed: boolean;
  onRetry(): void;
  onInstallVersion?: (version: string, origin: HTMLElement) => void;
  canInstallVersion?: boolean;
  listing?: Listing;
  onSelectTag?: (tag: CatalogTag) => void;
}) {
  const i18n = useI18n();
  const [tab, setTab] = useState<"overview" | "details">("overview");
  const links = { ...listing?.links, ...detail?.links };
  const peers = detail && Object.keys(detail.peers).length > 0 ? detail.peers : (listing?.peers ?? {});
  const peerEntries = Object.entries(peers);
  const releases = detail?.releases ?? [];

  return <Tabs value={tab} onValueChange={value => setTab(value as "overview" | "details")} className="gap-4">
    <div className="flex items-center justify-between border-b">
      <TabsList variant="line" className="h-9 p-0">
        <TabsTrigger value="overview" className="px-3"><BookOpen className="size-3.5" />{i18n.text(msg.tabOverview)}</TabsTrigger>
        <TabsTrigger value="details" className="px-3">
          <Info className="size-3.5" />
          {i18n.text(msg.tabDetails)}
          {releases.length > 0 && <span className="type-caption ml-1 tabular-nums">{releases.length}</span>}
        </TabsTrigger>
      </TabsList>
    </div>

    {stale && <Alert>
      <AlertDescription className="flex items-center justify-between gap-2">
        <span>{i18n.text(msg.detailStale)}</span>
        <Button size="xs" variant="outline" onClick={onRetry}>{i18n.text(msg.retry)}</Button>
      </AlertDescription>
    </Alert>}

    <TabsContent value="overview" className="mt-0 flex flex-col gap-5">
      {loading && !detail ? <ReadmeSkeleton />
        : failed && !detail ? <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-3">
            <span>{i18n.text(msg.readmeFailed)}</span>
            <Button size="xs" variant="outline" onClick={onRetry}>{i18n.text(msg.retry)}</Button>
          </AlertDescription>
        </Alert>
        : detail?.readme ? <div className="min-w-0 select-text">
          <Markdown>{detail.readme}</Markdown>
        </div>
        : <div className="surface-group flex flex-col items-center gap-2 px-6 py-10 text-center">
          <FileText className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="type-caption">{i18n.text(msg.noReadme)}</p>
        </div>}
    </TabsContent>

    <TabsContent value="details" className="mt-0 flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <ExternalLinkButton href={`https://www.npmjs.com/package/${name}`} icon={<Package className="size-3.5" />} label="npm" />
        {links.repository && <ExternalLinkButton href={links.repository} icon={<GitBranch className="size-3.5" />} label={i18n.text(msg.linkRepository)} />}
        {links.homepage && <ExternalLinkButton href={links.homepage} icon={<Globe className="size-3.5" />} label={i18n.text(msg.linkHomepage)} />}
        {links.bugs && <ExternalLinkButton href={links.bugs} icon={<Bug className="size-3.5" />} label={i18n.text(msg.linkIssues)} />}
      </div>

      <Section title={i18n.text(msg.packageInfo)}>
        <dl className="surface-group grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-6 gap-y-2.5 px-4 py-3.5 text-sm">
          <dt className="type-label">{i18n.text(msg.packageName)}</dt>
          <dd className="min-w-0 font-mono text-xs select-text wrap-anywhere" translate="no">{name}</dd>
          {listing?.id && <>
            <dt className="type-label">{i18n.text(msg.pluginId)}</dt>
            <dd className="min-w-0 font-mono text-xs select-text wrap-anywhere" translate="no">{listing.id}</dd>
          </>}
          {(detail?.license ?? listing?.license) && <>
            <dt className="type-label">{i18n.text(msg.license)}</dt>
            <dd className="select-text" translate="no">{detail?.license ?? listing?.license}</dd>
          </>}
          {detail?.unpackedSize != null && <>
            <dt className="type-label">{i18n.text(msg.unpackedSize)}</dt>
            <dd className="tabular-nums">
              {formatFileSize(i18n, detail.unpackedSize)}
              {detail.fileCount != null && <span className="type-caption ml-2">({i18n.formatMessage(msg.fileCount, { count: detail.fileCount })})</span>}
            </dd>
          </>}
          {(detail?.publishedAt ?? listing?.publishedAt) && <>
            <dt className="type-label">{i18n.text(msg.lastPublished)}</dt>
            <dd className="tabular-nums">{i18n.formatDate(Date.parse((detail?.publishedAt ?? listing?.publishedAt)!), { dateStyle: "medium" })}</dd>
          </>}
          {listing?.registeredAt && <>
            <dt className="type-label">{i18n.text(msg.registeredAt)}</dt>
            <dd className="tabular-nums">{i18n.formatDate(Date.parse(listing.registeredAt), { dateStyle: "medium" })}</dd>
          </>}
        </dl>
      </Section>

      {listing && listing.keywords.length > 0 && <Section title={i18n.text(msg.keywords)}>
        <div className="flex flex-wrap gap-1.5">
          {listing.keywords.map(word => onSelectTag
            ? <Button key={word} size="xs" variant="secondary" onClick={() => onSelectTag(word)}>
                <Tag className="size-3 opacity-70" /><span translate="no">{word}</span>
              </Button>
            : <Badge key={word} variant="secondary" className="font-normal" translate="no">{word}</Badge>)}
        </div>
      </Section>}

      {peerEntries.length > 0 && <Section title={i18n.text(msg.peerDependencies)} hint={i18n.text(msg.peerDependenciesHint)}>
        <dl className="surface-group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-2 px-4 py-3 text-xs">
          {peerEntries.map(([dep, range]) => <div key={dep} className="contents">
            <dt className="truncate font-mono text-foreground" translate="no">{dep}</dt>
            <dd className="font-mono text-muted-foreground tabular-nums" translate="no">{range}</dd>
          </div>)}
        </dl>
      </Section>}

      {releases.length > 0 && <Section title={i18n.text(msg.versions)}>
        <ul className="surface-group flex flex-col divide-y">
          {releases.map(release => <li key={release.version} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-xs font-medium tabular-nums" translate="no">v{release.version}</span>
                {release.tags.map(tag => <Badge key={tag} variant={tag === "latest" ? "default" : "secondary"} className="h-4 px-1.5 text-[10px] font-normal" translate="no">{tag}</Badge>)}
                {release.deprecated && <Badge variant="destructive" className="h-4 px-1.5 text-[10px] font-normal">{i18n.text(msg.deprecated)}</Badge>}
              </div>
              {release.deprecated && <p className="type-caption text-pretty">{release.deprecated}</p>}
            </div>
            {release.publishedAt && <TooltipHint content={i18n.formatDate(Date.parse(release.publishedAt), { dateStyle: "medium", timeStyle: "short" })}>
              <span className="type-caption shrink-0 tabular-nums">{formatRelativeDate(i18n, release.publishedAt)}</span>
            </TooltipHint>}
            {onInstallVersion && !release.deprecated && <Button size="xs" variant="outline" disabled={!canInstallVersion}
              onClick={event => onInstallVersion(release.version, event.currentTarget)}>
              {i18n.text(msg.installVersion)}
            </Button>}
          </li>)}
        </ul>
      </Section>}
    </TabsContent>
  </Tabs>;
}

/** Wide Marketplace plugin detail island: rich hero header, metric strip, tabbed README & versions/metadata. */
export function ListingDetail({
  plugin,
  onSelectTag,
}: {
  plugin: Listing;
  onSelectTag?: (tag: CatalogTag) => void;
}) {
  const i18n = useI18n();
  const island = useIsland();
  const manager = usePluginManager();
  const islands = usePluginIslands();
  const { renderers } = usePluginSettingsRegistry();
  useIslandCancel(async () => { await island.close(); });

  const { detail, loading, refreshing, stale, failed, refresh } = usePackageDetail(plugin.name);
  const title = localized(plugin.title, i18n.locale);
  const description = localized(plugin.description, i18n.locale);
  const iconUrl = resolveListingIconUrl(plugin.icon);

  const local = localPackage(plugin, manager.list);
  const localView = local ? pluginView(local, renderers) : null;
  const latestVersion = detail?.latest ?? plugin.version ?? null;
  const updateVersion = local ? availableUpdate(local, latestVersion) : null;
  const installedVersion = local ? selectedVersion(local) : null;
  const weeklyDownloads = detail?.weeklyDownloads ?? plugin.weeklyDownloads ?? null;
  const publishedAt = detail?.publishedAt ?? plugin.publishedAt ?? null;
  const license = detail?.license ?? plugin.license ?? null;
  const stars = plugin.stars ?? null;
  const isOfficial = official(plugin.name);

  const canAct = manager.loaded && !manager.busy && !manager.npmPending;

  const startInstall = async (spec: string, origin: HTMLElement, targetSource?: string) => {
    const opened = await islands.installer(
      targetSource ? { source: targetSource, name: plugin.name, spec } : { name: plugin.name, spec },
      origin,
    );
    if (!opened) return;
    const error = await manager.run({
      type: "plugin.npm.preview",
      spec,
      ...(targetSource ? { targetSource } : {}),
    });
    if (error) toast.error(i18n.text(error));
  };

  const titlebarAction = <div className="flex items-center gap-1.5">
    <IconButton size="icon-sm" label={i18n.text(msg.refreshDetails)} disabled={loading || refreshing} onClick={refresh}>
      {refreshing ? <Spinner /> : <RefreshCw />}
    </IconButton>
    {local && updateVersion ? <>
      <Button size="sm" variant="outline" onClick={event => void islands.detail(local, event.currentTarget)}>
        {i18n.text(msg.manage)}
      </Button>
      <Button size="sm" disabled={!canAct}
        onClick={event => void startInstall(`${plugin.name}@${updateVersion}`, event.currentTarget, local.source)}>
        <ArrowUpCircle data-icon="inline-start" />
        {i18n.formatMessage(msg.updateTo, { version: updateVersion })}
      </Button>
    </> : local ? <Button size="sm" variant="outline" onClick={event => void islands.detail(local, event.currentTarget)}>
      {i18n.text(msg.manage)}
    </Button> : <Button size="sm" disabled={!canAct}
      onClick={event => void startInstall(`${plugin.name}@${latestVersion ?? "latest"}`, event.currentTarget)}>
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
          onClick={event => void startInstall(`${plugin.name}@${updateVersion}`, event.currentTarget, local.source)}>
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
          detail={detail?.unpackedSize != null ? formatFileSize(i18n, detail.unpackedSize) : undefined}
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
        canInstallVersion={canAct && (!local || local.origin.kind === "npm")}
        onInstallVersion={(!local || local.origin.kind === "npm")
          ? (version, origin) => void startInstall(`${plugin.name}@${version}`, origin, local?.origin.kind === "npm" ? local.source : undefined)
          : undefined}
      />
    </div>
  </IslandPanel>;
}
