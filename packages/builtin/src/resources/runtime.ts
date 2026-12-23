import { z } from "zod";
import { resourceTitleSchema, type Json } from "@asterism-app/sdk/contracts";
import { defineModule, defineTopLevelTool, implementCall, PluginApiError, type CallResult } from "@asterism-app/sdk/runtime";
import { agentCreationInputSchema, agentCreations } from "@asterism-app/builtin-api/runtime";
import { Agent, ReadAgentCreations, Reactor } from "@asterism-app/builtin-api/contracts";
import { builtinConfiguration } from "../configuration/runtime.ts";
import { AgentListResult, CreationListResult, CreationInspectResult, ResourceCreateResult, ResourceRemoveResult, ResourceRenameResult, ResourceLinkResult } from "./contract.ts";

/** Known rejection is not represented as an unknown write; resource initialization exceptions still use the tool executor's unknown outcome. */
async function attempt<T extends Json>(signal: AbortSignal, work: () => T | Promise<T>): Promise<CallResult<T>> {
  try { signal.throwIfAborted(); return { kind: "succeeded", data: await work() }; }
  catch (error) {
    if (signal.aborted) return { kind: "cancelled", message: "The resource operation was cancelled before completion." };
    if (error instanceof PluginApiError) return { kind: "rejected", error: { code: error.reason ?? error.code, message: error.message } };
    throw error;
  }
}
const id = z.string().min(1).describe("Stable resource creation entry ID. creation_list returns available entries.");

