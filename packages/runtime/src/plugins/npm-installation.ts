import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { valid } from "semver";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { applicationStorage } from "../shared/application.ts";
import { npmPackageName } from "../shared/npm.ts";
import { saveManagedRecord, restoreManagedRecord } from "./npm-records.ts";
import type { NpmOperation, NpmPreview } from "../shared/contracts.ts";
import { validatePackageArtifact, type PackageEntry } from "./packages.ts";
import { pluginChannel } from "./npm-channel.ts";
import { createNpmProcess, redactNpmOutput, type NpmProcess } from "./npm-process.ts";

const identity = z.object({ name: npmPackageName, version: z.string().refine(value => valid(value) !== null) });
const releaseSchema = z.object({
  version: identity.shape.version,
  "dist.integrity": z.string().optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});
const installationFile = "asterism-installation.json";
const installationId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export type ManagedNpmSource = Extract<PackageEntry["source"], { kind: "npm" }> & { installation: string };

/** The exact dependency and integrity come from the candidate project's locked plan. */
export function resolvedPreview(manifestText: string, lockfileText: string, name: string): NpmPreview {
  const manifest = z.object({ dependencies: z.record(z.string(), z.string()) }).parse(JSON.parse(manifestText));
  const version = manifest.dependencies[name];
  if (!version || !valid(version)) throw new Error("The package manager did not resolve an exact published version.");
  const lockfile = z.object({ packages: z.record(z.string(), z.object({ resolution: z.object({ integrity: z.string().optional() }) })) }).parse(parse(lockfileText));
  return { name, version, description: null, integrity: lockfile.packages[`${name}@${version}`]?.resolution.integrity ?? null };
}

