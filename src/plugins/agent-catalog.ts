import { isUtf8 } from "node:buffer";
import { pathWithin } from "../storage/paths.ts";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parseDocument } from "yaml";
import type { Json } from "@asterism-app/sdk/contracts";
import {
  PluginApiError,
  type AgentCatalog,
  type AgentInstruction,
  type AgentInstructionDeclaration,
  type AgentSkill,
  type AgentSkillDeclaration,
  type AgentSkillEntry,
  type AgentSkillIssue,
  type AgentSkillListing,
  type AgentSkillProvider,
  type AgentSkillSource,
  type AgentSource,
  type ObjectReader,
  type ResourceRef,
  type ResourceSkillContribution,
  type ResourceSkillDeclaration,
  type ResourceSnapshot,
} from "@asterism-app/sdk/runtime";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const within = (root: string, path: string) => pathWithin(root, path) !== null;
const failure = (reason: string, message: string): never => { throw new PluginApiError("rejected", message, reason); };

function validateRelativeSkillPath(path: string) {
  if (!path || isAbsolute(path) || path.includes("\0"))
    return failure("invalid_skill_path", "path is a relative file path within the selected skill package.");
  if (path.split(/[\\/]/).includes(".."))
    return failure("outside_skill", "path resolves outside the selected skill package. Relative paths are based on its directory.");
}
function skillFile(directory: string, path: string): string {
  validateRelativeSkillPath(path);
  const candidate = resolve(directory, path);
  if (!within(directory, candidate)) return failure("outside_skill", "path resolves outside the selected skill package. Relative paths are based on its directory.");
  const actual = realpathSync(candidate);
  if (!within(directory, actual)) return failure("outside_skill", "The file's symbolic link resolves outside the selected skill package.");
  const info = statSync(actual);
  if (!info.isFile()) return failure("not_file", "The target requires a regular UTF-8 text file.");
  if (info.size > MAX_TEXT_BYTES) return failure("file_too_large", "The target exceeds the 8 MiB text file limit.");
  return actual;
}
const MAX_TEXT_BYTES = 8 * 1024 * 1024;
/** The same text format as Builtin's filesystem reads: valid UTF-8 without control bytes or a PDF header; a BOM is preserved. */
function decode(bytes: Buffer): string {
  if (bytes.length > MAX_TEXT_BYTES) return failure("file_too_large", "The target exceeds the 8 MiB text file limit.");
  if (!isUtf8(bytes) || bytes.subarray(0, 5).toString("ascii") === "%PDF-" || bytes.some(byte => byte < 9 || (byte > 13 && byte < 32)))
    return failure("unsupported_text", "The content format differs from the supported UTF-8 text format.");
  return bytes.toString("utf8");
}
function validateText(value: unknown): string {
  if (typeof value !== "string") return failure("unsupported_text", "The skill provider did not return UTF-8 text.");
  if (Buffer.byteLength(value, "utf8") > MAX_TEXT_BYTES) return failure("file_too_large", "The target exceeds the 8 MiB text file limit.");
  return value;
}

function toJsonValue(value: unknown): Json | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  if (Array.isArray(value)) return value.map(item => toJsonValue(item) ?? null);
  if (typeof value === "object") {
    const out: Record<string, Json> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const converted = toJsonValue(item);
      if (converted !== undefined) out[key] = converted;
    }
    return out;
  }
  return String(value);
}
function toJsonRecord(value: Record<string, unknown>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, item] of Object.entries(value)) {
    const converted = toJsonValue(item);
    if (converted !== undefined) out[key] = converted;
  }
  return out;
}

type SkillFrontmatter = Omit<AgentSkillEntry, "directory">;
function optionalString(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return failure("invalid_skill", `Skill frontmatter field "${field}" must be a string.`);
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}
function optionalAllowedTools(record: Record<string, unknown>): string | undefined {
  const value = record["allowed-tools"];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      if (typeof item !== "string" || !item.trim())
        return failure("invalid_skill", 'Skill frontmatter field "allowed-tools" must be a string or an array of non-empty strings.');
      parts.push(item.trim());
    }
    return parts.length ? parts.join(" ") : undefined;
  }
  return failure("invalid_skill", 'Skill frontmatter field "allowed-tools" must be a string or an array of non-empty strings.');
}
function optionalBoolean(record: Record<string, unknown>, field: string): boolean | undefined {
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") return failure("invalid_skill", `Skill frontmatter field "${field}" must be a boolean.`);
  return value;
}
function optionalMetadata(record: Record<string, unknown>): Record<string, string> | undefined {
  const value = record.metadata;
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value))
    return failure("invalid_skill", 'Skill frontmatter field "metadata" must be a mapping of string keys to scalar values.');
  const entries: [string, string][] = [];
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string") entries.push([key, item]);
    else if (typeof item === "number" || typeof item === "boolean") entries.push([key, String(item)]);
    else return failure("invalid_skill", `Skill frontmatter field "metadata.${key}" must be a string, number, or boolean.`);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}
