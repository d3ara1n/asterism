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

function toJsonValue(value: unknown, seen = new WeakSet<object>()): Json | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  if (typeof value === "object") {
    if (seen.has(value)) return failure("invalid_skill", "Skill frontmatter cannot contain circular references.");
    seen.add(value);
    try {
      if (Array.isArray(value)) return value.map(item => toJsonValue(item, seen) ?? null);
      if (value instanceof Set) return [...value].map(item => toJsonValue(item, seen) ?? null);
      if (value instanceof Map) {
        const out: Record<string, Json> = {};
        for (const [key, item] of value.entries()) {
          const converted = toJsonValue(item, seen);
          if (converted !== undefined) out[String(key)] = converted;
        }
        return out;
      }
      const out: Record<string, Json> = {};
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        const converted = toJsonValue(item, seen);
        if (converted !== undefined) out[key] = converted;
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }
  return String(value);
}
function toJsonRecord(value: Record<string, unknown>): Record<string, Json> {
  const seen = new WeakSet<object>([value]);
  const out: Record<string, Json> = {};
  for (const [key, item] of Object.entries(value)) {
    const converted = toJsonValue(item, seen);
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
  if (typeof value !== "object" || Array.isArray(value) || value instanceof Date || value instanceof Set || value instanceof Map)
    return failure("invalid_skill", 'Skill frontmatter field "metadata" must be a mapping of string keys to scalar values.');
  const entries: [string, string][] = [];
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined || item === null) continue;
    if (typeof item === "string") entries.push([key, item]);
    else if (typeof item === "number" || typeof item === "boolean") entries.push([key, String(item)]);
    else return failure("invalid_skill", `Skill frontmatter field "metadata.${key}" must be a string, number, or boolean.`);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}
function optionalFrontmatter(record: Record<string, unknown>): Record<string, Json> | undefined {
  const value = record.frontmatter;
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value) || value instanceof Date || value instanceof Set || value instanceof Map)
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
function finalizeSource(source: AgentSource, listing: AgentSkillListing, isDisabled?: (sourceId: string, name: string) => boolean): AgentSkillSource {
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
      const entry = normalizeEntry(raw);
      normalized.push({
        ...entry,
        source: { ...stampedSource },
        enabled: !(isDisabled?.(stampedSource.id, entry.name) ?? false),
      });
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

export interface SkillEnablementStore {
  disabledSkills(): readonly { readonly source: string; readonly name: string }[];
  setSkillEnabled(source: string, name: string, enabled: boolean): void;
}

const skillDisableKey = (source: string, name: string): string => `${source}\u0000${name}`;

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
  readonly resource: ResourceRef;
  readonly dataKey: string;
  readonly provider: AgentSkillProvider;
  readonly source: AgentSkillSource;
}

interface CachedResourceDirectory {
  readonly plugins: Set<string>;
  readonly resources: Map<string, { readonly ref: ResourceRef; readonly dataKey: string }>;
  readonly source: AgentSkillSource;
}

function resourceSourceId(declarationId: string, resource: ResourceRef, contribution: ResourceSkillContribution): string {
  const suffix = contribution.id?.trim();
  if (suffix) return `${declarationId}:${resource.id}:${suffix}`;
  if ("directory" in contribution) return contribution.directory;
  return `${declarationId}:${resource.id}`;
}

function matchesDeclarationSource(declarationId: string, resourceId: string, sourceId: string): boolean {
  const base = `${declarationId}:${resourceId}`;
  return sourceId === base || sourceId.startsWith(`${base}:`);
}

function resourceRefKey(resource: ResourceRef): string {
  return `${resource.sessionId}\u0000${resource.id}\u0000${resource.kind}`;
}

function providerCacheKey(declarationId: string, resource: ResourceRef, sourceId: string): string {
  return `${declarationId}\u0000${resource.sessionId}\u0000${resource.id}\u0000${sourceId}`;
}

