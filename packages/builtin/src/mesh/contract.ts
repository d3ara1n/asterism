import { z } from "zod";
import { defineAction, defineCreation, defineImplementation, defineRecord, defineTool } from "@asterism-app/sdk/contracts";
import { builtin, GetProfile, List, Peek, peekResultSchema, Send, sendResultSchema, SetProfile } from "@asterism-app/builtin-api/contracts";

export const Mesh = builtin.resource("mesh", z.strictObject({}));
const channelId = z.string().min(1);
const channelTitle = z.string().trim().min(1).max(160);
const channelIdentity = z.strictObject({ id: channelId, title: channelTitle });
const channelTarget = z.strictObject({ channelId: channelId.describe("Exact channel ID returned by Mesh inspection or the channel directory.") });
export type MeshChannel = z.infer<typeof channelIdentity>;
export const MeshSelection = builtin.data("mesh.selection", z.strictObject({ channelId: channelId.nullable() }));
export const MeshProfiles = builtin.data("mesh.profiles", z.record(z.string(), z.string()));
const agentSwitchSetting = z.strictObject({ allowAgentSwitch: z.boolean() });
export const MeshConnectionSettings = builtin.data("mesh.connection-settings", agentSwitchSetting);
export const MeshChannelChanged = defineRecord(builtin.name("mesh.channel-changed"), {
  preview: "detail",
  schema: z.union([
    z.strictObject({ from: channelIdentity.nullable(), to: channelIdentity }),
    z.strictObject({ from: channelIdentity, to: z.null() }),
  ]),
});
export const CreateMesh = defineCreation(Mesh, {
  id: builtin.name("mesh.create"), schema: z.strictObject({}).describe("Create a Mesh without a selected channel."),
});
export const SelectMeshChannel = defineAction(Mesh, {
  id: builtin.name("mesh.select-channel"), schema: channelTarget,
});
export const ConfigureMeshConnection = defineAction(Mesh, {
  id: builtin.name("mesh.configure-connection"), schema: agentSwitchSetting,
});
export const CreateMeshChannel = defineAction(Mesh, {
  id: builtin.name("mesh.create-channel"), schema: z.strictObject({ title: channelTitle }),
});
export const RenameMeshChannel = defineAction(Mesh, {
  id: builtin.name("mesh.rename-channel"), schema: z.strictObject({ channelId: z.string().min(1), title: channelTitle }),
});
export const DeleteMeshChannel = defineAction(Mesh, {
  id: builtin.name("mesh.delete-channel"), schema: z.strictObject({ channelId: z.string().min(1) }),
});
export const MeshView = builtin.data("mesh.card", z.strictObject({
  channelId: z.string().nullable(),
  channels: z.array(z.strictObject({ id: z.string(), title: z.string(), agents: z.number().int().nonnegative() })),
  allowAgentSwitch: z.boolean(),
}));
export type MeshCardData = z.infer<typeof MeshView.schema>;

export const meshTargetSchema = z.strictObject({
  title: z.string().min(1).describe("Exact Agent title returned by list or mesh_get_profile."),
  id: z.number().int().nonnegative().optional().describe(
    "Channel-local name disambiguator returned by list or mesh_get_profile. Omitted means 0, even when another ID is the only remaining Agent with this title. IDs stay fixed while a member remains; gaps are retained until all Agents with this title leave. This is not a permanent identity."),
}).describe("An Agent exposed to this Mesh channel, addressed by title and an optional numeric disambiguator.");
export type MeshTarget = z.infer<typeof meshTargetSchema>;
export const meshProfileSchema = z.strictObject({
  title: z.string(), id: z.number().int().nonnegative(), type: z.string(),
  descriptions: z.array(z.string()).describe("Distinct task descriptions published through this channel's Mesh resources."),
}).describe("Agent title, channel-local name disambiguator, configured type, and task descriptions.");
export type MeshProfile = z.infer<typeof meshProfileSchema>;
export const MeshList = defineImplementation({
  ...builtin.data("mesh.list", z.union([
    z.strictObject({ channels: z.array(channelIdentity), truncated: z.boolean() })
      .describe("Available channels; their IDs can be used to change the connection."),
    z.strictObject({ agents: z.array(meshProfileSchema), truncated: z.boolean() })
      .describe("Distinct Agents exposed to the selected channel. Titles and numeric IDs address Agents in this channel."),
  ]).describe("Available channels for a null target, or members of the requested channel.")),
  resource: Mesh, tool: List, targetSchema: channelTarget.nullable().describe(
    "Null lists the channel directory, including when disconnected. A channel ID lists members only if it matches the channel captured for this Mesh at request start."),
  effect: "read", execution: "parallel",
});
export const MeshSwitch = defineImplementation({
  ...builtin.data("mesh.switch", z.strictObject({ changed: z.boolean() }).describe("Whether the Mesh connection changed.")),
  resource: Mesh, tool: defineTool({
    id: builtin.name("tool.mesh_switch"), name: "mesh_switch",
    description: "Change which channel this Mesh uses. The change applies to everyone using or exposed through this Mesh.",
    guidelines: [
      "An existing channel ID connects this Mesh; null disconnects it. The Mesh owner enables connection changes by tool on the card.",
      "Inspect the resource to see its current connection. Channel member access for tools in the same request stays fixed; the next model request captures the new connection.",
    ],
    argsSchema: z.strictObject({}).describe("Empty parameter object. The desired channel is supplied as the target."),
  }),
  targetSchema: channelTarget.nullable().describe("An existing channel to connect to, or null to disconnect this Mesh."),
  effect: "write", execution: "sequential",
});
export const MeshGetProfile = defineImplementation({
  ...builtin.data("mesh.get-profile", meshProfileSchema.extend({
    id: z.number().int().nonnegative().nullable().describe("Channel-local disambiguator for this title. Null when no Mesh exposes you to the channel."),
    published: z.boolean().optional().describe("For your own profile, whether this Mesh exposes you at request start. Another Mesh on the same channel can expose you independently."),
  }).describe("A named Agent's channel profile or your own profile local to this Mesh.")), resource: Mesh, tool: GetProfile,
  targetSchema: meshTargetSchema.nullable().describe("A named target reads an Agent's published descriptions across the channel. Null is for Agent callers only: it reads your local description and whether this Mesh publishes your profile."),
  effect: "read", execution: "parallel",
});
export const MeshSetProfile = defineImplementation({
  ...builtin.data("mesh.set-profile", z.strictObject({
    description: z.string(),
    published: z.boolean().optional().describe("For a nonempty description, whether this Mesh exposes your profile to the channel captured at request start."),
  }).describe("Your saved task description on this Mesh. Empty means cleared.")),
  resource: Mesh, tool: SetProfile, targetSchema: z.null().describe("Agent callers only. Null writes your own local description, even when this Mesh does not publish your profile. Only an Agent -> Mesh link publishes it."),
  effect: "write", execution: "sequential",
});
export const MeshSend = defineImplementation({
  ...builtin.data("mesh.send", sendResultSchema), resource: Mesh, tool: Send,
  targetSchema: meshTargetSchema.describe("Select an Agent exposed to this channel by title and optional numeric disambiguator. File references in parts are forwarded into Agent input as addresses without reading their bytes."),
  effect: "write", execution: "sequential",
});
export const MeshPeek = defineImplementation({
  ...builtin.data("mesh.peek", peekResultSchema), resource: Mesh, tool: Peek, targetSchema: meshTargetSchema,
  effect: "read", execution: "parallel",
});