function optionalFrontmatter(record: Record<string, unknown>): Record<string, Json> | undefined {
  const value = record.frontmatter;
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value))
    return failure("invalid_skill", 'Skill field "frontmatter" must be a JSON object.');
  const out = toJsonRecord(value as Record<string, unknown>);
  return Object.keys(out).length ? out : undefined;
}
function assignOptionalFields(record: Record<string, unknown>, target: SkillFrontmatter): void {
  const license = optionalString(record, "license");
  if (license !== undefined) target.license = license;
  const compatibility = optionalString(record, "compatibility");
  if (compatibility !== undefined) target.compatibility = compatibility;
  const metadata = optionalMetadata(record);
  if (metadata !== undefined) target.metadata = metadata;
  const allowedTools = optionalAllowedTools(record);
  if (allowedTools !== undefined) target["allowed-tools"] = allowedTools;
  const disableModelInvocation = optionalBoolean(record, "disable-model-invocation");
  if (disableModelInvocation !== undefined) target["disable-model-invocation"] = disableModelInvocation;
}

const frontmatterPattern = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;
export function parseSkillMetadata(text: string): SkillFrontmatter {
  const frontmatter = frontmatterPattern.exec(text);
  if (!frontmatter || frontmatter.index !== 0) return failure("invalid_skill", "SKILL.md requires YAML frontmatter enclosed by --- lines.");
  const document = parseDocument(frontmatter[1]);
  if (document.errors.length) return failure("invalid_skill", document.errors.map(error => error.message).join("\n"));
  const parsed = document.toJS();
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return failure("invalid_skill", "Skill frontmatter must be a YAML mapping.");
  const record = parsed as Record<string, unknown>;
  if (typeof record.name !== "string" || !record.name.trim() || typeof record.description !== "string" || !record.description.trim())
    return failure("invalid_skill", "Skill frontmatter requires non-empty string fields: name and description.");
  const result: SkillFrontmatter = { name: record.name.trim(), description: record.description.trim() };
  assignOptionalFields(record, result);
  const raw = toJsonRecord(record);
  if (Object.keys(raw).length) result.frontmatter = raw;
  return result;
}
function scanDirectory(directory: string, signal: AbortSignal): AgentSkillListing {
  signal.throwIfAborted();
  const skills: AgentSkillEntry[] = [];
  const issues: AgentSkillIssue[] = [];
  let entries;
  try { entries = readdirSync(directory, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") issues.push({ file: directory, message: String(error) });
    return { skills, issues };
  }
  for (const entry of entries.sort((a, b) => compare(a.name, b.name))) {
    signal.throwIfAborted();
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const location = join(directory, entry.name);
    try {
      const resolved = realpathSync(location);
      if (!statSync(resolved).isDirectory() || !readdirSync(resolved).includes("SKILL.md")) continue;
      const metadata = parseSkillMetadata(decode(readFileSync(skillFile(resolved, "SKILL.md"))));
      skills.push({ ...metadata, directory: resolved });
    } catch (error) {
      issues.push({ file: join(location, "SKILL.md"), message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { skills, issues };
}
function normalizeEntry(entry: AgentSkillEntry): AgentSkillEntry {
  const record = entry as unknown as Record<string, unknown>;
  if (!entry || typeof entry !== "object" || typeof record.name !== "string" || !record.name.trim()
    || typeof record.description !== "string" || !record.description.trim())
    return failure("invalid_skill", "Skill entry requires non-empty string fields: name and description.");
  const result: AgentSkillEntry = { name: record.name.trim(), description: record.description.trim() };
  const directory = optionalString(record, "directory");
  if (directory !== undefined) result.directory = directory;
  assignOptionalFields(record, result);
  const frontmatter = optionalFrontmatter(record);
  if (frontmatter !== undefined) result.frontmatter = frontmatter;
  return result;
}
function finalizeSource(source: AgentSource, listing: AgentSkillListing): AgentSkillSource {
  const stampedSource: AgentSource = {
    id: source.id,
    plugin: source.plugin,
    ...(source.directory !== undefined ? { directory: source.directory } : {}),
    ...(source.resource !== undefined ? { resource: { ...source.resource } } : {}),
  };
  const issues: AgentSkillIssue[] = (listing.issues ?? []).map(issue => ({ file: issue.file, message: issue.message }));
  const normalized: AgentSkill[] = [];
  for (const raw of listing.skills) {
    try {
      normalized.push({ ...normalizeEntry(raw), source: { ...stampedSource } });
    } catch (error) {
      const label = typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : source.directory ?? source.id;
      issues.push({ file: label, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const counts = new Map<string, number>();
  for (const skill of normalized) counts.set(skill.name, (counts.get(skill.name) ?? 0) + 1);
  const skills = normalized.filter(skill => {
    if (counts.get(skill.name) === 1) return true;
    issues.push({
      file: skill.directory ? join(skill.directory, "SKILL.md") : `${source.id}:${skill.name}`,
      message: `Duplicate skill name: ${skill.name}. Each skill name identifies one package within a source.`,
    });
    return false;
  }).sort((a, b) => compare(a.name, b.name));
  return { ...stampedSource, skills, issues };
}

/** Canonical filesystem-backed skill provider with frontmatter parsing and symlink containment. */
export function createDirectorySkillProvider(directory: string): AgentSkillProvider {
  let known: Map<string, string> | null = null;
  const index = (listing: AgentSkillListing) => {
    const finalized = finalizeSource({ id: directory, plugin: null, directory }, listing);
    known = new Map(finalized.skills.flatMap(skill => skill.directory ? [[skill.name, skill.directory] as const] : []));
  };
  return {
    list(signal) {
      const listing = scanDirectory(directory, signal);
      index(listing);
      return listing;
    },
    async read(skill, path, signal) {
      signal.throwIfAborted();
      if (skill.directory) return decode(await readFile(skillFile(skill.directory, path), { signal }));
      if (known === null) index(scanDirectory(directory, signal));
      const skillDir = known!.get(skill.name);
      if (!skillDir) return failure("skill_not_found", `Skill "${skill.name}" is absent from directory "${directory}".`);
      return decode(await readFile(skillFile(skillDir, path), { signal }));
    },
  };
}

/** SKILL.md instructions without the leading frontmatter, whose metadata the catalog already carries; text without frontmatter is returned unchanged. */
export function skillDocumentBody(text: string): string {
  const frontmatter = frontmatterPattern.exec(text);
  if (!frontmatter || frontmatter.index !== 0) return text;
  return text.slice(frontmatter[0].length).replace(/^\r?\n/, "");
}

/** Skill directory of the current OS user. */
export const userSkillDirectory = () => join(homedir(), ".agents", "skills");

export type ResourceSnapshotResolver = (resources: readonly ResourceRef[]) => readonly ResourceSnapshot[];

interface RegisteredSource {
  readonly source: AgentSource;
  readonly provider: AgentSkillProvider;
  unsubscribe?: () => void;
  pending?: AbortController;
}

interface RegisteredResourceSkill {
  readonly id: string;
  readonly plugin: string;
  readonly kind: string;
  readonly resolve: ResourceSkillDeclaration["resolve"];
  readonly reader: (snapshot: ResourceSnapshot) => ObjectReader;
}

interface CachedResourceProvider {
  readonly plugin: string;
  readonly provider: AgentSkillProvider;
  readonly source: AgentSkillSource;
}

function resourceSourceId(declarationId: string, resource: ResourceRef, contribution: ResourceSkillContribution): string {
  if (contribution.id) return `${declarationId}:${resource.id}:${contribution.id}`;
  if ("directory" in contribution) return contribution.directory;
  return `${declarationId}:${resource.id}`;
}

function providerCacheKey(declarationId: string, resource: ResourceRef, sourceId: string): string {
  return `${declarationId}\u0000${resource.sessionId}\u0000${resource.id}\u0000${sourceId}`;
}

/** Host collection preserves all sources; priority and prompt projection belong to consumers. */
export class AgentCatalogService implements AgentCatalog {
  private sources = new Map<string, RegisteredSource>();
  private sourceVersions = new Map<string, number>();
  private resourceProviders = new Map<string, RegisteredResourceSkill>();
  private blocks = new Map<string, AgentInstruction>();
  private snapshots: AgentSkillSource[] = [];
  private snapshotMap = new Map<string, AgentSkillSource>();
  private refreshVersion = 0;
  private resourceDirectoryCache = new Map<string, AgentSkillSource>();
  private resourceProviderCache = new Map<string, CachedResourceProvider>();
  private snapshotResolver?: ResourceSnapshotResolver;
  private listeners = new Set<() => void>();
  constructor(userDirectories: readonly string[]) {
    for (const directory of userDirectories) {
      this.sources.set(directory, {
        source: { id: directory, plugin: null, directory },
        provider: createDirectorySkillProvider(directory),
      });
    }
  }
  bindResources(resolver: ResourceSnapshotResolver) {
    this.snapshotResolver = resolver;
  }
  register(
    plugin: string,
    assets: { path(value: string): string },
    skills: readonly AgentSkillDeclaration[],
    instructions: readonly AgentInstructionDeclaration[],
    resourceSkills: readonly ResourceSkillDeclaration[] = [],
    reader: (snapshot: ResourceSnapshot) => ObjectReader = () => {
      throw new PluginApiError("unavailable", "Object reader is unavailable outside a session runtime.");
    },
  ) {
    for (const declaration of skills) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.sources.has(id)) throw new PluginApiError("conflict", `Duplicate or empty skill source: ${id}`);
      const entry: RegisteredSource = "path" in declaration
        ? (() => {
            const directory = assets.path(declaration.path);
            return { source: { id, plugin, directory }, provider: createDirectorySkillProvider(directory) };
          })()
        : { source: { id, plugin }, provider: declaration.provider };
      this.sources.set(id, entry);
      if (entry.provider.subscribe) {
        entry.unsubscribe = entry.provider.subscribe(() => { void this.refreshSource(id); });
      }
    }
    for (const declaration of resourceSkills) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.resourceProviders.has(id))
        throw new PluginApiError("conflict", `Duplicate or empty resource skill provider: ${id}`);
      this.resourceProviders.set(id, { id, plugin, kind: declaration.kind, resolve: declaration.resolve, reader });
    }
    for (const declaration of instructions) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.blocks.has(id)) throw new PluginApiError("conflict", `Duplicate or empty instruction: ${id}`);
      this.blocks.set(id, { id, plugin, text: declaration.text });
    }
  }
  remove(plugin: string) {
    for (const [id, entry] of this.sources) {
      if (entry.source.plugin !== plugin) continue;
      entry.pending?.abort();
      try { entry.unsubscribe?.(); } catch { /* cleanup failure does not block removal */ }
      this.sources.delete(id);
      this.sourceVersions.delete(id);
      this.snapshotMap.delete(id);
    }
    for (const [id, provider] of this.resourceProviders) {
      if (provider.plugin === plugin) this.resourceProviders.delete(id);
    }
    for (const [key, cached] of this.resourceProviderCache) {
      if (cached.plugin === plugin) this.resourceProviderCache.delete(key);
    }
    for (const [id, block] of this.blocks) if (block.plugin === plugin) this.blocks.delete(id);
    this.rebuildSnapshots();
  }
  skills(): AgentSkillSource[] { return this.snapshots; }
  async forResources(resources: readonly ResourceRef[], signal: AbortSignal = new AbortController().signal): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    if (!resources.length || !this.snapshotResolver || !this.resourceProviders.size) return [];
    const snapshots = this.snapshotResolver(resources);
    if (!snapshots.length) return [];
    const tasks: Promise<AgentSkillSource[]>[] = [];
    for (const snapshot of snapshots) {
      for (const declaration of this.resourceProviders.values()) {
        if (declaration.kind !== snapshot.ref.kind) continue;
        tasks.push(this.resolveResourceDeclaration(declaration, snapshot, signal));
      }
    }
    const results = await Promise.all(tasks);
    signal.throwIfAborted();
    return results.flat();
  }
  private async resolveResourceDeclaration(
    declaration: RegisteredResourceSkill,
    snapshot: ResourceSnapshot,
    signal: AbortSignal,
  ): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    let contributions: readonly ResourceSkillContribution[];
    try {
      contributions = await declaration.resolve(snapshot, {
        get object() { return declaration.reader(snapshot); },
        signal,
      });
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) throw error;
      const id = `${declaration.id}:${snapshot.ref.id}`;
      const source: AgentSource = { id, plugin: declaration.plugin, resource: { ...snapshot.ref } };
      return [{ ...source, skills: [], issues: [{ file: id, message: error instanceof Error ? error.message : String(error) }] }];
    }
    const seen = new Set<string>();
    const sources: AgentSkillSource[] = [];
    for (const contribution of contributions) {
      signal.throwIfAborted();
      const id = resourceSourceId(declaration.id, snapshot.ref, contribution);
      if (seen.has(id)) continue;
      seen.add(id);
      const cache = contribution.cache ?? ("directory" in contribution ? "until-refresh" : "live");
      if ("directory" in contribution) {
        const stamped: AgentSource = { id, plugin: declaration.plugin, directory: contribution.directory, resource: { ...snapshot.ref } };
        if (cache === "until-refresh") {
          let cached = this.resourceDirectoryCache.get(contribution.directory);
          if (!cached) {
            cached = finalizeSource({ id: contribution.directory, plugin: null, directory: contribution.directory }, scanDirectory(contribution.directory, signal));
            this.resourceDirectoryCache.set(contribution.directory, cached);
          }
          sources.push({
            ...stamped,
            skills: cached.skills.map(skill => ({ ...skill, source: { ...stamped } })),
            issues: cached.issues.map(issue => ({ ...issue })),
          });
        } else {
          sources.push(finalizeSource(stamped, scanDirectory(contribution.directory, signal)));
        }
      } else {
        const key = providerCacheKey(declaration.id, snapshot.ref, id);
        if (cache === "until-refresh") {
          const cached = this.resourceProviderCache.get(key);
          if (cached) {
            sources.push(cached.source);
            continue;
          }
        }
        const source: AgentSource = { id, plugin: declaration.plugin, resource: { ...snapshot.ref } };
        try {
          const listing = await contribution.provider.list(signal);
          signal.throwIfAborted();
          const finalized = finalizeSource(source, listing);
          if (cache === "until-refresh") {
            this.resourceProviderCache.set(key, { plugin: declaration.plugin, provider: contribution.provider, source: finalized });
          }
          sources.push(finalized);
        } catch (error) {
          if (signal.aborted) throw error;
          sources.push({ ...source, skills: [], issues: [{ file: id, message: error instanceof Error ? error.message : String(error) }] });
        }
      }
    }
    return sources;
  }
  instructions(): AgentInstruction[] { return [...this.blocks.values()]; }
  private rebuildSnapshots() {
    const next: AgentSkillSource[] = [];
    for (const id of this.sources.keys()) {
      const snapshot = this.snapshotMap.get(id);
      if (snapshot) next.push(snapshot);
    }
    this.snapshots = next;
  }
  private listSource(entry: RegisteredSource, signal: AbortSignal): AgentSkillSource | Promise<AgentSkillSource> {
    try {
      const outcome = entry.provider.list(signal);
      if (outcome instanceof Promise) {
        return outcome.then(
          listing => finalizeSource(entry.source, listing),
          error => {
            if (signal.aborted) throw error;
            return { ...entry.source, skills: [], issues: [{ file: entry.source.directory ?? entry.source.id, message: error instanceof Error ? error.message : String(error) }] };
          },
        );
      }
      return finalizeSource(entry.source, outcome);
    } catch (error) {
      if (signal.aborted) throw error;
      return { ...entry.source, skills: [], issues: [{ file: entry.source.directory ?? entry.source.id, message: error instanceof Error ? error.message : String(error) }] };
    }
  }
  private async refreshSource(id: string): Promise<void> {
    const entry = this.sources.get(id);
    if (!entry) return;
    entry.pending?.abort();
    const controller = new AbortController();
    entry.pending = controller;
    const version = ++this.refreshVersion;
    this.sourceVersions.set(id, version);
    try {
      const snapshot = await this.listSource(entry, controller.signal);
      if (controller.signal.aborted || this.sources.get(id) !== entry || this.sourceVersions.get(id) !== version) return;
      this.snapshotMap.set(id, snapshot);
      this.rebuildSnapshots();
      for (const listener of this.listeners) listener();
    } catch {
      /* abort or superseded refresh */
    } finally {
      if (entry.pending === controller) entry.pending = undefined;
    }
  }
  refresh(signal: AbortSignal): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    const version = ++this.refreshVersion;
    this.resourceDirectoryCache.clear();
    this.resourceProviderCache.clear();
    const entries = [...this.sources.entries()];
    for (const [id, entry] of entries) {
      entry.pending?.abort();
      entry.pending = undefined;
      this.sourceVersions.set(id, version);
    }
    const resolved: { id: string; outcome: AgentSkillSource | Promise<AgentSkillSource> }[] = [];
    let asyncPending = false;
    for (const [id, entry] of entries) {
      signal.throwIfAborted();
      const outcome = this.listSource(entry, signal);
      if (outcome instanceof Promise) asyncPending = true;
      resolved.push({ id, outcome });
    }
    if (!asyncPending) {
      signal.throwIfAborted();
      let updated = false;
      for (const { id, outcome } of resolved) {
        if (this.sources.has(id) && this.sourceVersions.get(id) === version) {
          this.snapshotMap.set(id, outcome as AgentSkillSource);
          updated = true;
        }
      }
      if (updated || entries.length === 0) {
        this.rebuildSnapshots();
        for (const listener of this.listeners) listener();
      }
      return Promise.resolve(this.snapshots);
    }
    // Seed synchronous sources only before any initial snapshot exists; preserve existing full snapshots across later refreshes.
    if (this.snapshots.length === 0) {
      let seeded = false;
      for (const { id, outcome } of resolved) {
        if (!(outcome instanceof Promise) && this.sources.has(id) && this.sourceVersions.get(id) === version) {
          this.snapshotMap.set(id, outcome);
          seeded = true;
        }
      }
      if (seeded) this.rebuildSnapshots();
    }
    return Promise.all(resolved.map(async ({ id, outcome }) => ({ id, snapshot: await outcome }))).then(items => {
      signal.throwIfAborted();
      let updated = false;
      for (const { id, snapshot } of items) {
        if (this.sources.has(id) && this.sourceVersions.get(id) === version) {
          this.snapshotMap.set(id, snapshot);
          updated = true;
        }
      }
      if (updated) {
        this.rebuildSnapshots();
        for (const listener of this.listeners) listener();
      }
      return this.snapshots;
    });
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async read(skill: AgentSkill, path: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    validateRelativeSkillPath(path);
    if (skill.source.resource) {
      if (skill.directory && skill.source.directory) {
        return decode(await readFile(skillFile(skill.directory, path), { signal }));
      }
      // Fast path for cached resource virtual providers (avoids re-running declaration.resolve).
      for (const declaration of this.resourceProviders.values()) {
        if (declaration.kind !== skill.source.resource.kind) continue;
        if (skill.source.plugin !== null && declaration.plugin !== skill.source.plugin) continue;
        const cached = this.resourceProviderCache.get(providerCacheKey(declaration.id, skill.source.resource, skill.source.id));
        if (cached) return validateText(await cached.provider.read(skill, path, signal));
      }
      if (!this.snapshotResolver) return failure("skill_not_found", `Skill "${skill.name}" is unavailable.`);
      const [snapshot] = this.snapshotResolver([skill.source.resource]);
      if (!snapshot) return failure("skill_not_found", `Skill "${skill.name}" is absent from resource "${skill.source.resource.id}".`);
      for (const declaration of this.resourceProviders.values()) {
        if (declaration.kind !== snapshot.ref.kind) continue;
        if (skill.source.plugin !== null && declaration.plugin !== skill.source.plugin) continue;
        const contributions = await declaration.resolve(snapshot, {
          get object() { return declaration.reader(snapshot); },
          signal,
        });
        signal.throwIfAborted();
        const match = contributions.find(contribution =>
          "provider" in contribution && resourceSourceId(declaration.id, snapshot.ref, contribution) === skill.source.id);
        if (match && "provider" in match) {
          return validateText(await match.provider.read(skill, path, signal));
        }
      }
      return failure("skill_not_found", `Skill "${skill.name}" is absent from resource "${skill.source.resource.id}".`);
    }
    const registered = this.sources.get(skill.source.id);
    if (registered) {
      return validateText(await registered.provider.read(skill, path, signal));
    }
    if (skill.directory) {
      return decode(await readFile(skillFile(skill.directory, path), { signal }));
    }
    return failure("skill_not_found", `Skill "${skill.name}" is absent from source "${skill.source.id}".`);
  }
  parseSkillMetadata(text: string): SkillFrontmatter { return parseSkillMetadata(text); }
  skillDocumentBody(text: string): string { return skillDocumentBody(text); }
  directoryProvider(directory: string): AgentSkillProvider { return createDirectorySkillProvider(directory); }
}