function abortRejection(signal: AbortSignal): Promise<never> {
  try { signal.throwIfAborted(); }
  catch (error) { return Promise.reject(error); }
  return Promise.reject(signal.reason);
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
  private resourceDirectoryCache = new Map<string, CachedResourceDirectory>();
  private resourceProviderCache = new Map<string, CachedResourceProvider>();
  private snapshotResolver?: ResourceSnapshotResolver;
  private listeners = new Set<() => void>();
  private disabled = new Set<string>();
  private readonly enablement?: SkillEnablementStore;
  constructor(userDirectories: readonly string[], enablement?: SkillEnablementStore) {
    this.enablement = enablement;
    if (enablement) {
      for (const item of enablement.disabledSkills()) this.disabled.add(skillDisableKey(item.source, item.name));
    }
    for (const directory of userDirectories) {
      this.sources.set(directory, {
        source: { id: directory, plugin: null, directory },
        provider: createDirectorySkillProvider(directory),
      });
    }
  }
  private isDisabled(source: string, name: string): boolean {
    return this.disabled.has(skillDisableKey(source, name));
  }
  private withEnablement(snapshot: AgentSkillSource): AgentSkillSource {
    return {
      ...snapshot,
      skills: snapshot.skills.map(skill => ({ ...skill, enabled: !this.isDisabled(snapshot.id, skill.name) })),
    };
  }
  setEnabled(source: string, name: string, enabled: boolean): AgentSkillSource[] {
    const current = this.snapshotMap.get(source);
    const existing = current?.skills.find(skill => skill.name === name);
    if (!current || !existing) {
      return failure("skill_not_found", `Skill "${name}" is absent from source "${source}".`);
    }
    if (existing.enabled === enabled) return this.snapshots;
    this.enablement?.setSkillEnabled(source, name, enabled);
    const key = skillDisableKey(source, name);
    if (enabled) this.disabled.delete(key);
    else this.disabled.add(key);
    this.snapshotMap.set(source, {
      ...current,
      skills: current.skills.map(skill => skill.name === name ? { ...skill, enabled } : skill),
    });
    this.rebuildSnapshots();
    for (const listener of this.listeners) listener();
    return this.snapshots;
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
    let snapshotChanged = false;
    for (const [id, entry] of this.sources) {
      if (entry.source.plugin !== plugin) continue;
      entry.pending?.abort();
      try { entry.unsubscribe?.(); } catch { /* cleanup failure does not block removal */ }
      this.sources.delete(id);
      this.sourceVersions.delete(id);
      if (this.snapshotMap.delete(id)) snapshotChanged = true;
    }
    for (const [id, provider] of this.resourceProviders) {
      if (provider.plugin === plugin) this.resourceProviders.delete(id);
    }
    for (const [key, cached] of this.resourceProviderCache) {
      if (cached.plugin === plugin) this.resourceProviderCache.delete(key);
    }
    for (const [dir, cached] of this.resourceDirectoryCache) {
      cached.plugins.delete(plugin);
      if (cached.plugins.size === 0) this.resourceDirectoryCache.delete(dir);
    }
    for (const [id, block] of this.blocks) if (block.plugin === plugin) this.blocks.delete(id);
    if (snapshotChanged) {
      this.rebuildSnapshots();
      for (const listener of this.listeners) listener();
    }
  }
  skills(): AgentSkillSource[] { return this.snapshots; }
  private pruneResourceCaches(knownSnapshots: readonly ResourceSnapshot[]) {
    if (!this.snapshotResolver || (!this.resourceProviderCache.size && !this.resourceDirectoryCache.size)) return;
    const known = new Map<string, string>();
    for (const snapshot of knownSnapshots) known.set(resourceRefKey(snapshot.ref), JSON.stringify(snapshot.data));
    const missingRefs = new Map<string, ResourceRef>();
    for (const cached of this.resourceProviderCache.values()) {
      const key = resourceRefKey(cached.resource);
      if (!known.has(key)) missingRefs.set(key, cached.resource);
    }
    for (const cached of this.resourceDirectoryCache.values()) {
      for (const [key, entry] of cached.resources) {
        if (!known.has(key)) missingRefs.set(key, entry.ref);
      }
    }
    if (missingRefs.size > 0) {
      for (const snapshot of this.snapshotResolver([...missingRefs.values()])) {
        known.set(resourceRefKey(snapshot.ref), JSON.stringify(snapshot.data));
      }
    }
    for (const [key, cached] of this.resourceProviderCache) {
      const activeDataKey = known.get(resourceRefKey(cached.resource));
      if (activeDataKey === undefined || activeDataKey !== cached.dataKey) {
        this.resourceProviderCache.delete(key);
      }
    }
    for (const [dir, cached] of this.resourceDirectoryCache) {
      for (const [key, entry] of cached.resources) {
        const activeDataKey = known.get(key);
        if (activeDataKey === undefined || activeDataKey !== entry.dataKey) {
          cached.resources.delete(key);
        }
      }
      if (cached.resources.size === 0) this.resourceDirectoryCache.delete(dir);
    }
  }
  async forResources(resources: readonly ResourceRef[], signal: AbortSignal = new AbortController().signal): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    if (!this.snapshotResolver || !this.resourceProviders.size) return [];
    const snapshots = resources.length ? this.snapshotResolver(resources) : [];
    this.pruneResourceCaches(snapshots);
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
    const dataKey = JSON.stringify(snapshot.data);
    const refKey = resourceRefKey(snapshot.ref);
    const byId = new Map<string, AgentSkillSource>();
    const sources: AgentSkillSource[] = [];
    for (const contribution of contributions) {
      signal.throwIfAborted();
      const id = resourceSourceId(declaration.id, snapshot.ref, contribution);
      const existing = byId.get(id);
      if (existing) {
        existing.issues.push({
          file: id,
          message: `Duplicate resource skill source: ${id}. Assign distinct contribution ids within a resource skill declaration.`,
        });
        continue;
      }
      const cache = contribution.cache ?? ("directory" in contribution ? "until-refresh" : "live");
      if ("directory" in contribution) {
        const stamped: AgentSource = { id, plugin: declaration.plugin, directory: contribution.directory, resource: { ...snapshot.ref } };
        let entry: AgentSkillSource;
        if (cache === "until-refresh") {
          let cached = this.resourceDirectoryCache.get(contribution.directory);
          if (!cached) {
            cached = {
              plugins: new Set([declaration.plugin]),
              resources: new Map([[refKey, { ref: { ...snapshot.ref }, dataKey }]]),
              source: finalizeSource({ id: contribution.directory, plugin: null, directory: contribution.directory }, scanDirectory(contribution.directory, signal)),
            };
            this.resourceDirectoryCache.set(contribution.directory, cached);
          } else {
            cached.plugins.add(declaration.plugin);
            cached.resources.set(refKey, { ref: { ...snapshot.ref }, dataKey });
          }
          entry = {
            ...stamped,
            skills: cached.source.skills.map(skill => ({ ...skill, source: { ...stamped } })),
            issues: cached.source.issues.map(issue => ({ ...issue })),
          };
        } else {
          entry = finalizeSource(stamped, scanDirectory(contribution.directory, signal));
        }
        byId.set(id, entry);
        sources.push(entry);
      } else {
        const key = providerCacheKey(declaration.id, snapshot.ref, id);
        if (cache === "until-refresh") {
          const cached = this.resourceProviderCache.get(key);
          if (cached && cached.dataKey === dataKey) {
            const entry: AgentSkillSource = {
              ...cached.source,
              issues: cached.source.issues.map(issue => ({ ...issue })),
            };
            byId.set(id, entry);
            sources.push(entry);
            continue;
          }
        } else {
          this.resourceProviderCache.delete(key);
        }
        const source: AgentSource = { id, plugin: declaration.plugin, resource: { ...snapshot.ref } };
        let entry: AgentSkillSource;
        try {
          const listing = await contribution.provider.list(signal);
          signal.throwIfAborted();
          const finalized = finalizeSource(source, listing);
          if (cache === "until-refresh") {
            this.resourceProviderCache.set(key, {
              plugin: declaration.plugin,
              resource: { ...snapshot.ref },
              dataKey,
              provider: contribution.provider,
              source: finalized,
            });
          }
          entry = { ...finalized, issues: finalized.issues.map(issue => ({ ...issue })) };
        } catch (error) {
          if (signal.aborted) throw error;
          entry = { ...source, skills: [], issues: [{ file: id, message: error instanceof Error ? error.message : String(error) }] };
        }
        byId.set(id, entry);
        sources.push(entry);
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
    const disabled = (sourceId: string, name: string) => this.isDisabled(sourceId, name);
    try {
      const outcome = entry.provider.list(signal);
      if (outcome instanceof Promise) {
        return outcome.then(
          listing => finalizeSource(entry.source, listing, disabled),
          error => {
            if (signal.aborted) throw error;
            return { ...entry.source, skills: [], issues: [{ file: entry.source.directory ?? entry.source.id, message: error instanceof Error ? error.message : String(error) }] };
          },
        );
      }
      return finalizeSource(entry.source, outcome, disabled);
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
    let snapshot: AgentSkillSource;
    try {
      snapshot = await this.listSource(entry, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      throw error;
    } finally {
      if (entry.pending === controller) entry.pending = undefined;
    }
    if (controller.signal.aborted || this.sources.get(id) !== entry || this.sourceVersions.get(id) !== version) return;
    this.snapshotMap.set(id, this.withEnablement(snapshot));
    this.rebuildSnapshots();
    for (const listener of this.listeners) listener();
  }
  refresh(signal: AbortSignal): Promise<AgentSkillSource[]> {
    if (signal.aborted) return abortRejection(signal);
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
    try {
      for (const [id, entry] of entries) {
        signal.throwIfAborted();
        const outcome = this.listSource(entry, signal);
        if (outcome instanceof Promise) asyncPending = true;
        resolved.push({ id, outcome });
      }
      signal.throwIfAborted();
      if (!asyncPending) {
        let updated = false;
        for (const { id, outcome } of resolved) {
          if (this.sources.has(id) && this.sourceVersions.get(id) === version) {
            this.snapshotMap.set(id, this.withEnablement(outcome as AgentSkillSource));
            updated = true;
          }
        }
        if (updated || entries.length === 0) {
          this.rebuildSnapshots();
          for (const listener of this.listeners) listener();
        }
        return Promise.resolve(this.snapshots);
      }
    } catch (error) {
      for (const { outcome } of resolved) {
        if (outcome instanceof Promise) outcome.catch(() => {});
      }
      return Promise.reject(error);
    }
    // Seed synchronous sources only before any initial snapshot exists; preserve existing full snapshots across later refreshes.
    if (this.snapshots.length === 0) {
      let seeded = false;
      for (const { id, outcome } of resolved) {
        if (!(outcome instanceof Promise) && this.sources.has(id) && this.sourceVersions.get(id) === version) {
          this.snapshotMap.set(id, this.withEnablement(outcome));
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
          this.snapshotMap.set(id, this.withEnablement(snapshot));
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
      if (!this.snapshotResolver) return failure("skill_not_found", `Skill "${skill.name}" is unavailable.`);
      const [snapshot] = this.snapshotResolver([skill.source.resource]);
      if (!snapshot) return failure("skill_not_found", `Skill "${skill.name}" is absent from resource "${skill.source.resource.id}".`);
      if (skill.directory && skill.source.directory) {
        return decode(await readFile(skillFile(skill.directory, path), { signal }));
      }
      const dataKey = JSON.stringify(snapshot.data);
      // Fast path for cached resource virtual providers (avoids re-running declaration.resolve).
      for (const declaration of this.resourceProviders.values()) {
        if (declaration.kind !== snapshot.ref.kind) continue;
        if (skill.source.plugin !== null && declaration.plugin !== skill.source.plugin) continue;
        const key = providerCacheKey(declaration.id, snapshot.ref, skill.source.id);
        const cached = this.resourceProviderCache.get(key);
        if (cached) {
          if (cached.dataKey === dataKey) return validateText(await cached.provider.read(skill, path, signal));
          this.resourceProviderCache.delete(key);
        }
      }
      let lastResolveError: unknown;
      for (const declaration of this.resourceProviders.values()) {
        if (declaration.kind !== snapshot.ref.kind) continue;
        if (skill.source.plugin !== null && declaration.plugin !== skill.source.plugin) continue;
        if (!matchesDeclarationSource(declaration.id, snapshot.ref.id, skill.source.id)) continue;
        let contributions: readonly ResourceSkillContribution[];
        try {
          contributions = await declaration.resolve(snapshot, {
            get object() { return declaration.reader(snapshot); },
            signal,
          });
          signal.throwIfAborted();
        } catch (error) {
          if (signal.aborted) throw error;
          lastResolveError = error;
          continue;
        }
        const match = contributions.find(contribution =>
          "provider" in contribution && resourceSourceId(declaration.id, snapshot.ref, contribution) === skill.source.id);
        if (match && "provider" in match) {
          return validateText(await match.provider.read(skill, path, signal));
        }
      }
      if (lastResolveError !== undefined) {
        const message = lastResolveError instanceof Error ? lastResolveError.message : String(lastResolveError);
        return failure("skill_not_found", `Skill "${skill.name}" could not be resolved from resource "${skill.source.resource.id}": ${message}`);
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
