import type { PluginModule } from "./runtime-contracts.ts";
import type { ResourceRef } from "./workspace.ts";

/** The host stamps provenance; a null plugin identifies a user directory or a resource-contributed source. */
export type AgentSource = {
  id: string;
  plugin: string | null;
  /** Backing directory on disk when filesystem-backed; omitted for virtual or in-memory sources. */
  directory?: string;
  resource?: { sessionId: string; id: string; kind: string };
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
};
export type AgentSkill = AgentSkillEntry & { source: AgentSource };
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
  read(name: string, path: string, signal: AbortSignal): Promise<string> | string;
}
export type AgentSkillDeclaration =
  | { id: string; path: string }
  | { id: string; provider: AgentSkillProvider };
export type ResourceSkillContribution =
  | { readonly id?: string; readonly directory: string }
  | { readonly id?: string; readonly provider: AgentSkillProvider };
export type AgentInstruction = { id: string; plugin: string; text: string };
export interface AgentInstructionDeclaration { id: string; text: string }
export interface AgentCatalog {
  skills(): readonly AgentSkillSource[];
  /** Skill sources contributed by the specified resources (directory sources cached until refresh; virtual providers queried live). */
  forResources(resources: readonly ResourceRef[], signal?: AbortSignal): Promise<readonly AgentSkillSource[]>;
  instructions(): readonly AgentInstruction[];
  refresh(signal: AbortSignal): Promise<readonly AgentSkillSource[]>;
  /** Read current UTF-8 contents from the supplied skill package. */
  read(skill: AgentSkill, path: string, signal: AbortSignal): Promise<string>;
  /** Parse and validate SKILL.md YAML frontmatter using the host's canonical skill rules. */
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
/** Fixed instruction contributions, assembled into requests by the consuming paradigm. */
export function defineAgentInstructions(entries: readonly AgentInstructionDeclaration[]): PluginModule {
  return { setup: () => ({ agentInstructions: entries }) };
}
