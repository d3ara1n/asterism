import { useEffect, useLayoutEffect, useRef } from "react";
import { useRendererSettings } from "@asterism-app/sdk/renderer";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import { pluginsMessages as messages } from "../../messages/plugins";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { startupIssues } from "./model";

/** Report this run's plugin loading problems once the first workspace snapshot is available, linking to plugin management. */
export function PluginIssuesNotice({ entries }: { entries: readonly PluginEntry[] | undefined }) {
  const i18n = useI18n();
  const { renderers } = usePluginSettingsRegistry();
  const settings = useRendererSettings();
  const latestSettings = useRef(settings);
  // The persistent toast can be clicked after the workbench has navigated elsewhere.
  useLayoutEffect(() => { latestSettings.current = settings; }, [settings]);
  const shown = useRef(false);
  useEffect(() => {
    if (!entries || shown.current) return;
    shown.current = true;
    const issues = startupIssues(entries, renderers);
    if (!issues.length) return;
    const names = new Intl.ListFormat(i18n.locale, { type: "unit", style: "short" }).format(issues.map(view => i18n.text(pluginName(view.entry))));
    toast.error(i18n.formatMessage(messages.issuesNotice, { count: issues.length }), {
      id: "plugin-issues", description: names, duration: Infinity, closeButton: true,
      action: { label: i18n.text(messages.issuesView), onClick: () => latestSettings.current.openHost("plugins") },
    });
  }, [entries, renderers, i18n]);
  return null;
}
