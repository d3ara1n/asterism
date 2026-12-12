import type { APIRoute, GetStaticPaths } from "astro";
import { roles } from "../../roles";

export const getStaticPaths = (() => roles.map(({ id, description, systemPrompt }) => ({
  params: { id },
  props: { id, description, systemPrompt },
}))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => Response.json({
  format: "asterism.agent-roles",
  version: 1,
  agents: [{
    ...props,
    enabled: true,
    availableToAgents: false,
    modelRole: "default",
    examples: [],
    resources: null,
    excludeResources: null,
    delegates: null,
    subagent: {
      instructions: "",
      budget: { maxRequests: 4096, maxDurationSeconds: 2400 },
    },
  }],
});