export default defineModule(plugin => ({
  calls: [implementCall(ReadAgentCreations, async () =>
    agentCreations.list(plugin).map(({ id, resourceKind, acceptsEmptyInput }) => ({ id, resourceKind, acceptsEmptyInput })))],
  topLevelTools: [
    defineTopLevelTool({
      id: AgentListResult.id, name: "list_agent",
      description: "List agent configurations available to assistants, their purposes, task examples, and delegation allowlists.",
      guidelines: ["Each entry's delegates field describes that role's allowed delegation targets: null allows any role available to assistants, [] allows none, and a list contains only allowed target IDs from this catalog."],
      argsSchema: z.strictObject({}).describe("Empty parameter object."),
      resultSchema: AgentListResult.schema,
      effect: "read", execution: "parallel",
      execute(_args, { signal }) {
        return attempt(signal, () => {
          const available = builtinConfiguration(plugin).agents.filter(agent => agent.enabled && agent.availableToAgents);
          const ids = new Set(available.map(agent => agent.id));
          return available.map(({ id, description, examples, delegates }) => ({ id, description, examples,
            delegates: delegates === null ? null : delegates.filter(target => ids.has(target)) }));
        });
      },
    }),
    defineTopLevelTool({
      id: CreationListResult.id, name: "creation_list", callers: [Agent, Reactor],
      description: "List available resource creation entries and their purposes.", guidelines: [],
      argsSchema: z.strictObject({}).describe("No parameters."),
      resultSchema: CreationListResult.schema,
      effect: "read", execution: "parallel",
      execute(_args, { signal, resourceToolRestriction }) {
        return attempt(signal, () => agentCreations.list(plugin).map(({ id: creationId, resourceKind, description }) => {
          const notice = resourceToolRestriction(resourceKind);
          return { id: creationId, resourceKind, description, ...(notice ? { notice } : {}) };
        }));
      },
    }),
    defineTopLevelTool({
      id: CreationInspectResult.id, name: "creation_inspect", callers: [Agent, Reactor],
      description: "Read a resource creation entry's input schema and guidelines.",
      guidelines: [],
      argsSchema: z.strictObject({ creation_id: id }).describe("The creation entry to inspect."),
      resultSchema: CreationInspectResult.schema,
      effect: "read", execution: "parallel",
      execute(args, { signal, resourceToolRestriction }) {
        return attempt(signal, () => {
          const entry = agentCreations.inspect(plugin, args.creation_id);
          const notice = resourceToolRestriction(entry.resourceKind);
          return CreationInspectResult.schema.parse({ ...entry, ...(notice ? { notice } : {}) });
        });
      },
    }),
    defineTopLevelTool({
      id: ResourceCreateResult.id, name: "resource_create", callers: [Agent, Reactor],
      description: "Create a resource in this session using a declared creation entry and link it to you.",
      guidelines: [
        "Creation and the link to you are committed together. Your new resource link becomes available on your next model request.",
      ],
      argsSchema: z.strictObject({
        creation_id: id,
        input: agentCreationInputSchema.describe("JSON object matching the selected entry’s schema from creation_inspect. An empty object supplies no fields."),
      }).describe("Creation entry and its structured input."),
      resultSchema: ResourceCreateResult.schema,
      effect: "write", execution: "sequential",
      execute(args, context) { return attempt(context.signal, async () => {
        // The tool execution layer retains progress output on failure or cancellation; successful results explicitly provide the actual title.
        context.publish({ type: agentCreations.inspect(plugin, args.creation_id).resourceKind });
        const resource = await agentCreations.create(plugin, args.creation_id, args.input, context);
        return { resource_id: resource.id, type: resource.kind, title: resource.title };
      }); },
    }),
    defineTopLevelTool({
      id: ResourceLinkResult.id, name: "resource_link", callers: [Agent, Reactor],
      description: "Link or unlink a resource in your request scope to a linked recipient.",
      guidelines: [
        "A link points from resource_id (or yourself when resource_id is omitted or \"self\") to receiver_id, making that resource available to receiver_id.",
        "Both endpoints must be distinct and within your request's captured link scope, and receiver_id must support receiving links.",
        "Opposite link directions remain independent. Link changes are recorded in session history; requests already in progress retain their captured access.",
      ],
      argsSchema: z.strictObject({
        receiver_id: z.string().min(1).describe("Recipient resource ID linked to you at the start of this request. The recipient must support receiving links."),
        resource_id: z.string().min(1).optional().describe("Resource ID linked to you at the start of this request to share with receiver_id. Omit or pass \"self\" to expose or withdraw yourself."),
        linked: z.boolean().describe("True creates the directed link to receiver_id; false removes that link while preserving the reverse direction."),
      }).describe("The recipient, optional shared resource (defaults to yourself), and desired link state."),
      resultSchema: ResourceLinkResult.schema,
      effect: "write", execution: "sequential",
      execute(args, { session, signal }) {
        return attempt(signal, () => {
          const shared = args.resource_id === undefined || args.resource_id === "self" ? undefined : args.resource_id;
          if (args.linked) session.link(args.receiver_id, shared);
          else session.unlink(args.receiver_id, shared);
          return { receiver_id: args.receiver_id, resource_id: shared ?? "self", linked: args.linked };
        });
      },
    }),
    defineTopLevelTool({
      id: ResourceRenameResult.id, name: "resource_rename", callers: [Agent, Reactor],
      description: "Rename the title of a resource linked to you in this session.",
      guidelines: [
        "The title change is recorded in session history. Resource identity, links, and underlying files or remote entities are preserved.",
        "The new title appears in subsequent request snapshots.",
      ],
      argsSchema: z.strictObject({
        resource_id: z.string().min(1).describe("ID of a resource linked at the start of this request."),
        title: resourceTitleSchema.describe("New resource title, up to 160 characters. Leading and trailing whitespace is trimmed."),
      }).describe("The linked resource and its new title."),
      resultSchema: ResourceRenameResult.schema,
      effect: "write", execution: "sequential",
      execute(args, { session, signal }) {
        return attempt(signal, () => ({ resource_id: args.resource_id, title: session.rename(args.resource_id, args.title) }));
      },
    }),
    defineTopLevelTool({
      id: ResourceRemoveResult.id, name: "resource_remove", callers: [Agent, Reactor],
      description: "Remove a settled resource linked to you from this session and detach all of its links.",
      guidelines: [
        "Removal requires a resource linked in the current request and settled at submission time.",
        "History and underlying files or remote entities are preserved.",
      ],
      argsSchema: z.strictObject({ resource_id: z.string().min(1).describe("ID of a resource linked at the start of this request.") }).describe("The linked resource to remove."),
      resultSchema: ResourceRemoveResult.schema,
      effect: "write", execution: "sequential",
      execute(args, { session, signal }) { return attempt(signal, () => { session.remove(args.resource_id); return args; }); },
    }),
  ],
}));
