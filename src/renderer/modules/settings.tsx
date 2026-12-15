import { createContext, useContext, type ReactNode } from "react";
import type { PluginEntryView, PluginSettingsPage } from "@asterism-app/sdk/renderer";
import type { UiText } from "@asterism-app/sdk/contracts";
import type { RendererOutcome } from "./plugin-outcome";

/** Registration attaches the contributing plugin's display name, read by every surface that names the plugin. */
export interface RegisteredSettingsPage extends PluginSettingsPage { pluginId: string; pluginName: UiText }
export interface RegisteredSessionEntry extends PluginEntryView { id: string; title: UiText; pluginId: string; pluginName: UiText }
export const settingsPageKey = (pluginId: string, pageId: string) => `plugin:${JSON.stringify([pluginId, pageId])}`;
export interface PluginSettingsRegistry {
  pages: ReadonlyMap<string, RegisteredSettingsPage>;
  renderers: ReadonlyMap<string, RendererOutcome>;
  sessionEntries: readonly RegisteredSessionEntry[];
}
const Settings = createContext<PluginSettingsRegistry>({ pages: new Map(), renderers: new Map(), sessionEntries: [] });
export function PluginSettingsProvider({ value, children }: { value: PluginSettingsRegistry; children: ReactNode }) {
  return <Settings.Provider value={value}>{children}</Settings.Provider>;
}
export const usePluginSettingsRegistry = () => useContext(Settings);
