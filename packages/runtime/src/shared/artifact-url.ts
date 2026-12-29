export const desktopPluginPrefix = "asterism-plugin://";
export const webPluginPrefix = "/_asterism/plugins/";

/** Artifact descriptors store raw, slash-separated filenames, not URL paths. */
export function artifactUrlPath(key: string, path: string): string {
  return `${key}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Switch hosts without re-encoding an artifact URL path or a host facade's query. */
export function resolvePluginUrl(pathOrUrl: string, desktop: boolean): string {
  const relative = pathOrUrl.startsWith(desktopPluginPrefix) ? pathOrUrl.slice(desktopPluginPrefix.length) : pathOrUrl;
  return `${desktop ? desktopPluginPrefix : webPluginPrefix}${relative}`;
}
