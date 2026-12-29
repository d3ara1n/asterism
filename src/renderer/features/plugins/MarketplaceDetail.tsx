import { useState } from "react";
import { BookOpen, Bug, ExternalLink, FileText, GitBranch, Globe, Info, Package, Tag } from "lucide-react";
import { formatFileSize } from "@asterism-app/ui/format-file-size";
import { StandardMarkdown } from "@asterism-app/ui/markdown";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Button } from "@asterism-app/ui/ui/button";
import { Skeleton } from "@asterism-app/ui/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@asterism-app/ui/ui/tabs";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import type { Listing, PackageDetail } from "@asterism-app/runtime/shared/marketplace";
import { Section } from "@asterism-app/ui/settings-layout";
import { pluginsMessages as msg } from "../../messages/plugins";
import { useI18n } from "../../shared/i18n";
import type { IslandWidth } from "../../shared/weave/model";
import type { CatalogTag } from "./catalog";
import { formatRelativeDate } from "./parts";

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
  installDisabled,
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
  installDisabled: boolean;
  listing?: Listing;
  onSelectTag?: (tag: CatalogTag) => void;
}) {
  const i18n = useI18n();
  const [tab, setTab] = useState<"overview" | "details">("overview");
  const current = !listing || listing.version === detail?.latest ? detail : null;
  const links = listing?.links ?? current?.links ?? {};
  const peers = current && Object.keys(current.peers).length ? current.peers : listing?.peers ?? {};
  const license = listing?.license ?? current?.license;
  const publishedAt = listing?.publishedAt ?? current?.publishedAt;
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
          <StandardMarkdown>{detail.readme}</StandardMarkdown>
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
          {license && <>
            <dt className="type-label">{i18n.text(msg.license)}</dt>
            <dd className="select-text" translate="no">{license}</dd>
          </>}
          {current?.unpackedSize != null && <>
            <dt className="type-label">{i18n.text(msg.unpackedSize)}</dt>
            <dd className="tabular-nums">
              {formatFileSize(i18n, current.unpackedSize)}
              {current.fileCount != null && <span className="type-caption ml-2">({i18n.formatMessage(msg.fileCount, { count: current.fileCount })})</span>}
            </dd>
          </>}
          {publishedAt && <>
            <dt className="type-label">{i18n.text(msg.lastPublished)}</dt>
            <dd className="tabular-nums">{i18n.formatDate(Date.parse(publishedAt), { dateStyle: "medium" })}</dd>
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
                {release.tags.filter(tag => current || tag !== "latest").map(tag => <Badge key={tag} variant={tag === "latest" ? "default" : "secondary"} className="max-w-full font-normal" translate="no">
                  <span className="truncate">{tag}</span>
                </Badge>)}
                {release.deprecated && <Badge variant="destructive" className="font-normal">{i18n.text(msg.deprecated)}</Badge>}
              </div>
              {release.deprecated && <p className="type-caption text-pretty">{release.deprecated}</p>}
            </div>
            {release.publishedAt && <TooltipHint content={i18n.formatDate(Date.parse(release.publishedAt), { dateStyle: "medium", timeStyle: "short" })}>
              <span className="type-caption shrink-0 tabular-nums">{formatRelativeDate(i18n, release.publishedAt)}</span>
            </TooltipHint>}
            {onInstallVersion && !release.deprecated && <Button size="xs" variant="outline" disabled={installDisabled}
              onClick={event => onInstallVersion(release.version, event.currentTarget)}>
              {i18n.text(msg.installVersion)}
            </Button>}
          </li>)}
        </ul>
      </Section>}
    </TabsContent>
  </Tabs>;
}
