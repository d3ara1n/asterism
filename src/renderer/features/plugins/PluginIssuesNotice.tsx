import { useEffect, useLayoutEffect, useRef } from "react";
import type { PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import { pluginsMessages as messages } from "../../messages/plugins";
import { usePluginSettingsRegistry } from "../../modules/settings";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { startupIssues } from "./model";

/** Report this run's plugin loading problems once the first workspace snapshot is available, linking to plugin management. */
export function PluginIssuesNotice({ entries, onOpen }: { entries: readonly PluginEntry[] | undefined; onOpen(): void }) {
  const i18n = useI18n();
  const { renderers } = usePluginSettingsRegistry();
  const open = useRef(onOpen);
  // The persistent toast can be clicked after the workbench has navigated elsewhere.
  useLayoutEffect(() => { open.current = onOpen; }, [onOpen]);
  const shown = useRef(false);
  useEffect(() => {
    if (!entries || shown.current) return;
    shown.current = true;
    const issues = startupIssues(entries, renderers);
    if (!issues.length) return;
    const names = new Intl.ListFormat(i18n.locale, { type: "unit", style: "short" }).format(issues.map(view => i18n.text(pluginName(view.entry))));
    toast.error(i18n.formatMessage(messages.issuesNotice, { count: issues.length }), {
      id: "plugin-issues", description: names, duration: Infinity, closeButton: true,
      action: { label: i18n.text(messages.issuesView), onClick: () => open.current() },
    });
  }, [entries, renderers, i18n]);
  return null;
}
