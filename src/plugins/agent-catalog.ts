import { isUtf8 } from "node:buffer";
import { pathWithin } from "../storage/paths.ts";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parseDocument } from "yaml";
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
  type ResourceRef,
  type ResourceSkillContribution,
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
type SkillFrontmatter = Omit<AgentSkillEntry, "directory">;
function optionalString(record: Record<string, unknown>, field: string): string | undefined {
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return failure("invalid_skill", `Skill frontmatter field "${field}" must be a string.`);
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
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
  const license = optionalString(record, "license");
  if (license !== undefined) result.license = license;
  const compatibility = optionalString(record, "compatibility");
  if (compatibility !== undefined) result.compatibility = compatibility;
  const metadata = optionalMetadata(record);
  if (metadata !== undefined) result.metadata = metadata;
  const allowedTools = optionalString(record, "allowed-tools");
  if (allowedTools !== undefined) result["allowed-tools"] = allowedTools;
  const disableModelInvocation = optionalBoolean(record, "disable-model-invocation");
  if (disableModelInvocation !== undefined) result["disable-model-invocation"] = disableModelInvocation;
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
  const license = optionalString(record, "license");
  if (license !== undefined) result.license = license;
  const compatibility = optionalString(record, "compatibility");
  if (compatibility !== undefined) result.compatibility = compatibility;
  const metadata = optionalMetadata(record);
  if (metadata !== undefined) result.metadata = metadata;
  const allowedTools = optionalString(record, "allowed-tools");
  if (allowedTools !== undefined) result["allowed-tools"] = allowedTools;
  const disableModelInvocation = optionalBoolean(record, "disable-model-invocation");
  if (disableModelInvocation !== undefined) result["disable-model-invocation"] = disableModelInvocation;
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
  return {
    list: signal => scanDirectory(directory, signal),
    async read(name, path, signal) {
      signal.throwIfAborted();
      const listing = finalizeSource({ id: directory, plugin: null, directory }, scanDirectory(directory, signal));
      const skill = listing.skills.find(item => item.name === name);
      if (!skill?.directory) return failure("skill_not_found", `Skill "${name}" is absent from directory "${directory}".`);
      return decode(await readFile(skillFile(skill.directory, path), { signal }));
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

export type ResourceSkillResolver = (
  resources: readonly ResourceRef[],
  signal: AbortSignal,
) => Promise<readonly { resource: ResourceRef; contribution: ResourceSkillContribution }[]>;

interface RegisteredSource {
  readonly source: AgentSource;
  readonly provider: AgentSkillProvider;
  readonly filesystem: boolean;
}

function resourceSourceId(resource: ResourceRef, contribution: ResourceSkillContribution): string {
  if ("directory" in contribution) return contribution.id ? `${resource.id}:${contribution.id}` : contribution.directory;
  return contribution.id ? `${resource.id}:${contribution.id}` : resource.id;
}

/** Host collection preserves all sources; priority and prompt projection belong to consumers. */
export class AgentCatalogService implements AgentCatalog {
  private sources = new Map<string, RegisteredSource>();
  private blocks = new Map<string, AgentInstruction>();
  private snapshots: AgentSkillSource[] = [];
  private resourceDirectoryCache = new Map<string, AgentSkillSource>();
  private resourceResolver?: ResourceSkillResolver;
  private listeners = new Set<() => void>();
  constructor(userDirectories: readonly string[]) {
    for (const directory of userDirectories) {
      this.sources.set(directory, {
        source: { id: directory, plugin: null, directory },
        provider: createDirectorySkillProvider(directory),
        filesystem: true,
      });
    }
  }
  bindResources(resolver: ResourceSkillResolver) {
    this.resourceResolver = resolver;
  }
  register(plugin: string, assets: { path(value: string): string }, skills: readonly AgentSkillDeclaration[], instructions: readonly AgentInstructionDeclaration[]) {
    for (const declaration of skills) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.sources.has(id)) throw new PluginApiError("conflict", `Duplicate or empty skill source: ${id}`);
      if ("path" in declaration) {
        const directory = assets.path(declaration.path);
        this.sources.set(id, {
          source: { id, plugin, directory },
          provider: createDirectorySkillProvider(directory),
          filesystem: true,
        });
      } else {
        this.sources.set(id, {
          source: { id, plugin },
          provider: declaration.provider,
          filesystem: false,
        });
      }
    }
    for (const declaration of instructions) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.blocks.has(id)) throw new PluginApiError("conflict", `Duplicate or empty instruction: ${id}`);
      this.blocks.set(id, { id, plugin, text: declaration.text });
    }
  }
  remove(plugin: string) {
    for (const [id, entry] of this.sources) if (entry.source.plugin === plugin) this.sources.delete(id);
    for (const [id, block] of this.blocks) if (block.plugin === plugin) this.blocks.delete(id);
    this.snapshots = this.snapshots.filter(source => source.plugin !== plugin);
  }
  skills(): AgentSkillSource[] { return this.snapshots; }
  async forResources(resources: readonly ResourceRef[], signal: AbortSignal = new AbortController().signal): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    if (!resources.length || !this.resourceResolver) return [];
    const entries = await this.resourceResolver(resources, signal);
    signal.throwIfAborted();
    const sources: AgentSkillSource[] = [];
    for (const { resource, contribution } of entries) {
      signal.throwIfAborted();
      const id = resourceSourceId(resource, contribution);
      if ("directory" in contribution) {
        let cached = this.resourceDirectoryCache.get(contribution.directory);
        if (!cached) {
          cached = finalizeSource({ id: contribution.directory, plugin: null, directory: contribution.directory }, scanDirectory(contribution.directory, signal));
          this.resourceDirectoryCache.set(contribution.directory, cached);
        }
        const stamped: AgentSource = { id, plugin: null, directory: cached.directory, resource: { ...resource } };
        sources.push({
          ...stamped,
          skills: cached.skills.map(skill => ({ ...skill, source: { ...stamped } })),
          issues: cached.issues.map(issue => ({ ...issue })),
        });
      } else {
        const source: AgentSource = { id, plugin: null, resource: { ...resource } };
        try {
          const listing = await contribution.provider.list(signal);
          signal.throwIfAborted();
          sources.push(finalizeSource(source, listing));
        } catch (error) {
          if (signal.aborted) throw error;
          sources.push({ ...source, skills: [], issues: [{ file: id, message: error instanceof Error ? error.message : String(error) }] });
        }
      }
    }
    return sources;
  }
  instructions(): AgentInstruction[] { return [...this.blocks.values()]; }
  refresh(signal: AbortSignal): Promise<AgentSkillSource[]> {
    signal.throwIfAborted();
    this.resourceDirectoryCache.clear();
    const entries = [...this.sources.values()];
    const resolved: (AgentSkillSource | Promise<AgentSkillSource>)[] = [];
    let asyncPending = false;
    for (const entry of entries) {
      signal.throwIfAborted();
      try {
        const outcome = entry.provider.list(signal);
        if (outcome instanceof Promise) {
          asyncPending = true;
          resolved.push(outcome.then(
            listing => finalizeSource(entry.source, listing),
            error => {
              if (signal.aborted) throw error;
              return { ...entry.source, skills: [], issues: [{ file: entry.source.directory ?? entry.source.id, message: error instanceof Error ? error.message : String(error) }] };
            },
          ));
        } else {
          resolved.push(finalizeSource(entry.source, outcome));
        }
      } catch (error) {
        if (signal.aborted) throw error;
        resolved.push({ ...entry.source, skills: [], issues: [{ file: entry.source.directory ?? entry.source.id, message: error instanceof Error ? error.message : String(error) }] });
      }
    }
    if (!asyncPending) {
      const snapshots = resolved as AgentSkillSource[];
      signal.throwIfAborted();
      this.snapshots = snapshots;
      for (const listener of this.listeners) listener();
      return Promise.resolve(this.snapshots);
    }
    // Publish synchronous sources immediately while awaiting async providers.
    const immediate = resolved.filter((item): item is AgentSkillSource => !(item instanceof Promise));
    if (immediate.length) this.snapshots = immediate;
    return Promise.all(resolved).then(snapshots => {
      signal.throwIfAborted();
      this.snapshots = snapshots;
      for (const listener of this.listeners) listener();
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
      if (!this.resourceResolver) return failure("skill_not_found", `Skill "${skill.name}" is unavailable.`);
      const entries = await this.resourceResolver([skill.source.resource], signal);
      signal.throwIfAborted();
      const match = entries.find(({ resource, contribution }) =>
        "provider" in contribution && resourceSourceId(resource, contribution) === skill.source.id);
      if (!match || !("provider" in match.contribution))
        return failure("skill_not_found", `Skill "${skill.name}" is absent from resource "${skill.source.resource.id}".`);
      return validateText(await match.contribution.provider.read(skill.name, path, signal));
    }
    const registered = this.sources.get(skill.source.id);
    if (registered && !registered.filesystem) {
      return validateText(await registered.provider.read(skill.name, path, signal));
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
