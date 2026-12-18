import { present, type ModelRequestContext } from "@asterism-app/sdk/contracts";
import { AgentRequestContext, type AgentPromptBlock } from "@asterism-app/builtin-api/contracts";

/** Extracts domain data from the final request context delivered by the host and saves it once with terminal state. */
export function agentRequestExtensions(blocks: readonly AgentPromptBlock[], { tools }: ModelRequestContext, checkpointId: string | null) {
  const characters = (text: string) => [...text].length;
  return [present(AgentRequestContext, {
    checkpointId,
    system: blocks.map(block => block.kind === "system" ? { kind: block.kind, from: block.from, characters: characters(block.text) }
      : block.kind === "agent" ? { kind: block.kind, role: block.role, characters: characters(block.text) }
        : { kind: block.kind, file: block.file, characters: characters(block.text) }),
    tools: tools.map(tool => tool.name),
  })];
}
