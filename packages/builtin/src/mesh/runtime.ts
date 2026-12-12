import { nanoid } from "nanoid";
import { defineModule, implementAction, implementCreation, implementResource, implementTool, PluginApiError,
  type ObjectReader, type ObjectExecutor, type ToolContribution } from "@asterism-app/sdk/runtime";
import { present } from "@asterism-app/sdk/contracts";
import { AgentToolReport, agentSentReportType, builtin, peekToModel, SubmitAgentInput } from "@asterism-app/builtin-api/contracts";
import { agentServices } from "@asterism-app/builtin-api/runtime";
import { meshMessages } from "../messages/mesh.ts";
import { meshCard } from "../shared/card-appearance.ts";
import { ConfigureMeshConnection, CreateMesh, CreateMeshChannel, DeleteMeshChannel, Mesh, MeshChannelChanged, MeshConnectionSettings,
  MeshGetProfile, MeshList, MeshPeek, MeshProfiles, MeshSelection, MeshSend, MeshSetProfile, MeshSwitch, MeshView,
  RenameMeshChannel, SelectMeshChannel } from "./contract.ts";
import { MeshService, type MeshAccess } from "./service.ts";
import { memberKey } from "./members.ts";

const notConnected = { kind: "failed", error: {
  code: "mesh_channel_not_connected",
  message: "This Mesh had no connected channel at request start. Inspection shows its current connection, and list with a null target shows available channels.",
  display: meshMessages.notConnected,
} } as const;

export default defineModule(plugin => {
  const service = new MeshService(plugin);
  // Description-only catalog queries do not bind access; each model request captures it before model execution.
  const capturedTool = (create: (access?: MeshAccess | null) => ToolContribution): ToolContribution => ({
    ...create(), capture: (_resource, object) => create(service.capture(object)),
  });
  // Null is a captured disconnected state; only uncaptured calls resolve live access.
  const accessOf = (access: MeshAccess | null | undefined, object: ObjectReader) =>
    access === undefined ? service.capture(object) : access;
  const select = (object: ObjectExecutor, channelId: string | null): boolean => {
    const to = channelId === null ? null : service.requireChannel(channelId), from = service.channel(object);
    if (from?.id === to?.id) return false;
    object.commit(writer => {
      writer.set(MeshSelection, { channelId });
      if (to) writer.append(MeshChannelChanged, { from, to });
      else if (from) writer.append(MeshChannelChanged, { from, to: null });
    });
    return true;
  };
  const switchTool = (enabled?: boolean) => implementTool(MeshSwitch, {
    async call(_data, target, _args, { object }) {
      if (!(enabled ?? service.allowAgentSwitch(object))) return { kind: "rejected", error: {
        code: "mesh_switch_disabled",
        message: "Agent connection changes are disabled for this Mesh. The card's connection settings control this permission.",
        display: meshMessages.switchDisabled,
      } };
      return { kind: "succeeded", data: { changed: select(object, target?.channelId ?? null) } };
    },
  });
  return {
    observers: [{ id: builtin.name("mesh.members"), cursorChanged() { service.refresh(); } }],
    resources: [implementResource(Mesh, MeshView, {
      guidelines: [
        "Mesh -> Agent gives access to the selected channel. Agent -> Mesh publishes that Agent as a member whom channel users across sessions can discover, message, and investigate.",
        "Channel membership and addresses are captured at request start. Your task description belongs to this Mesh, not to the channel as a whole.",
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
        implementAction(SelectMeshChannel, { async execute({ channelId }, object) { select(object, channelId); } }),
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
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          return { kind: "succeeded", data: target === null ? service.ownProfile(object, caller, captured) : service.profile(service.resolve(captured, target)) };
        },
      })),
      capturedTool(access => implementTool(MeshSetProfile, {
        async call(_data, _target, { description }, { object, caller }) {
          if (!accessOf(access, object)) return notConnected;
          // The Agent domain validates the caller; the model cannot select another profile owner.
          agentServices(plugin).describe(caller.ref);
          object.commit(writer => {
            const profiles = { ...object.get(MeshProfiles) }, key = memberKey(caller.ref);
            if (description) profiles[key] = description; else delete profiles[key];
            writer.set(MeshProfiles, profiles);
          });
          service.refresh();
          return { kind: "succeeded", data: { description } };
        },
      })),
      capturedTool(access => implementTool(MeshSend, {
        async call(_data, target, args, { object, caller, signal }) {
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          const recipient = service.resolve(captured, target);
          const sender = captured.members.find(member => memberKey(member.ref) === memberKey(caller.ref));
          await plugin.session(recipient.ref.sessionId).invoke(SubmitAgentInput, recipient.ref, {
            submissionId: nanoid(16), mode: "steer", parts: args.parts,
            sender: { kind: "agent", resource: { ...caller.ref }, name: caller.title,
              mesh: { channel: captured.channel.title, id: sender?.profile.id ?? null } },
          }, { signal });
          const name = recipient.profile.title;
          return { kind: "succeeded", data: { name }, reports: [present(AgentToolReport, { type: agentSentReportType, recipient: name })] };
        },
      })),
      capturedTool(access => implementTool(MeshPeek, {
        async call(_data, target, args, { object, signal, publish }) {
          const captured = accessOf(access, object);
          if (!captured) return notConnected;
          return agentServices(plugin).peek(service.resolve(captured, target).ref).run(args, { signal, onProgress: publish });
        },
        toModel: peekToModel,
      })),
    ],
  };
});
