import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import type { AgentSkill } from "@asterism-app/sdk/runtime";

/** Host resource primitives that stay callable, including from inside scripts. resource_call_text is the freeform twin of resource_call and script handles reach the same tools, so it stays too. */
const resourcePrimitives = new Set(["resource_list", "resource_inspect", "resource_call", "resource_call_text", "resource_script"]);

/** A user directory source has no plugin and no contributing resource; plugin and linked-resource skills are not personal. */
export function isPersonalSkill(skill: AgentSkill): boolean {
  return skill.source.plugin === null && skill.source.resource === undefined;
}

/** The configuration's resource lists still apply and narrow to the one resource type, possibly to none. */
export function unattendedResourcePolicy(agent: Pick<AgentConfiguration, "resources" | "excludeResources">, resourceKind: string) {
  return {
    allow: agent.resources && !agent.resources.includes(resourceKind) ? [] : [resourceKind],
    exclude: agent.excludeResources ?? undefined,
  };
}

/** The host declares resource primitives outside the tool policy and applies the policy to every other tool name by exclusion, so no top-level tool list is kept here. */
export function unattendedToolPolicy(declarations: readonly { readonly name: string }[]) {
  return { exclude: declarations.map(declaration => declaration.name).filter(name => !resourcePrimitives.has(name)) };
}
