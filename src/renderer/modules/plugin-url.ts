import { resolvePluginUrl } from "@asterism-app/runtime/shared/artifact-url.ts";
export { webPluginPrefix as webPluginBasePath } from "@asterism-app/runtime/shared/artifact-url.ts";

/** Resolve an encoded plugin URL path or asterism-plugin:// URL for the active host. */
export function pluginAssetUrl(pathOrUrl: string, desktop: boolean = typeof window !== "undefined" && typeof window.host !== "undefined"): string {
  return resolvePluginUrl(pathOrUrl, desktop);
}
