import { useState } from "react";
import { CircleMinus, Sparkles, Wrench, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { applicationBrand } from "@asterism-app/runtime/shared/application";
import type { ReleaseItem, WhatsNew } from "@asterism-app/runtime/shared/whats-new";
import { cn } from "@asterism-app/ui/utils";
import { useI18n } from "../../shared/i18n";
import { updatesMessages as messages } from "../../messages/updates";
import { useUpdates } from "./state";

const icons = { features: Sparkles, improvements: SlidersHorizontal, fixes: Wrench, removals: CircleMinus, upgrade: TriangleAlert };

export function UpdateTitle() {
  const i18n = useI18n();
  const { state } = useUpdates();
  const version = state?.availableVersion;
  if (!version) return i18n.text(messages.title);
  const [core, number] = version.split("-prerelease.");
  return <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
    <span>{applicationBrand.en} {core}</span>
    {number && <span className="type-label">{i18n.formatMessage(messages.prerelease, { number })}</span>}
  </span>;
}

function Cover({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img className="aspect-[9/4] w-full bg-muted object-cover" alt="" src={url}
    onError={() => setFailed(true)} />;
}

function Entry({ item, compact }: { item: ReleaseItem; compact?: boolean }) {
  const locale = useI18n().interfaceLocale === "zh-Hans" ? "zh-Hans" : "en";
  return <div className="min-w-0 space-y-1">
    {item.title && <p className="type-section">{item.title[locale]}</p>}
    <p className={cn(compact && item.title ? "type-caption" : "type-body", item.title && "text-muted-foreground",
      compact && "line-clamp-2")}>{item.description[locale]}</p>
    {item.platforms && <p className="type-caption">{item.platforms.join(" · ")}</p>}
  </div>;
}

function Section({ section }: { section: WhatsNew["sections"][number] }) {
  const i18n = useI18n();
  const warning = section.kind === "upgrade";
  return <section className="space-y-3">
    <h3 className={cn("flex items-center gap-2 text-base font-semibold", warning && "text-warning")}>
      {warning && <TriangleAlert className="size-4" aria-hidden />}{i18n.text(messages[section.kind])}
    </h3>
    <ul className="space-y-3">{section.items.map((item, index) =>
      <li key={index} className={item.title ? undefined : "ml-4 list-disc marker:text-muted-foreground"}><Entry item={item} /></li>)}</ul>
  </section>;
}

/** One illustration and one bilingual story across the small and large surfaces. */
export function WhatsNewView({ compact = false }: { compact?: boolean }) {
  const i18n = useI18n();
  const locale = i18n.interfaceLocale === "zh-Hans" ? "zh-Hans" : "en";
  const { state, edition } = useUpdates();
  const padding = compact ? "px-4 pt-4" : "px-6 pt-5";
  if (!state?.availableVersion) return null;
  const title = compact && <h2 className="type-section"><UpdateTitle /></h2>;
  if (!edition) return <div className={cn("space-y-2", padding)}>
    {title}
    <p className="type-caption">{i18n.text(edition === undefined ? messages.loading : messages.missing)}</p>
  </div>;
  const { content, previousTag } = edition.asset;
  if (compact && content.channel === "prerelease") return <div className={cn("space-y-3", padding)}>
    {title}
    <h3 className="type-label">{i18n.text(messages.highlights)}</h3>
    {content.sections.flatMap(section => {
      const Icon = icons[section.kind];
      return section.items.filter(item => item.highlight).map((item, index) =>
        <div key={section.kind + index} className="flex items-start gap-2.5">
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <Entry item={item} compact />
        </div>);
    })}
  </div>;
  return <>
    {edition.coverUrl && <Cover key={edition.coverUrl} url={edition.coverUrl} />}
    <div className={cn("space-y-5", padding)}>
      {content.channel === "stable" && <div className="space-y-2">
        {compact && <p className="type-label"><UpdateTitle /></p>}
        <h2 className="type-page text-balance">{content.headline[locale]}</h2>
        <p className="type-body text-muted-foreground">{content.summary[locale]}</p>
      </div>}
      {!compact && <>
        {previousTag && <p className="type-caption">{i18n.formatMessage(messages.since, { version: previousTag })}</p>}
        {content.sections.map(section => <Section key={section.kind} section={section} />)}
      </>}
    </div>
  </>;
}
