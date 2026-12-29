import { lazy, Suspense, useId, useMemo } from "react";
import { Package, Store } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import { useI18n } from "../../shared/i18n";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { indicatorItem, SelectionIndicator } from "../../shared/selection-indicator";
import { pluginsMessages as msg } from "../../messages/plugins";
import { packageActions } from "./catalog";
import { useMarketplace } from "./marketplace-context";
import { pluginView } from "./model";
import { LocalPlugins, PluginFeedback, usePluginManager } from "./PluginManagement";

const Marketplace = lazy(() => import("./Marketplace"));
const tabs = { market: { icon: Store, label: msg.market }, local: { icon: Package, label: msg.local } };
export type PluginsTab = keyof typeof tabs;

export function PluginTabs({ tab, onSelect }: { tab: PluginsTab; onSelect(tab: PluginsTab): void }) {
  const i18n = useI18n();
  const indicator = useId();
  const manager = usePluginManager();
  const marketplace = useMarketplace();
  const { renderers } = usePluginSettingsRegistry();

  const { issues, updates } = useMemo(() => {
    let issueCount = 0;
    let updateCount = 0;
    for (const entry of manager.list) {
      if (pluginView(entry, renderers).issue) issueCount++;
      if (entry.origin.kind !== "npm") continue;
      const { name } = entry.origin;
      if (packageActions(entry, name, marketplace.byName.get(name)?.version).updateVersion) updateCount++;
    }
    return { issues: issueCount, updates: updateCount };
  }, [manager.list, renderers, marketplace.byName]);

  return <div role="group" aria-label={i18n.text(msg.plugins)} className="flex items-center gap-0.5">
    {(["market", "local"] as const).map(key => {
      const { icon: Icon, label } = tabs[key];
      const badge = key === "local" ? (issues > 0 ? { count: issues, tone: "error" as const } : updates > 0 ? { count: updates, tone: "accent" as const } : null) : null;
      return <span key={key} className="relative">
        {tab === key && <SelectionIndicator layoutId={indicator} />}
        <Button size="sm" variant="ghost" className={indicatorItem(tab === key)} aria-pressed={tab === key}
          aria-label={i18n.text(label)} onClick={() => onSelect(key)}>
          <Icon />
          <span className="toolbar-label">{i18n.text(label)}</span>
          {badge && <span className={cn(
            "ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-medium tabular-nums",
            badge.tone === "error" ? "bg-destructive text-destructive-foreground" : "bg-primary/15 text-primary-text",
          )}>{badge.count}</span>}
        </Button>
      </span>;
    })}
  </div>;
}

export function PluginsPage({ tab }: { tab: PluginsTab }) {
  return <div key={tab} className="h-full overflow-y-auto px-4 py-4 sm:px-6">
    <div className={cn("mx-auto flex w-full flex-col gap-4", tab === "local" ? "max-w-4xl" : "max-w-6xl")}>
      <PluginFeedback />
      {tab === "local"
        ? <LocalPlugins />
        : <Suspense fallback={<div className="flex min-h-72 items-center justify-center"><Spinner /></div>}>
            <Marketplace />
          </Suspense>}
    </div>
  </div>;
}
