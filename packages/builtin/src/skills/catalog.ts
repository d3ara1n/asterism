import { builtin } from "@asterism-app/builtin-api/contracts";
import type { AgentPromptBlock } from "@asterism-app/builtin-api/contracts";
import { PluginApiError, type AgentCatalog, type AgentSkill, type AgentSkillSource, type ResourceRef } from "@asterism-app/sdk/runtime";
import { readText } from "../shared/text.ts";
import { skillCatalogSource, type SkillMetadata, type SkillReadArgs } from "./contract.ts";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const priority = (source: AgentSkillSource) => source.resource ? 3 : source.plugin === null ? 2 : source.plugin === builtin.id ? 0 : 1;
/** Builtin's override policy is independent of the host's raw source catalog. */
export function effectiveSkills(sources: readonly AgentSkillSource[]): AgentSkill[] {
  const ordered = [...sources].sort((a, b) =>
    priority(a) - priority(b)
    || compare(a.resource?.id ?? "", b.resource?.id ?? "")
    || compare(a.plugin ?? a.id, b.plugin ?? b.id)
    || compare(a.id, b.id));
  const active = new Map<string, AgentSkill>();
  for (const source of ordered) for (const skill of source.skills) active.set(skill.name, skill);
  return [...active.values()].filter(skill => skill.enabled).sort((a, b) => compare(a.name, b.name));
}

/** Resolve skill names through one cached flattened catalog rebuilt when the host sources refresh. */
export class SkillCatalog {
  private cachedSources: readonly AgentSkillSource[] | null = null;
  private cachedSkills: readonly AgentSkill[] = [];
  constructor(readonly catalog: AgentCatalog) {}
  skills(): readonly AgentSkill[] {
    const sources = this.catalog.skills();
    if (sources !== this.cachedSources) {
      this.cachedSources = sources;
      this.cachedSkills = effectiveSkills(sources);
    }
    return this.cachedSkills;
  }
  async skillsFor(resources: readonly ResourceRef[], signal?: AbortSignal): Promise<readonly AgentSkill[]> {
    if (!resources.length) return this.skills();
    const resourceSources = await this.catalog.forResources(resources, signal);
    if (!resourceSources.length) return this.skills();
    return effectiveSkills([...this.catalog.skills(), ...resourceSources]);
  }
  async refresh(signal: AbortSignal): Promise<void> {
    const sources = await this.catalog.refresh(signal);
    this.cachedSources = sources;
    this.cachedSkills = effectiveSkills(sources);
  }
  summary() { return { count: this.skills().length, issues: this.catalog.skills().flatMap(source => source.issues) }; }
  async summaryFor(resources: readonly ResourceRef[], signal?: AbortSignal) {
    const global = this.catalog.skills();
    const resourceSources = resources.length ? await this.catalog.forResources(resources, signal) : [];
    const skills = resourceSources.length ? effectiveSkills([...global, ...resourceSources]) : this.skills();
    return { count: skills.length, issues: [...global, ...resourceSources].flatMap(source => source.issues) };
  }
  /** resolved receives the effective skill before its file is read, so a failed file read still identifies the skill. */
  async read(args: SkillReadArgs, signal: AbortSignal, resolved?: (skill: AgentSkill) => void, resources: readonly ResourceRef[] = []) {
    const skill = await this.find(args.name, resources, signal);
    resolved?.(skill);
    const text = await this.catalog.read(skill, args.path, signal);
    return {
      name: skill.name,
      path: args.path,
      ...(skill.directory ? { directory: skill.directory } : {}),
      ...readText(text, false, { offset: args.offset, limit: args.limit, maxBytes: 64 * 1024 }),
    };
  }
  /** Whole current text of a package file, for the renderer preview. */
  async text(name: string, path: string, signal: AbortSignal, resources: readonly ResourceRef[] = []): Promise<string> {
    return this.catalog.read(await this.find(name, resources, signal), path, signal);
  }
  private async find(name: string, resources: readonly ResourceRef[], signal: AbortSignal): Promise<AgentSkill> {
    const skill = (await this.skillsFor(resources, signal)).find(skill => skill.name === name);
    if (!skill) throw new PluginApiError("rejected", `Skill "${name}" is absent from the current catalog.`, "skill_not_found");
    return skill;
  }
}

export function skillCatalogPrompt(skills: readonly SkillMetadata[]): AgentPromptBlock {
  return { id: skillCatalogSource, kind: "system", from: skillCatalogSource, source: { id: skillCatalogSource, plugin: builtin.id },
    text: [
      "Skill catalog. Each entry supplies a skill name and description.",
      "This list is prepared at request start and includes only model-visible skills. Other installed skills can still be supplied through user references; skill_read resolves any installed skill name through the current catalog. Settings refresh and skill_refresh rebuild the shared sources.",
      "skill_read reads SKILL.md and supporting UTF-8 files by skill name and package-relative path, with optional offset and limit in lines. Its result includes the skill's absolute directory when backed by local files.",
      "Relative references in a skill are based on its directory. Script execution and resource operations use the available tools and linked resources.",
      JSON.stringify(skills.map(({ name, description }) => ({ name, description }))),
    ].join("\n") };
}
