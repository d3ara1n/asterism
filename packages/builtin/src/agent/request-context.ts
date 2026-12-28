import { z } from "zod";
import { modelInputHasFiles, present, type ModelItem, type ModelRequestContext } from "@asterism-app/sdk/contracts";
import { builtin, AgentRequestContext, type AgentRequestContextData } from "@asterism-app/builtin-api/contracts";
import type { RequestBlock } from "./system-prompt.ts";
import { skillCatalogSource } from "../skills/contract.ts";

/** Work and maintenance requests measure files after the Agent's attachment projection. */
export const InputHasFiles = builtin.data("agent.input-has-files", z.boolean().nullable());
export const inputMeasurement = (messages: readonly ModelItem[]) => present(InputHasFiles, modelInputHasFiles(messages));

function characters(text: string) {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/** Extracts domain data from the final request context delivered by the host and saves it once with terminal state. */
export function agentRequestContext({ blocks, skillCount }: { blocks: readonly RequestBlock[]; skillCount: number },
  { tools }: ModelRequestContext, checkpointId: string | null) {
  const system: NonNullable<AgentRequestContextData["system"]> = [
    { kind: "tools", characters: tools.length ? characters(JSON.stringify(tools)) : 0 },
  ];
  for (const block of blocks) {
    const size = characters(block.text);
    if (block.kind === "agent") system.push({ kind: block.kind, role: block.role, characters: size });
    else if (block.kind === "context") system.push({ kind: block.kind, file: block.file, characters: size });
    else if (block.kind === "identity") system.push({ kind: "system", from: block.id, characters: size });
    else if (block.from === skillCatalogSource) system.push({ kind: "skills", from: block.from, characters: size, count: skillCount });
    else system.push({ kind: block.kind, from: block.from, characters: size });
  }
  return present(AgentRequestContext, { checkpointId, system, tools: tools.map(tool => tool.name) });
}