/** pnpm's modules manifest records ignored dependency paths, including exact package versions. */
export function blockedBuilds(yaml: string): string[] {
  const modules = z.object({ ignoredBuilds: z.array(z.string()).optional() }).parse(parse(yaml));
  return [...new Set((modules.ignoredBuilds ?? []).map(path => path.replace(/\(.*$/u, "")))].sort();
}

export interface NpmTarget { source: string; name: string; id: string; installation?: string; version?: string }
export interface NpmInstallationOptions {
  npmRoot: string;
  process?: NpmProcess;
  channel?: "latest" | "next";
  /** Publishes a selection only after installation, script review, and artifact admission succeed. */
  publish(source: ManagedNpmSource, target: NpmTarget | null, pluginId: string): void;
}

/** One explicit settings operation at a time; commands start work and return state without blocking dispatch. */
export class NpmInstallations {
  private operation: NpmOperation | null = null;
  private controller: AbortController | null = null;
  private work: Promise<void> | null = null;
  private directory: string | null = null;
  private installation: string | null = null;
  private target: NpmTarget | null = null;
  private approvals: Record<string, boolean> = {};
  private readonly process: NpmProcess;
  private listingId?: string;
  constructor(private readonly options: NpmInstallationOptions) {
    this.process = options.process ?? createNpmProcess();
  }
  snapshot(): NpmOperation | null { return this.operation ? structuredClone(this.operation) : null; }
  preview(value: string, target: NpmTarget | null = null, listingId?: string): void {
    if (this.work || this.operation?.phase === "awaiting-approval") throw new Error("An npm operation is already pending.");
    const name = value.trim();
    if (!npmPackageName.safeParse(name).success) throw new Error("Enter an npm package name without a tag, version, or range.");
    this.cleanup();
    this.target = target;
    this.listingId = listingId;
    this.approvals = {};
    this.operation = { id: randomUUID(), name, targetSource: target?.source ?? null, phase: "inspecting", preview: null, output: "", blockedBuilds: [], error: null };
    this.start(async signal => {
      if (target && name !== target.name) throw new Error("Updates must retain the selected npm package name.");
      this.installation = randomUUID();
      const directory = this.directory = join(this.options.npmRoot, applicationStorage.pluginInstallationsDirectory, this.installation);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, installationFile), JSON.stringify({ installation: this.installation, package: null }));
      writeFileSync(join(directory, "package.json"), JSON.stringify({ private: true }));
      const release = await this.release(name, directory, signal);
      const { version } = release;

      // A repair can reuse the original graph only when the selected tag still names this version.
      if (target?.installation && target.version === version && restoreManagedRecord(this.options.npmRoot, target.installation, directory, name, version)) {
        const config = z.object({ allowBuilds: z.record(z.string(), z.boolean()).optional() }).parse(parse(readFileSync(join(directory, "pnpm-workspace.yaml"), "utf8")));
        this.approvals = config.allowBuilds ?? {};
      } else {
        writeFileSync(join(directory, "package.json"), JSON.stringify({ private: true, dependencies: { [name]: version } }, null, 2));
        // Only the plugin's direct peers are supplied by Asterism. Private packages keep ordinary pnpm resolution.
        const peers = Object.keys(release.peerDependencies ?? {});
        const peerDependenciesMeta = Object.fromEntries(peers.map(peer => [peer, { optional: true }]));
        writeFileSync(join(directory, "pnpm-workspace.yaml"), stringify({
          allowBuilds: {}, strictDepBuilds: true, dangerouslyAllowAllBuilds: false,
          sideEffectsCache: { key: { env: ["ASTERISM_NODE_ABI", "ASTERISM_ELECTRON_VERSION"] } },
          ...(peers.length ? { packageExtensions: { [name]: { peerDependenciesMeta } } } : {}),
        }));
        const plan = await this.process.run(["install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile", "--no-frozen-lockfile", "--prod", "--reporter=append-only"],
          directory, signal, (_stream, text) => this.output(text));
        signal.throwIfAborted();
        if (plan.code !== 0) throw new Error(plan.stderr || plan.stdout || `pnpm exited with code ${plan.code}.`);
      }
      const preview = this.readPlan(name);
      if (preview.version !== version || (release["dist.integrity"] && release["dist.integrity"] !== preview.integrity)) throw new Error("The installation plan does not match the selected release.");
      this.operation!.preview = preview;
      this.operation!.phase = "preview";
    });
  }
  private async release(name: string, directory: string, signal: AbortSignal) {
    const channel = this.options.channel ?? pluginChannel;
    const view = async (tag: string) => {
      const result = await this.process.run(["view", `${name}@${tag}`, "version", "peerDependencies", "dist.integrity",
        "--json", "--ignore-workspace", "--ignore-pnpmfile"], directory, signal, () => {});
      signal.throwIfAborted();
      if (result.code === 0) return releaseSchema.parse(JSON.parse(result.stdout));
      const error = result.stdout.trim().startsWith("{") ? JSON.parse(result.stdout).error : null;
      if (tag === "next" && error?.code === "ERR_PNPM_PACKAGE_NOT_FOUND") return null;
      throw new Error(error?.message || result.stderr || result.stdout || `pnpm exited with code ${result.code}.`);
    };
    const release = await view(channel) ?? await view("latest");
    if (!release) throw new Error(`No release found for ${name}.`);
    return release;
  }
  private readPlan(name: string): NpmPreview {
    return resolvedPreview(readFileSync(join(this.directory!, "package.json"), "utf8"),
      readFileSync(join(this.directory!, "pnpm-lock.yaml"), "utf8"), name);
  }
  install(id: string): void {
    const operation = this.get(id, "preview");
    operation.phase = "installing";
    this.start(signal => this.acquire(signal));
  }

  approve(id: string, packages: string[]): void {
    const operation = this.get(id, "awaiting-approval");
    if (!packages.length || packages.some(name => !operation.blockedBuilds.includes(name))) throw new Error("Choose packages from the blocked build list.");
    for (const name of packages) this.approvals[name] = true;
    operation.phase = "installing"; operation.error = null;
    this.start(signal => {
      const file = join(this.directory!, "pnpm-workspace.yaml");
      const config = parse(readFileSync(file, "utf8"));
      writeFileSync(file, stringify({ ...config, allowBuilds: this.approvals }));
      return this.acquire(signal);
    });
  }
  cancel(id: string): void {
    if (this.operation?.id !== id) throw new Error("No such npm operation.");
    if (this.work) { this.operation.phase = "cancelling"; this.controller!.abort(); }
    else if (this.operation.phase === "awaiting-approval" || this.operation.phase === "preview") {
      this.cleanup(); this.operation.phase = "cancelled";
    }
  }
  async close(): Promise<void> {
    this.controller?.abort();
    await this.work;
    this.cleanup();
  }
  /** Exposed for process contract tests and orderly shutdown, not used to serialize application dispatch. */
  async settled(): Promise<void> { await this.work; }
  private get(id: string, phase: NpmOperation["phase"]): NpmOperation {
    if (this.work || this.operation?.id !== id || this.operation.phase !== phase) throw new Error("The npm operation is not ready for this action.");
    return this.operation;
  }
  private start(run: (signal: AbortSignal) => Promise<void>): void {
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.work = Promise.resolve().then(() => run(signal)).catch(error => {
      const cancelled = signal.aborted && error === signal.reason;
      this.operation!.phase = cancelled ? "cancelled" : "failed";
      this.operation!.error = cancelled ? null : redactNpmOutput(error instanceof Error ? error.message : String(error));
      try { this.cleanup(); } catch (failure) {
        this.operation!.phase = "failed";
        this.operation!.error = `Installation cleanup failed: ${String(failure)}`;
      }
    }).finally(() => { this.work = null; this.controller = null; });
  }
  private output(text: string): void { this.operation!.output = (this.operation!.output + redactNpmOutput(text)).slice(-32 * 1024); }
  private async acquire(signal: AbortSignal): Promise<void> {
    const result = await this.process.run(["install", "--prod", "--no-ignore-scripts", "--ignore-pnpmfile", "--config.strict-dep-builds=true", "--reporter=append-only", "--frozen-lockfile"],
      this.directory!, signal, (_stream, text) => this.output(text));
    signal.throwIfAborted();
    const modules = join(this.directory!, "node_modules/.modules.yaml");
    const blocked = existsSync(modules) ? blockedBuilds(readFileSync(modules, "utf8")).filter(name => !this.approvals[name]) : [];
    if (result.code !== 0) {
      if (blocked.length && /ERR_PNPM_IGNORED_BUILDS/u.test(result.stdout + result.stderr)) {
        this.operation!.blockedBuilds = blocked; this.operation!.phase = "awaiting-approval";
        return;
      }
      throw new Error(redactNpmOutput(result.stderr || result.stdout || `pnpm exited with code ${result.code}.`));
    }
    if (blocked.length) throw new Error(`Dependency builds remain unreviewed: ${blocked.join(", ")}`);
    const preview = this.operation!.preview!;
    const acquired = this.readPlan(preview.name);
    if (preview.integrity && acquired.integrity !== preview.integrity)
      throw new Error("The acquired package integrity differs from the inspected version. Inspect the package again.");
    const root = join(this.directory!, "node_modules", preview.name);
    const installed = identity.parse(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
    if (installed.name !== preview.name || installed.version !== preview.version) throw new Error("The installed package identity does not match the confirmed version.");
    // Manifest and artifact validation reads descriptors/files without importing executable entries.
    const manifest = validatePackageArtifact(root);
    if (this.listingId && manifest.id !== this.listingId) throw new Error("The installed plugin ID does not match the marketplace listing.");
    if (this.target && manifest.id !== this.target.id) throw new Error("The updated artifact must retain the selected plugin ID.");
    writeFileSync(join(this.directory!, installationFile), JSON.stringify({ installation: this.installation, package: { ...preview, integrity: acquired.integrity }, pluginId: manifest.id }, null, 2));
    signal.throwIfAborted();
    saveManagedRecord(this.options.npmRoot, this.installation!, this.directory!);
    this.options.publish({ kind: "npm", name: preview.name, version: preview.version, installation: this.installation! }, this.target, manifest.id);
    this.directory = null; this.installation = null;
    this.operation!.blockedBuilds = []; this.operation!.phase = "succeeded";
  }
  private cleanup(): void {
    if (this.directory) rmSync(this.directory, { recursive: true, force: true });
    this.directory = null; this.installation = null;
  }
}

/** Call at a fresh startup, before plugin imports. Running installations are never reclaimed mid-session. */
export function collectManagedInstallations(npmRoot: string, retained: ReadonlySet<string>): void {
  const root = join(npmRoot, applicationStorage.pluginInstallationsDirectory);
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !installationId.test(entry.name) || retained.has(entry.name)) continue;
    const directory = join(root, entry.name);
    if (existsSync(join(directory, installationFile))) rmSync(directory, { recursive: true, force: true });
  }
}
