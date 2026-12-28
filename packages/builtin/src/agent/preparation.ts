import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { builtin, type AgentConfiguration, type AgentContextFile } from "@asterism-app/builtin-api/contracts";
import { captureAgentPreparers, readResourceContext, type AgentIdentity, type AgentPromptBlock } from "@asterism-app/builtin-api/runtime";
import type { AgentSkill, PluginContext, ResourceSnapshot } from "@asterism-app/sdk/runtime";
import { skillCatalogPrompt, type SkillCatalog } from "../skills/catalog.ts";
import { identityBlock, projectAgentPrompt, type PromptIdentity } from "./system-prompt.ts";
import { readAgentContext } from "../filesystem/agent-context.ts";

type Agent = Pick<AgentConfiguration, "id" | "systemPrompt">;

async function readGlobalAgentContext(home: string) {
  try { return await readAgentContext(await realpath(join(home, ".agents", "AGENTS.md"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function createRequestAssembly(plugin: PluginContext, catalog: SkillCatalog, home = homedir()) {
  function build(agent: Agent, skills: readonly AgentSkill[], identity: PromptIdentity, files: readonly AgentContextFile[] = []) {
    const instructions = plugin.agentCatalog.instructions(), prepare = captureAgentPreparers(plugin);
    // Preparers edit these lists in place; each projection builds its own.
    const blocks: AgentPromptBlock[] = [
      ...instructions.map(({ id, plugin: owner, text }): AgentPromptBlock => ({
        id, kind: "system", from: owner,
        text,
        source: { id, plugin: owner },
      })),
      ...(agent.systemPrompt.trim() ? [{
        id: builtin.name("agent"), kind: "agent" as const, role: agent.id,
        text: agent.systemPrompt, source: { id: agent.id, plugin: plugin.id },
      }] : []),
      ...files.map(({ file, text }, index): AgentPromptBlock => ({ id: builtin.name(`context.${index}`), kind: "context", file, text, source: { id: file, plugin: null } })),
    ];
    const prepared = prepare({ skills, blocks });
    const projected = prepared.skills.filter(skill => !skill["disable-model-invocation"]);
    const catalogBlock = projected.length ? skillCatalogPrompt(projected) : null;
    if (catalogBlock) prepared.blocks.push(catalogBlock);
    // Append the instance after the reusable prefix, even when the role has no instructions.
    const requestBlocks = [...prepared.blocks, identityBlock(identity)];
    return { ...prepared, blocks: requestBlocks, catalogBlock, skillCount: projected.length, system: projectAgentPrompt(requestBlocks) };
  }
  return {
    // Admission estimates do not load file or resource context.
    estimate: (agent: Agent, resourceId: string) => build(agent, catalog.skills(), { kind: "agent", resourceId }),
    async forRequest(agent: Agent, linked: readonly ResourceSnapshot[],
      { identity, access }: { identity: AgentIdentity; access: { id: string } }, signal?: AbortSignal) {
      const [global, resourceFiles, skills] = await Promise.all([
        readGlobalAgentContext(home),
        readResourceContext(plugin, linked, signal),
        catalog.skillsFor(linked.map(resource => resource.ref), signal),
      ]);
      const seenFiles = new Set<string>();
      const files: AgentContextFile[] = [];
      for (const entry of global ? [global, ...resourceFiles] : resourceFiles) {
        if (seenFiles.has(entry.file)) continue;
        seenFiles.add(entry.file);
        files.push(entry);
      }
      return build(agent, skills, identity.kind === "subagent" ? identity : { kind: identity.kind, resourceId: access.id }, files);
    },
  };
}
