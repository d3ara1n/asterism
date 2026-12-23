import { nanoid } from "nanoid";
import { defineModule, implementAction, implementCreation, implementResource, implementTool,
  type ObjectReader, type ObjectExecutor, type ToolContribution } from "@asterism-app/sdk/runtime";
import { present } from "@asterism-app/sdk/contracts";
import { Agent, AgentToolReport, agentSentReportType, builtin, peekToModel, SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { agentServices } from "@asterism-app/builtin-api/runtime";
import { meshMessages } from "../messages/mesh.ts";
import { meshCard } from "../shared/card-appearance.ts";
import { ConfigureMeshConnection, CreateMesh, CreateMeshChannel, DeleteMeshChannel, Mesh, MeshChannelChanged, MeshConnectionSettings,
  MeshGetProfile, MeshList, MeshPeek, MeshProfiles, MeshSelection, MeshSend, MeshSetProfile, MeshSwitch, MeshView,
  RenameMeshChannel, SelectMeshChannel, type MeshChannel, type MeshTarget } from "./contract.ts";
import { MeshService, type MeshAccess } from "./service.ts";
import { memberKey } from "./members.ts";

const notConnected = { kind: "failed", error: {
  code: "mesh_channel_not_connected",
  message: "This Mesh had no connected channel at request start. Inspection shows its current connection, and list with a null target shows available channels.",
  display: meshMessages.notConnected,
} } as const;

const profileRequiresAgent = { kind: "rejected", error: {
  code: "mesh_profile_requires_agent",
  message: "Only an Agent has a Mesh profile of its own. mesh_get_profile with a title and optional numeric id reads an exposed Agent's profile.",
} } as const;

const missingMember = (target: MeshTarget) => ({ kind: "rejected", error: {
  code: "mesh_member_not_found",
  message: `No Agent named ${JSON.stringify(target.title)} with id ${target.id ?? 0} is exposed to this channel in this request. list with the connected channel ID returns the available Agents and their addresses.`,
} } as const);

export default defineModule(plugin => {
  const service = new MeshService(plugin);
  // Description-only catalog queries do not bind access; each model request captures it before model execution.
  const capturedTool = (create: (access?: MeshAccess | null) => ToolContribution): ToolContribution => ({
    ...create(), capture: (_resource, object) => create(service.capture(object)),
  });
  // Null is a captured disconnected state; only uncaptured calls resolve live access.
  const accessOf = (access: MeshAccess | null | undefined, object: ObjectReader) =>
    access === undefined ? service.capture(object) : access;
  const select = (object: ObjectExecutor, to: MeshChannel | null): boolean => {
    const from = service.channel(object);
    if (from?.id === to?.id) return false;
    object.commit(writer => {
      writer.set(MeshSelection, { channelId: to?.id ?? null });
      if (to) writer.append(MeshChannelChanged, { from, to });
      else if (from) writer.append(MeshChannelChanged, { from, to: null });
    });
    return true;
  };
  const switchTool = (enabled?: boolean) => implementTool(MeshSwitch, {
    async call(_data, target, _args, { object }) {
      if (!(enabled ?? service.allowAgentSwitch(object))) return { kind: "rejected", error: {
        code: "mesh_switch_disabled",
        message: "Connection changes by tool are disabled for this Mesh. The card's connection settings control this option.",
        display: meshMessages.switchDisabled,
      } };
      const to = target && service.findChannel(target.channelId);
      if (to === undefined) return { kind: "rejected", error: {
        code: "mesh_channel_not_found",
        message: `Mesh channel ${JSON.stringify(target?.channelId)} does not exist. list with a null target returns available channels.`,
      } };
      return { kind: "succeeded", data: { changed: select(object, to) } };
    },
  });
  return {
    observers: [{ id: builtin.name("mesh.members"), cursorChanged() { service.refresh(); } }],
    resources: [implementResource(Mesh, MeshView, {
      guidelines: [
        "Mesh -> Agent or Reactor gives access to discover, message and investigate Agents on the selected channel across sessions. Only Agent -> Mesh publishes a member.",
        "The request captures channel membership, routes and addresses at its start. Only Agents have their own profiles. An Agent can read and write its local description without publication. published indicates exposure through this Mesh, while id reflects exposure through any Mesh on the channel.",
      ],
      card: meshCard, links: { receive: true },
      template: { current: [MeshSelection] },
      records: [MeshChannelChanged],
      creation: implementCreation(CreateMesh, { create: () => ({ title: "Mesh", data: {} }) }),
      attach(_data, object, lifetime) {
        service.attach(object.ref.id);
        lifetime.signal.addEventListener("abort", () => service.detach(object.ref.id), { once: true });
      },
      project: (_data, object) => service.view(object),
      inspect: async (_data, object) => ({
        channel: service.channel(object),
        allowAgentSwitch: service.allowAgentSwitch(object),
        description: "Cross-session Agent messaging and discovery on a shared channel.",
      }),
      actions: [
        implementAction(ConfigureMeshConnection, { async execute(settings, object) {
          object.commit(writer => { writer.set(MeshConnectionSettings, settings); });
        } }),
        implementAction(SelectMeshChannel, { async execute({ channelId }, object) { select(object, service.requireChannel(channelId)); } }),
        implementAction(CreateMeshChannel, { async execute({ title }, object) { select(object, service.createChannel(title)); } }),
        implementAction(RenameMeshChannel, { async execute({ channelId, title }) { service.renameChannel(channelId, title); } }),
        implementAction(DeleteMeshChannel, { async execute({ channelId }) { service.deleteChannel(channelId); } }),
      ],
    })],
    tools: [
      capturedTool(access => implementTool(MeshList, {
        async call(_data, target, _args, { object }) {
          if (target === null) return { kind: "succeeded", data: { channels: service.channels(), truncated: false } };
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          if (target.channelId !== captured.channel.id) return { kind: "rejected", error: {
            code: "mesh_channel_not_captured",
            message: "Channel members can be listed only for the channel connected to this Mesh at request start.",
            display: meshMessages.channelNotCaptured,
          } };
          return { kind: "succeeded", data: { agents: captured.members.map(member => service.profile(member)), truncated: false } };
        },
      })),
      { ...switchTool(), capture: (_resource, object) => switchTool(service.allowAgentSwitch(object)) },
      capturedTool(access => implementTool(MeshGetProfile, {
        async call(_data, target, _args, { object, caller }) {
          if (target === null && caller.ref.kind !== Agent.kind) return profileRequiresAgent;
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          if (target === null) return { kind: "succeeded", data: service.ownProfile(object, caller, captured) };
          const member = service.resolve(captured, target);
          if (!member) return missingMember(target);
          return { kind: "succeeded", data: service.profile(member) };
        },
      })),
      capturedTool(access => implementTool(MeshSetProfile, {
        async call(_data, _target, { description }, { object, caller }) {
          if (caller.ref.kind !== Agent.kind) return profileRequiresAgent;
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          const { published } = service.address(object, caller, captured);
          object.commit(writer => {
            const profiles = { ...object.get(MeshProfiles) }, key = memberKey(caller.ref);
            if (description) profiles[key] = description; else delete profiles[key];
            writer.set(MeshProfiles, profiles);
          });
          service.refresh();
          return { kind: "succeeded", data: { description, ...(description && { published }) } };
        },
      })),
      capturedTool(access => implementTool(MeshSend, {
        async call(_data, target, args, { object, caller, signal }) {
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          const recipient = service.resolve(captured, target);
          if (!recipient) return missingMember(target);
          const sender = service.address(object, caller, captured);
          await plugin.session(recipient.ref.sessionId).invoke(SubmitAgentInput, recipient.ref, {
            submissionId: nanoid(16), mode: "steer", parts: args.parts,
            sender: { kind: "agent", resource: { ...caller.ref }, name: caller.title,
              mesh: { channel: captured.channel.title, id: sender.id } },
          }, { signal });
          const name = recipient.profile.title;
          return { kind: "succeeded", data: { name }, reports: [present(AgentToolReport, { type: agentSentReportType, recipient: name })] };
        },
      })),
      capturedTool(access => implementTool(MeshPeek, {
        async call(_data, target, args, { object, signal, publish }) {
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          const member = service.resolve(captured, target);
          if (!member) return missingMember(target);
          return agentServices(plugin).peek(member.ref).run(args, { signal, onProgress: publish });
        },
        toModel: peekToModel,
      })),
    ],
  };
});
