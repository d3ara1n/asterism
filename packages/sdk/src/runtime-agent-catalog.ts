import type { Json } from "./json.ts";
import type { ResourceContract } from "./module-contract.ts";
import type { ObjectReader } from "./objects.ts";
import type { PluginModule } from "./runtime-contracts.ts";
import type { ResourceRef, ResourceSnapshot } from "./workspace.ts";

/** The host stamps provenance; a null plugin identifies a user directory. */
export type AgentSource = {
  id: string;
  plugin: string | null;
  /** Backing directory on disk when filesystem-backed; omitted for virtual or in-memory sources. */
  directory?: string;
  resource?: { readonly [K in keyof ResourceRef]: ResourceRef[K] };
};
/** Skill metadata returned by a skill provider before the host stamps source provenance. */
export type AgentSkillEntry = {
  name: string;
  description: string;
  /** Backing package directory on disk when filesystem-backed; omitted for virtual or in-memory skills. */
  directory?: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  "allowed-tools"?: string;
  "disable-model-invocation"?: boolean;
  /** Full parsed YAML frontmatter or provider-supplied custom fields, preserved without stripping unknown keys. */
  frontmatter?: Record<string, Json>;
};
export type AgentSkill = AgentSkillEntry & {
  source: AgentSource;
  /** Host-controlled enablement; resource-contributed skills are always true while their resource is linked. */
  enabled: boolean;
};
export type AgentSkillIssue = { file: string; message: string };
export type AgentSkillSource = AgentSource & {
  skills: AgentSkill[];
  issues: AgentSkillIssue[];
};
export interface AgentSkillListing {
  readonly skills: readonly AgentSkillEntry[];
  readonly issues?: readonly AgentSkillIssue[];
}
/** Backing provider for a skill source: either filesystem-backed (via AgentCatalog.directoryProvider) or virtual/in-memory. */
export interface AgentSkillProvider {
  list(signal: AbortSignal): Promise<AgentSkillListing> | AgentSkillListing;
  /** Read a UTF-8 file (SKILL.md or package-relative supporting file) for a skill listed by this provider. */
  read(skill: AgentSkill, path: string, signal: AbortSignal): Promise<string> | string;
  /** Optional reactive invalidation for dynamic global providers; calling notify refreshes only this source. */
  subscribe?(notify: () => void): () => void;
}
export type AgentSkillDeclaration =
  | { id: string; path: string }
  | { id: string; provider: AgentSkillProvider };
export type ResourceSkillCachePolicy = "until-refresh" | "live";
export type ResourceSkillContribution =
  | { readonly id?: string; readonly directory: string; readonly cache?: ResourceSkillCachePolicy }
  | { readonly id?: string; readonly provider: AgentSkillProvider; readonly cache?: ResourceSkillCachePolicy };
export interface ResourceSkillContext {
  readonly resource: ResourceSnapshot;
  readonly object: ObjectReader;
  readonly signal: AbortSignal;
}
/** Peer resource-skill provider registered against a resource contract, independently of the resource's owner plugin. */
export interface ResourceSkillDeclaration {
  readonly id: string;
  readonly kind: string;
  resolve(resource: ResourceSnapshot, context: { readonly object: ObjectReader; readonly signal: AbortSignal }):
    Promise<readonly ResourceSkillContribution[]> | readonly ResourceSkillContribution[];
}
export type AgentInstruction = { id: string; plugin: string; text: string };
export interface AgentInstructionDeclaration { id: string; text: string }
export interface AgentCatalog {
  skills(): readonly AgentSkillSource[];
  /** Skill sources contributed by the specified resources through registered resource-skill providers. */
  forResources(resources: readonly ResourceRef[], signal?: AbortSignal): Promise<readonly AgentSkillSource[]>;
  instructions(): readonly AgentInstruction[];
  refresh(signal: AbortSignal): Promise<readonly AgentSkillSource[]>;
  /** Read current UTF-8 contents from the supplied skill package. */
  read(skill: AgentSkill, path: string, signal: AbortSignal): Promise<string>;
  /** Parse and validate SKILL.md YAML frontmatter using the host's canonical skill rules, preserving all fields in frontmatter. */
  parseSkillMetadata(text: string): Omit<AgentSkillEntry, "directory">;
  /** Strip leading YAML frontmatter from SKILL.md text; text without frontmatter is returned unchanged. */
  skillDocumentBody(text: string): string;
  /** Create a canonical filesystem-backed skill provider with host frontmatter parsing and symlink containment. */
  directoryProvider(directory: string): AgentSkillProvider;
}
/** Plugin skill contributions (package-relative directories or virtual providers); the host supplies contributor identity. */
export function defineAgentSkills(entries: readonly AgentSkillDeclaration[]): PluginModule {
  return { setup: () => ({ agentSkills: entries }) };
}
/** Register a peer resource-skill provider for linked instances of a resource type. */
export function defineResourceSkills<S extends Json>(
  resource: ResourceContract<S>,
  resolve: (data: NoInfer<S>, context: ResourceSkillContext) => Promise<readonly ResourceSkillContribution[]> | readonly ResourceSkillContribution[],
  options?: { readonly id?: string },
): PluginModule {
  const id = options?.id?.trim() || resource.kind;
  return {
    setup: () => ({
      resourceSkills: [{
        id,
        kind: resource.kind,
        resolve(snapshot, { object, signal }) {
          const parsed = resource.stateSchema.safeParse(snapshot.data);
          if (!parsed.success) return [];
          return resolve(parsed.data, { resource: snapshot, object, signal });
        },
      }],
    }),
  };
}
/** Fixed instruction contributions, assembled into requests by the consuming paradigm. */
export function defineAgentInstructions(entries: readonly AgentInstructionDeclaration[]): PluginModule {
  return { setup: () => ({ agentInstructions: entries }) };
}
