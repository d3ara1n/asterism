import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Agent, EnvHttpProxyAgent, setGlobalDispatcher, type Dispatcher } from "undici";
import type { InteractionHandle } from "@asterism-app/sdk/runtime";
import runtimeHostModules from "virtual:asterism/runtime-host-modules";
import { applicationStorage, applicationVersion } from "./shared/application.ts";
import type { TranslationCatalog } from "./shared/i18n.ts";
import { networkPreferenceSchema, type NetworkPreference } from "./shared/network.ts";
import type { SessionChanged } from "./shared/session.ts";
import { createNetworkDispatcher } from "./runtime/network.ts";
import { ApplicationService } from "./runtime/service.ts";
import type { WebSurfaceClient } from "./runtime/web-surfaces-client.ts";
import { prepareApplicationData } from "./storage/application.ts";
import { acquireInstanceLock, type InstanceLock, type InstanceMode } from "./storage/instance-lock.ts";
import { readPluginBuild } from "./plugins/artifacts.ts";
import { userSkillDirectory } from "./plugins/agent-catalog.ts";
import { importPackages, packageCandidates, rendererImportMap, runtimeDependencies, type ResolvedPackage } from "./plugins/packages.ts";

export interface RuntimeNetworkAdapter {
  readonly dispatcher: Dispatcher;
  close(): Promise<void>;
}

export interface RuntimeBootOptions {
  /** Data root directory for SQLite, configuration, and plugin storage. */
  readonly dataDir: string;
  /** Host version stamped during data preparation; defaults to the application version. */
  readonly version?: string;
  /** Additional plugin package directories to load for this run without mutating plugins.json. */
  readonly plugins?: readonly string[];
  /** Whether to include the user's global skill directory (~/.agents/skills). Defaults to true. */
  readonly includeUserSkills?: boolean;
  /** Pre-prepared build artifact and storage failure map when an outer coordinator already ran data preparation. */
  readonly prepared?: {
    readonly pluginBuild: string;
    readonly storageFailures: ReadonlyMap<string, string>;
  };
  /** Acquire an exclusive per-dataDir instance lock during boot (false when an outer process already owns it). */
  readonly acquireLock?: boolean;
  readonly lockMode?: InstanceMode;
}

export interface RuntimeHostAdapters {
  /** Custom network dispatcher factory (e.g. desktop Chromium proxy bridge); defaults to Node network preferences. */
  createNetwork?(dataDir: string): RuntimeNetworkAdapter;
  /** Optional desktop host bridge for offscreen web surfaces. */
  readonly webSurfaces?: WebSurfaceClient;
  /** Workspace-wide user interaction capability; desktop registers "workspace", headless defaults to "none". */
  readonly interaction?: "workspace" | "none";
  /** Include UI-only assembly metadata such as renderer import maps and manual sources. Defaults to false. */
  readonly includeUiMetadata?: boolean;
  /** Optional system decryption callback for legacy credential migration. */
  readonly legacyDecrypt?: (ciphertext: string) => Promise<string>;
  readonly onPluginProgress?: (detail: string) => void;
  readonly onConfigurationChanged?: () => void;
  readonly onSessionChanged?: (event: SessionChanged) => void;
  readonly onPluginConfigurationChanged?: (pluginId: string) => void;
  readonly onTelemetryChanged?: () => void;
}

export interface BootedRuntime {
  readonly dataDir: string;
  readonly service: ApplicationService;
  readonly packages: readonly ResolvedPackage[];
  readonly catalogs: readonly TranslationCatalog[];
  close(): Promise<void>;
}

