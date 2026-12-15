import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";
import runtimeHostModules from "virtual:asterism/runtime-host-modules";
import { applicationVersion } from "../shared/application.ts";
import { prepareApplicationData } from "../storage/application.ts";
import { readPluginBuild } from "../plugins/artifacts.ts";
import { importPackages, packageCandidates, rendererImportMap, runtimeDependencies, type LoadedPackage } from "../plugins/packages.ts";
import { userSkillDirectory } from "../plugins/agent-catalog.ts";
import { ApplicationService } from "../runtime/service.ts";

export interface HeadlessRuntimeOptions {
  /** Data root directory for SQLite, configuration, and plugin storage. */
  dataDir: string;
  /** Additional plugin package directories to load for this run without mutating plugins.json. */
  plugins?: readonly string[];
  /** Include the user's ~/.agents/skills directory. Defaults to true to match normal Asterism behavior. */
  userSkills?: boolean;
  /** Host version stamped during data preparation; defaults to the application version. */
  version?: string;
}

export interface HeadlessRuntime {
  readonly service: ApplicationService;
  readonly packages: readonly LoadedPackage[];
  close(): Promise<void>;
}

/**
 * Boot the full Asterism backend runtime in pure Node.js without Electron or a GUI surface.
 * Host interactivity is disabled (`interactive: false`), hiding requiresInteraction tools while preserving all native capabilities.
 */
export async function openHeadlessRuntime(options: HeadlessRuntimeOptions): Promise<HeadlessRuntime> {
  const dataDir = resolve(options.dataDir);
  mkdirSync(dataDir, { recursive: true });
  const proxyAgent = new EnvHttpProxyAgent();
  setGlobalDispatcher(proxyAgent);
  const prepared = await prepareApplicationData(
    dataDir,
    options.version ?? applicationVersion,
    undefined,
    undefined,
    undefined,
    undefined,
    options.plugins ?? [],
  );
  if (!prepared.ok) {
    await proxyAgent.close().catch(() => {});
    throw new Error(prepared.message);
  }
  if (!prepared.pluginBuild) {
    await proxyAgent.close().catch(() => {});
    throw new Error("Plugin preparation produced no build artifact.");
  }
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
    skillDirectories: options.userSkills === false ? [] : [userSkillDirectory()],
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
      finally { await proxyAgent.close().catch(() => {}); }
    },
  };
}
