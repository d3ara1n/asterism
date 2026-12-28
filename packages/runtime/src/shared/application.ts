import packageMetadata from "../../../../package.json" with { type: "json" };

/** Centralized public branding; system identity stays stable after user distribution and does not follow display-name changes. */
export const applicationId = "dev.dearain.asterism";
export const applicationBrand = { en: "Asterism", zh: "星图" } as const;
export const applicationSlug = "asterism";
/** Packaged renderer document served through the application-owned artifact protocol. */
export const applicationRendererUrl = "asterism-plugin://app/index.html";
export const applicationRepository = { owner: "d3ara1n", name: "asterism" } as const;
export const pluginMarketplaceUrl = "https://d3ara1n.github.io/asterism-marketplace/index.json";
export const officialPluginScope = "@asterism-plugins";
/** Public developer identity: Dearain is the display name across development surfaces; d3ara1n is its unique account handle. */
export const applicationDeveloper = { name: packageMetadata.author.name, handle: applicationRepository.owner, website: "https://dearain.dev" } as const;
export const applicationLicense = packageMetadata.license;
export const applicationVersion = packageMetadata.version;
/** Built-in model calls declare the actual app identity; third-party callers may supply their own UA. */
export const applicationUserAgent = `${applicationBrand.en}/${applicationVersion}`;

/** Data roots use fixed identity with explicit development/release isolation; callers resolve under Electron appData. */
export function applicationDataDirectory(isPackaged: boolean): string {
  return isPackaged ? applicationId : `${applicationId}.dev`;
}

/** Fixed layout within one application data root; filenames do not follow brand display names. */
export const applicationStorage = {
  shellIntegrationDirectory: "shell-integration",
  databaseDirectory: "db",
  databaseFile: "workspace.sqlite",
  telemetryDirectory: "telemetry",
  telemetryDatabaseFile: "telemetry.sqlite",
  contentDirectory: "content",
  sealedContentDirectory: "sealed", // Within contentDirectory.
  temporaryContentDirectory: "temporary", // Within contentDirectory.
  pluginListFile: "plugins.json",
  marketplaceCacheFile: "marketplace-cache.json",
  pluginPackagesDirectory: "plugins",
  pluginCacheDirectory: ".cache", // Within pluginPackagesDirectory.
  pluginInstallationsDirectory: "installations", // Within pluginPackagesDirectory.
  pluginInstallationRecordsDirectory: "records", // Reproducibility metadata, within pluginPackagesDirectory.
  pluginDataDirectory: "extensions",
  pluginWorkingCacheDirectory: "extension-cache",
  credentialsDirectory: "credentials", // OAuth host identity and legacy encrypted values retained for recovery.
  modelOAuthHostFile: "model-oauth-host",
  configurationFile: "configuration.json",
  appearanceStore: "appearance",
  languageStore: "language",
  uiStateStore: "ui-state",
  updatesStore: "updates",
  crashReportsStore: "crash-reports",
  crashReportsDumpsDirectory: "crash-dumps",
  networkStore: "network",
  notificationsStore: "notifications",
  dynamicIslandStore: "dynamic-island",
  webServerStore: "web-server",
  chromiumDirectory: "chromium",
  logsDirectory: "logs",
  diagnosticsDirectory: "diagnostics",
  recoveryDirectory: "recovery",
  runtimeLogPattern: "runtime-%DATE%.log",
  runtimeLogAuditFile: ".runtime-log-audit.json",
  instanceLockFile: ".instance.lock",
} as const;

/** Flat format version for main-process preference files; electron-store writes defaults with new files. UI state is an unversioned cache. */
export const preferenceVersion = 1;
export const appearanceVersion = 2;
