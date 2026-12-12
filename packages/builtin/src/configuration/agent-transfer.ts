import { z } from "zod";
import { agentInputSchema, configurationIdSchema, type AgentConfiguration } from "@asterism-app/builtin-api/contracts";

const portableAgent = agentInputSchema.safeExtend({ id: configurationIdSchema });
export type PortableAgent = z.infer<typeof portableAgent>;
const format = "asterism.agent-roles";
const version = 1;
export const agentFileSchema = z.strictObject({
  format: z.literal(format),
  version: z.literal(version),
  agents: z.array(portableAgent).min(1),
}).superRefine(({ agents }, context) => {
  const ids = new Set<string>();
  agents.forEach(({ id }, index) => {
    if (ids.has(id)) context.addIssue({ code: "custom", message: "Duplicate agent ID.", path: ["agents", index, "id"] });
    ids.add(id);
  });
});

export function exportAgents(agents: readonly AgentConfiguration[]) {
  return JSON.stringify({ format, version, agents: agents.map(({ builtin: _builtin, ...agent }) => agent) }, null, 2) + "\n";
}

export const importEntrySchema = z.strictObject({ agent: portableAgent, replace: z.boolean() });
export type ImportChoice = { agent: PortableAgent; replace: boolean; newId: string };

/** Only selected agents participate. Resolve every destination before rewriting any edge. */
export function reviewImport(selected: ImportChoice[], existing: ReadonlySet<string>) {
  const errors = new Map<string, "required" | "invalid" | "taken">();
  const names = new Map<string, string>();
  const reserved = new Set(existing);
  for (const { agent } of selected) reserved.add(agent.id);
  for (const { agent, replace, newId } of selected) {
    if (!existing.has(agent.id) || replace) continue;
    const parsed = configurationIdSchema.safeParse(newId);
    if (!parsed.success) errors.set(agent.id, newId.trim() ? "invalid" : "required");
    else if (reserved.has(parsed.data)) errors.set(agent.id, "taken");
    else {
      reserved.add(parsed.data);
      names.set(agent.id, parsed.data);
    }
  }
  const entries = errors.size ? [] : selected.map(({ agent, replace }) => ({
    replace: existing.has(agent.id) && replace,
    agent: {
      ...agent, id: names.get(agent.id) ?? agent.id,
      delegates: agent.delegates?.map(id => names.get(id) ?? id) ?? null,
    },
  }));
  return { entries, errors };
}
