const pluginScheme = "asterism-plugin://";
export const webPluginBasePath = "/_asterism/plugins/";

/** Resolve a plugin artifact path or asterism-plugin:// URL for the active host (Electron custom protocol vs same-origin Web server). */
export function pluginAssetUrl(pathOrUrl: string, desktop: boolean = typeof window !== "undefined" && typeof window.host !== "undefined"): string {
  const relative = pathOrUrl.startsWith(pluginScheme) ? pathOrUrl.slice(pluginScheme.length) : pathOrUrl;
  return desktop ? `${pluginScheme}${relative}` : `${webPluginBasePath}${relative}`;
}
