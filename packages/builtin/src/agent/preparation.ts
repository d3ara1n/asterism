import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { builtin, type AgentConfiguration, type AgentContextFile } from "@asterism-app/builtin-api/contracts";
import { captureAgentPreparers, readResourceContext, type AgentPromptBlock } from "@asterism-app/builtin-api/runtime";
import type { AgentSkill, PluginContext, ResourceRef, ResourceSnapshot } from "@asterism-app/sdk/runtime";
import { skillCatalogPrompt, type SkillCatalog } from "../skills/catalog.ts";
import { projectAgentPrompt } from "./system-prompt.ts";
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
  function build(agent: Agent, skills: readonly AgentSkill[], files: readonly AgentContextFile[] = []) {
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
    return { ...prepared, catalogBlock, system: projectAgentPrompt(prepared.blocks) };
  }
  function linkedResources(receiver?: ResourceRef): readonly ResourceSnapshot[] {
    if (!receiver) return [];
    try { return plugin.session(receiver.sessionId).snapshot().resources.linkedTo(receiver); }
    catch { return []; }
  }
  return {
    // Admission and compression estimates do not load file or resource context.
    estimate: (agent: Agent) => build(agent, catalog.skills()),
    async forRequest(agent: Agent, receiver?: ResourceRef, signal?: AbortSignal) {
      const linked = linkedResources(receiver);
      const [global, resourceFiles, skills] = await Promise.all([
        readGlobalAgentContext(home),
        readResourceContext(plugin, linked, signal),
        catalog.skillsFor(linked.map(resource => resource.ref), signal),
      ]);
      const files = global ? [global, ...resourceFiles.filter(file => file.file !== global.file)] : resourceFiles;
      return build(agent, skills, files);
    },
  };
}