export function readNetworkPreference(dataDir: string): NetworkPreference | null {
  const file = join(dataDir, `${applicationStorage.networkStore}.json`);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { preference?: unknown };
    const parsed = networkPreferenceSchema.safeParse(raw?.preference);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function matchesProxyBypass(hostname: string, bypass: string): boolean {
  const host = hostname.toLowerCase();
  const rules = bypass.split(/[,\s;]+/u).map(item => item.trim().toLowerCase()).filter(Boolean);
  for (const rule of rules) {
    if (rule === "<local>" && !host.includes(".")) return true;
    if (rule === host) return true;
    if (rule.startsWith("*.") && (host === rule.slice(2) || host.endsWith(rule.slice(1)))) return true;
    if (rule.startsWith(".") && (host === rule.slice(1) || host.endsWith(rule))) return true;
  }
  return false;
}

export function createNodeNetwork(dataDir: string): RuntimeNetworkAdapter {
  const pref = readNetworkPreference(dataDir);
  if (pref?.mode === "direct") {
    const agent = new Agent();
    return { dispatcher: agent, close: () => agent.close() };
  }
  if (pref?.mode === "custom" && pref.server) {
    const url = new URL(pref.server);
    const scheme = url.protocol === "socks5:" ? "SOCKS5" : url.protocol === "https:" ? "HTTPS" : "PROXY";
    const rule = `${scheme} ${url.host}`;
    return createNetworkDispatcher(async target => {
      const targetUrl = new URL(target);
      return matchesProxyBypass(targetUrl.hostname, pref.bypass) ? "DIRECT" : rule;
    });
  }
  const agent = new EnvHttpProxyAgent();
  return { dispatcher: agent, close: () => agent.close() };
}

/**
 * Unified pure-Node runtime bootstrapper shared by desktop Electron hosts and headless CLI runners.
 * All host-surface differences (proxy bridge, web surfaces, workspace interaction, UI metadata) are injected via adapters.
 */
export async function bootRuntime(
  options: RuntimeBootOptions,
  adapters: RuntimeHostAdapters = {},
): Promise<BootedRuntime> {
  const dataDir = resolve(options.dataDir);
  mkdirSync(dataDir, { recursive: true });
  const lock: InstanceLock | null = options.acquireLock
    ? acquireInstanceLock(dataDir, options.lockMode ?? "headless")
    : null;
  const network = adapters.createNetwork ? adapters.createNetwork(dataDir) : createNodeNetwork(dataDir);
  setGlobalDispatcher(network.dispatcher);

  let service: ApplicationService | undefined;
  let workspaceInteraction: InteractionHandle | undefined;
  try {
    let pluginBuild: string;
    let storageFailures: ReadonlyMap<string, string>;
    if (options.prepared) {
      pluginBuild = options.prepared.pluginBuild;
      storageFailures = options.prepared.storageFailures;
    } else {
      const realms: readonly ("runtime" | "renderer")[] = adapters.includeUiMetadata ? ["runtime", "renderer"] : ["runtime"];
      const prepared = await prepareApplicationData(
        dataDir,
        options.version ?? applicationVersion,
        undefined,
        undefined,
        adapters.legacyDecrypt,
        undefined,
        options.plugins ?? [],
        realms,
      );
      if (!prepared.ok) throw new Error(prepared.error);
      if (!prepared.pluginBuild) throw new Error("Plugin preparation produced no build artifact.");
      pluginBuild = prepared.pluginBuild;
      storageFailures = new Map(prepared.plugins.map(item => [item.id, item.error]));
    }

    const packages = await importPackages(readPluginBuild(pluginBuild), runtimeHostModules, {
      storageFailures,
      progress: adapters.onPluginProgress,
    });
    for (const item of packages) {
      if (item.diagnostic) {
        console.error(`Plugin package ${item.root} failed during ${item.diagnostic.stage}: ${item.diagnostic.message}`);
      }
    }

    const catalogs = packages.flatMap(item => item.catalogs ?? []);
    const includeUi = adapters.includeUiMetadata === true;
    const skillDirectories = options.includeUserSkills === false ? [] : [userSkillDirectory()];

    service = new ApplicationService(dataDir, {
      catalogs,
      packages: packageCandidates(packages),
      ...(includeUi ? { rendererImportMap: rendererImportMap(packages) } : {}),
      packageEntries: packages.map(item => item.entry),
      skillDirectories,
      packageRoots: new Map(packages.flatMap(item => item.manifest ? [[item.manifest.id, item.root] as const] : [])),
      manualSources: packages.flatMap(item => item.status === "ready" && item.manifest
        ? (item.manualSources ?? []).map(source => ({ ...source, pluginId: item.manifest!.id })) : []),
      plugins: packages.flatMap(item => item.definition ? [item.definition] : []),
      pluginDependencies: runtimeDependencies(packages),
      preparedStorage: {
        failures: storageFailures,
        declarations: new Map(packages.flatMap(item => item.manifest && item.preparedStorage ? [[item.manifest.id, item.preparedStorage] as const] : [])),
      },
      onConfigurationChanged: adapters.onConfigurationChanged,
      onSessionChanged: adapters.onSessionChanged,
      onPluginConfigurationChanged: adapters.onPluginConfigurationChanged,
      onTelemetryChanged: adapters.onTelemetryChanged,
      webSurfaces: adapters.webSurfaces,
    });

    if (adapters.interaction === "workspace") {
      workspaceInteraction = service.sessions.registerInteraction({ kind: "workspace" });
    }

    let closed = false;
    return {
      dataDir,
      service,
      packages,
      catalogs,
      async close() {
        if (closed) return;
        closed = true;
        try {
          workspaceInteraction?.close();
          await service?.close();
        } finally {
          try { await network.close().catch(() => {}); }
          finally { lock?.release(); }
        }
      },
    };
  } catch (error) {
    workspaceInteraction?.close();
    if (service) await service.close().catch(() => {});
    await network.close().catch(() => {});
    lock?.release();
    throw error;
  }
}
