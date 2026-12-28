import { lazy, Suspense, useId } from "react";
import { Package, Store } from "lucide-react";
import { Button } from "@asterism-app/ui/ui/button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { cn } from "@asterism-app/ui/utils";
import { useI18n } from "../../shared/i18n";
import { indicatorItem, SelectionIndicator } from "../../shared/selection-indicator";
import { pluginsMessages as msg } from "../../messages/plugins";
import { LocalPlugins, PluginFeedback } from "./PluginManagement";

const Marketplace = lazy(() => import("./Marketplace"));
const tabs = { market: { icon: Store, label: msg.market }, local: { icon: Package, label: msg.local } };
export type PluginsTab = keyof typeof tabs;

export function PluginTabs({ tab, onSelect }: { tab: PluginsTab; onSelect(tab: PluginsTab): void }) {
  const i18n = useI18n();
  const indicator = useId();
  return <div role="group" aria-label={i18n.text(msg.plugins)} className="flex items-center gap-0.5">
    {(["market", "local"] as const).map(key => {
      const { icon: Icon, label } = tabs[key];
      return <span key={key} className="relative">
        {tab === key && <SelectionIndicator layoutId={indicator} />}
        <Button size="sm" variant="ghost" className={indicatorItem(tab === key)} aria-pressed={tab === key}
          aria-label={i18n.text(label)} onClick={() => onSelect(key)}><Icon /><span className="toolbar-label">{i18n.text(label)}</span></Button>
      </span>;
    })}
  </div>;
}

export function PluginsPage({ tab, active }: { tab: PluginsTab; active: boolean }) {
  return <div key={tab} className="h-full overflow-y-auto">
    <div className={cn("mx-auto flex flex-col gap-3 p-1", tab === "local" && "max-w-4xl")}>
      <PluginFeedback />
      {tab === "local" ? <LocalPlugins /> : <Suspense fallback={<Spinner className="mx-auto my-10" />}>
        <Marketplace active={active} />
      </Suspense>}
    </div>
  </div>;
}
