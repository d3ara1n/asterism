import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Agent, EnvHttpProxyAgent, setGlobalDispatcher, type Dispatcher } from "undici";
import runtimeHostModules from "virtual:asterism/runtime-host-modules";
import { applicationStorage, applicationVersion } from "../shared/application.ts";
import { networkPreferenceSchema, type NetworkPreference } from "../shared/network.ts";
import { createNetworkDispatcher } from "../runtime/network.ts";
import { prepareApplicationData } from "../storage/application.ts";
import { acquireInstanceLock } from "../storage/instance-lock.ts";
import { readPluginBuild } from "../plugins/artifacts.ts";
import { importPackages, packageCandidates, rendererImportMap, runtimeDependencies, type LoadedPackage } from "../plugins/packages.ts";
import { userSkillDirectory } from "../plugins/agent-catalog.ts";
import { ApplicationService } from "../runtime/service.ts";

export interface HeadlessRuntimeOptions {
  /** Data root directory for SQLite, configuration, and plugin storage. */
  dataDir: string;
  /** Additional plugin package directories to load for this run without mutating plugins.json (useful for automation and plugin tests). */
  plugins?: readonly string[];
  /** Host version stamped during data preparation; defaults to the application version. */
  version?: string;
}

export interface HeadlessRuntime {
  readonly service: ApplicationService;
  readonly packages: readonly LoadedPackage[];
  close(): Promise<void>;
}

function readNetworkPreference(dataDir: string): NetworkPreference | null {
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

function matchesBypass(hostname: string, bypass: string): boolean {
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

function createHeadlessNetwork(dataDir: string): { dispatcher: Dispatcher; close(): Promise<void> } {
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
      return matchesBypass(targetUrl.hostname, pref.bypass) ? "DIRECT" : rule;
    });
  }
  const agent = new EnvHttpProxyAgent();
  return { dispatcher: agent, close: () => agent.close() };
}

/**
 * Boot the full Asterism backend runtime in pure Node.js without Electron or a GUI surface.
 * Uses the same data directory, configuration, network preferences, plugins, and exclusive instance lock as desktop Asterism.
 */
export async function openHeadlessRuntime(options: HeadlessRuntimeOptions): Promise<HeadlessRuntime> {
  const dataDir = resolve(options.dataDir);
  mkdirSync(dataDir, { recursive: true });
  const lock = acquireInstanceLock(dataDir, "headless");
  const network = createHeadlessNetwork(dataDir);
  setGlobalDispatcher(network.dispatcher);
  try {
    const prepared = await prepareApplicationData(
      dataDir,
      options.version ?? applicationVersion,
      undefined,
      undefined,
      undefined,
      undefined,
      options.plugins ?? [],
    );
    if (!prepared.ok) throw new Error(prepared.message);
    if (!prepared.pluginBuild) throw new Error("Plugin preparation produced no build artifact.");
    const storageFailures = new Map(prepared.plugins.map(item => [item.id, item.error]));
    const packages = await importPackages(readPluginBuild(prepared.pluginBuild), runtimeHostModules, { storageFailures });
    for (const item of packages) {
      if (item.diagnostic) console.error(`Plugin package ${item.root} failed during ${item.diagnostic.stage}: ${item.diagnostic.message}`);
    }
    const service = new ApplicationService(dataDir, {
      interactive: false,
      catalogs: packages.flatMap(item => item.catalogs ?? []),
      packages: packageCandidates(packages),
      rendererImportMap: rendererImportMap(packages),
      packageEntries: packages.map(item => item.entry),
      skillDirectories: [userSkillDirectory()],
      packageRoots: new Map(packages.flatMap(item => item.manifest ? [[item.manifest.id, item.root] as const] : [])),
      manualSources: packages.flatMap(item => item.status === "ready" && item.manifest
        ? (item.manualSources ?? []).map(source => ({ ...source, pluginId: item.manifest!.id })) : []),
      plugins: packages.flatMap(item => item.definition ? [item.definition] : []),
      pluginDependencies: runtimeDependencies(packages),
      preparedStorage: {
        failures: storageFailures,
        declarations: new Map(packages.flatMap(item => item.manifest && item.preparedStorage ? [[item.manifest.id, item.preparedStorage] as const] : [])),
      },
    });
    let closed = false;
    return {
      service,
      packages,
      async close() {
        if (closed) return;
        closed = true;
        try { await service.close(); }
        finally {
          try { await network.close().catch(() => {}); }
          finally { lock.release(); }
        }
      },
    };
  } catch (error) {
    await network.close().catch(() => {});
    lock.release();
    throw error;
  }
}
