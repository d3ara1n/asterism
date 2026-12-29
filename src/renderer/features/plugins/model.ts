import type { UiText } from "@asterism-app/sdk/contracts";
import type { NpmOperation, PluginEntry } from "@asterism-app/runtime/shared/contracts";
import { pluginName } from "@asterism-app/runtime/shared/plugin-name";
import type { RendererOutcome } from "../../modules/plugin-outcome";

/** This run's state: backend startup outcome refined by the current page's frontend outcome. */
export type PluginCondition = "running" | "interfacePartial" | "interfaceFailed" | "failed" | "invalid" | "disabled" | "notRunning";
/** What the next startup does differently for this entry. */
export type PluginChange = "add" | "enable" | "disable" | "remove" | "update";
export type PluginFilter = "all" | "enabled" | "disabled" | "issues";

export interface PluginView {
  entry: PluginEntry;
  condition: PluginCondition;
  change: PluginChange | null;
  /** Selected for the next startup, or removed but still part of this run. Other entries are bundled packages that can be added. */
  installed: boolean;
  issue: boolean;
}

const loadingIssues = new Set<PluginCondition>(["interfacePartial", "interfaceFailed", "failed", "invalid"]);

export function pluginView(entry: PluginEntry, renderers: ReadonlyMap<string, RendererOutcome>): PluginView {
  const status = entry.startup?.status;
  const renderer = status === "loaded" && entry.id ? renderers.get(entry.id) : undefined;
  const condition: PluginCondition = status === "loaded"
    ? renderer?.status === "failed" ? "interfaceFailed" : renderer?.status === "partial" ? "interfacePartial" : "running"
    : status === "failed" ? "failed" : status === "invalid" ? "invalid" : status === "disabled" ? "disabled" : "notRunning";
  return { entry, condition, change: pluginChange(entry), installed: entry.selection !== null || entry.pending,
    issue: loadingIssues.has(condition) || entry.metadataError !== null };
}

function pluginChange(entry: PluginEntry): PluginChange | null {
  if (!entry.pending) return null;
  if (!entry.selection) return "remove";
  const { startup, selection } = entry;
  if (!startup) return selection.enabled ? "add" : null;
  // Disabled packages report "disabled" at startup; every other outcome means the package was enabled.
  const wasEnabled = startup.status !== "disabled";
  if (selection.enabled !== wasEnabled) return selection.enabled ? "enable" : "disable";
  return selection.enabled ? "update" : null;
}

export function matchesFilter(view: PluginView, filter: PluginFilter): boolean {
  if (filter === "all") return true;
  if (!view.installed) return false;
  if (filter === "issues") return view.issue;
  return view.entry.selection?.enabled === (filter === "enabled");
}

export function filterCounts(views: readonly PluginView[]): Record<Exclude<PluginFilter, "all">, number> {
  return {
    enabled: views.filter(view => matchesFilter(view, "enabled")).length,
    disabled: views.filter(view => matchesFilter(view, "disabled")).length,
    issues: views.filter(view => matchesFilter(view, "issues")).length,
  };
}

/**
 * Installed plugins with loading problems in this run, in list order. Storage failures have their own startup notice.
 */
export function startupIssues(entries: readonly PluginEntry[], renderers: ReadonlyMap<string, RendererOutcome>): PluginView[] {
  return entries.map(entry => pluginView(entry, renderers))
    .filter(view => view.installed && loadingIssues.has(view.condition) && view.entry.startup?.diagnostic?.stage !== "storage");
}

/** Case-insensitive match over the displayed name, description, author, ID, and package name. */
export function matchesQuery(view: PluginView, query: string, text: (value: UiText) => string): boolean {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return true;
  const { entry } = view;
  return [text(pluginName(entry)), entry.metadata.description ? text(entry.metadata.description) : "", entry.metadata.author ?? "", entry.id ?? "",
    entry.origin.kind === "npm" ? entry.origin.name : ""].some(value => value.toLocaleLowerCase().includes(search));
}

/** A version lookup is a local confirmation, never an update notification. Only committed work can outlive its panel. */
export function backgroundInstall(operation: NpmOperation | null, panelOpen: boolean) {
  if (panelOpen || !operation) return null;
  switch (operation.phase) {
    case "installing": case "awaiting-approval": case "cancelling": return operation.phase;
    default: return null;
  }
}

/** Compare the reviewed registry release with the selected package, not the running version or catalog hint. */
export function installAction(operation: NpmOperation, entries: readonly PluginEntry[]) {
  if (!operation.targetSource) return "install";
  const selected = entries.find(entry => entry.source === operation.targetSource && entry.selection);
  if (selected?.origin.kind !== "npm") return null;
  return selected.origin.version === operation.preview?.version ? "reinstall" : "update";
}
