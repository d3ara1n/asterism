import { isUtf8 } from "node:buffer";
import { pathWithin } from "../storage/paths.ts";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parseDocument } from "yaml";
import { PluginApiError, type AgentCatalog, type AgentInstruction, type AgentInstructionDeclaration, type AgentSkill, type AgentSkillDeclaration, type AgentSkillSource, type AgentSource, type ResourceRef } from "@asterism-app/sdk/runtime";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const within = (root: string, path: string) => pathWithin(root, path) !== null;
const failure = (reason: string, message: string): never => { throw new PluginApiError("rejected", message, reason); };

function skillFile(directory: string, path: string): string {
  if (isAbsolute(path) || path.includes("\0")) return failure("invalid_skill_path", "path is a relative file path within the selected skill package.");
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
type SkillFrontmatter = Omit<AgentSkill, "directory" | "source">;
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
function scan(source: AgentSource, signal: AbortSignal): AgentSkillSource {
  signal.throwIfAborted();
  const result: AgentSkillSource = { ...source, skills: [], issues: [] };
  let entries;
  try { entries = readdirSync(source.directory, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") result.issues.push({ file: source.directory, message: String(error) });
    return result;
  }
  for (const entry of entries.sort((a, b) => compare(a.name, b.name))) {
    signal.throwIfAborted();
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const location = join(source.directory, entry.name);
    try {
      const directory = realpathSync(location);
      if (!statSync(directory).isDirectory() || !readdirSync(directory).includes("SKILL.md")) continue;
      const metadata = parseSkillMetadata(decode(readFileSync(skillFile(directory, "SKILL.md"))));
      result.skills.push({ ...metadata, directory, source: { ...source } });
    } catch (error) {
      result.issues.push({ file: join(location, "SKILL.md"), message: error instanceof Error ? error.message : String(error) });
    }
  }
  const counts = new Map<string, number>();
  for (const skill of result.skills) counts.set(skill.name, (counts.get(skill.name) ?? 0) + 1);
  result.skills = result.skills.filter(skill => {
    if (counts.get(skill.name) === 1) return true;
    result.issues.push({ file: join(skill.directory, "SKILL.md"), message: `Duplicate skill name: ${skill.name}. Each skill name identifies one package within a source.` });
    return false;
  }).sort((a, b) => compare(a.name, b.name));
  return result;
}

/** SKILL.md instructions without the leading frontmatter, whose metadata the catalog already carries; text without frontmatter is returned unchanged. */
export function skillDocumentBody(text: string): string {
  const frontmatter = frontmatterPattern.exec(text);
  if (!frontmatter || frontmatter.index !== 0) return text;
  return text.slice(frontmatter[0].length).replace(/^\r?\n/, "");
}

/** Skill directory of the current OS user. */
export const userSkillDirectory = () => join(homedir(), ".agents", "skills");

export type ResourceSkillDirectoryResolver = (resources: readonly ResourceRef[], signal: AbortSignal) => Promise<readonly { resource: ResourceRef; directory: string }[]>;

/** Host collection preserves all sources; priority and prompt projection belong to consumers. */
export class AgentCatalogService implements AgentCatalog {
  private sources = new Map<string, AgentSource>();
  private blocks = new Map<string, AgentInstruction>();
  private snapshots: AgentSkillSource[] = [];
  private resourceCache = new Map<string, AgentSkillSource>();
  private resourceResolver?: ResourceSkillDirectoryResolver;
  private listeners = new Set<() => void>();
  constructor(userDirectories: readonly string[]) {
    for (const directory of userDirectories) this.sources.set(directory, { id: directory, plugin: null, directory });
  }
  bindResources(resolver: ResourceSkillDirectoryResolver) {
    this.resourceResolver = resolver;
  }
  register(plugin: string, assets: { path(value: string): string }, skills: readonly AgentSkillDeclaration[], instructions: readonly AgentInstructionDeclaration[]) {
    for (const declaration of skills) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.sources.has(id)) throw new PluginApiError("conflict", `Duplicate or empty skill source: ${id}`);
      this.sources.set(id, { id, plugin, directory: assets.path(declaration.path) });
    }
    for (const declaration of instructions) {
      const id = `${plugin}:${declaration.id}`;
      if (!declaration.id.trim() || this.blocks.has(id)) throw new PluginApiError("conflict", `Duplicate or empty instruction: ${id}`);
      this.blocks.set(id, { id, plugin, text: declaration.text });
    }
  }
  remove(plugin: string) {
    for (const [id, source] of this.sources) if (source.plugin === plugin) this.sources.delete(id);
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
    for (const { resource, directory } of entries) {
      signal.throwIfAborted();
      let cached = this.resourceCache.get(directory);
      if (!cached) {
        cached = scan({ id: directory, plugin: null, directory }, signal);
        this.resourceCache.set(directory, cached);
      }
      const stamped: AgentSource = { id: cached.id, plugin: null, directory: cached.directory, resource: { ...resource } };
      sources.push({
        ...stamped,
        skills: cached.skills.map(skill => ({ ...skill, source: { ...stamped } })),
        issues: cached.issues.map(issue => ({ ...issue })),
      });
    }
    return sources;
  }
  instructions(): AgentInstruction[] { return [...this.blocks.values()]; }
  refresh(signal: AbortSignal): AgentSkillSource[] {
    const snapshots = [...this.sources.values()].map(source => scan(source, signal));
    signal.throwIfAborted();
    this.resourceCache.clear();
    this.snapshots = snapshots;
    for (const listener of this.listeners) listener();
    return this.snapshots;
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async read(skill: AgentSkill, path: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    return decode(await readFile(skillFile(skill.directory, path), { signal }));
  }
}
