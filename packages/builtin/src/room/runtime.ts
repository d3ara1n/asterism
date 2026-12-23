import { nanoid } from "nanoid";
import { z } from "zod";
import type { ResourceSnapshot, SessionSnapshot } from "@asterism-app/sdk/contracts";
import { defineModule, implementAction, implementCall, implementCreation, implementResource, implementTool, PluginApiError, type ObjectExecutor, type ObjectReader, type ToolCaller } from "@asterism-app/sdk/runtime";
import { Agent, Reactor, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { agentServices, defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { deliverInput } from "../agent/send/input.ts";
import { roomCard } from "../shared/card-appearance.ts";
import {
  CreateRoom, ReadRoomMessages, Room, RoomList, RoomMessage, RoomRead, RoomSend, RoomSetTopic, RoomTopicChanged, RoomView,
  SendRoomMessage, SetRoomTopic, normalizeRoomMessageId, roomCreateSchema, type RoomMember, type RoomPart, type RoomRecordSender, type RoomViewMember,
} from "./contract.ts";
import { extractAgentReferences } from "./mentions.ts";
import { foldRoomTopic, formatRoomMentionNotification, hasRoomMessage, normalizeTopic, readRoomPage, roomMessageText, toModelRoomEntry, toModelRoomSender } from "./timeline.ts";

function roomAuthor({ ref, title }: ToolCaller): RoomRecordSender {
  const resourceId = ref.id;
  if (ref.kind === Agent.kind) return { kind: "agent", resourceId, title };
  if (ref.kind === Reactor.kind) return { kind: "reactor", resourceId, title };
  return { kind: "resource", resourceKind: ref.kind, resourceId, title };
}

export default defineModule(plugin => {
  const agents = agentServices(plugin);

  const membersOf = (snapshot: SessionSnapshot, roomRef: ResourceSnapshot["ref"]): {
    viewMembers: RoomViewMember[];
    modelMembers: RoomMember[];
    byTitle: Map<string, { snapshot: ResourceSnapshot; type: string }[]>;
  } => {
    const viewMembers: RoomViewMember[] = [];
    const modelMembers: RoomMember[] = [];
    const byTitle = new Map<string, { snapshot: ResourceSnapshot; type: string }[]>();
    for (const item of snapshot.resources.linkedTo(roomRef)) {
      if (item.ref.kind !== Agent.kind) continue;
      const type = agents.describe(item.ref).type;
      viewMembers.push({ resourceId: item.ref.id, title: item.title, type });
      modelMembers.push({ title: item.title, type });
      const group = byTitle.get(item.title) ?? [];
      group.push({ snapshot: item, type });
      byTitle.set(item.title, group);
    }
    return { viewMembers, modelMembers, byTitle };
  };

  const postMessage = (
    object: ObjectExecutor,
    sender: RoomRecordSender,
    parts: readonly RoomPart[],
    replyTo?: string,
  ): { id: string; sentAt: string; notified: RoomMember[] } => {
    const before = object.session.snapshot();
    if (replyTo && !hasRoomMessage(before, object.ref.id, replyTo)) {
      throw new PluginApiError("not_found", `Message "${replyTo}" was not found on this Room's current timeline path.`, "message_not_found");
    }
    const referencedNames = extractAgentReferences(parts);
    let recordId = "";
    object.commit(writer => {
      recordId = writer.append(RoomMessage, {
        sender,
        parts: [...parts],
        ...(replyTo ? { replyTo } : {}),
      });
    });

    const after = object.session.snapshot();
    const record = after.records.index({ scope: "timeline", source: object.ref.id, contracts: [RoomMessage.id], ids: [recordId] })[0];
    const sentAt = record?.createdAt ?? new Date().toISOString();
    const roomTitle = object.snapshot()?.title ?? "Room";
    const { byTitle } = membersOf(after, object.ref);

    const notified: RoomMember[] = [];
    const senderId = sender.kind === "agent" ? sender.resourceId : null;
    const fileParts: AgentInputPart[] = parts.flatMap(part => part.kind === "file-reference" ? [part] : []);
    const bodyText = formatRoomMentionNotification({
      roomId: object.ref.id,
      roomTitle,
      messageId: recordId,
      sender: toModelRoomSender(sender),
      replyTo,
      text: roomMessageText(parts),
    });

    for (const name of referencedNames) {
      for (const { snapshot: recipient, type } of byTitle.get(name) ?? []) {
        if (recipient.ref.id === senderId) continue;
        notified.push({ title: recipient.title, type });
        const inputParts: AgentInputPart[] = [{ kind: "text", text: bodyText }, ...fileParts];
        plugin.tasks.start(`room-mention:${nanoid()}`, signal =>
          deliverInput(plugin.session(recipient.ref.sessionId), recipient.ref, {
            parts: inputParts,
            sender: { kind: "event", resource: { ...object.ref }, name: roomTitle },
          }, { signal }), { object: object.ref, affectsHistory: false });
      }
    }

    return { id: recordId, sentAt, notified };
  };

  const viewOf = (object: ObjectReader) => {
    const snapshot = object.session.snapshot();
    const topic = foldRoomTopic(snapshot, object.ref.id);
    const { viewMembers } = membersOf(snapshot, object.ref);
    const index = snapshot.records.index({ scope: "timeline", source: object.ref.id, contracts: [RoomMessage.id] });
    return {
      topic,
      members: viewMembers,
      messageCount: index.length,
      latestId: index.at(-1)?.id ?? null,
    };
  };

  return {
    calls: [implementCall(ReadRoomMessages, async (input, context) => {
      const snapshot = context.object.session.snapshot();
      const page = readRoomPage(snapshot, context.object.ref.id, { limit: input.limit ?? 200 });
      if (page.kind !== "ok") return { messages: [], truncated: false };
      return { messages: page.messages, truncated: page.truncated };
    })],
    resources: [implementResource(Room, RoomView, {
      guidelines: [
        "Room -> Agent or Reactor grants access to read, post, mention Agents and update the topic. Only Agent -> Room makes a member. Reactors can post but cannot receive mentions.",
        "An explicit agent: reference in message prose notifies every member with that exact title except the sender. A reply alone does not notify the original author.",
      ],
      card: roomCard,
      links: { receive: true },
      records: [RoomMessage, RoomTopicChanged],
      template: { current: [] },
      creation: implementCreation(CreateRoom, {
        create(input, object) {
          const topic = normalizeTopic(input.topic);
          if (topic !== null) {
            object.commit(writer => { writer.append(RoomTopicChanged, { topic }); });
          }
          return { title: input.title?.trim() || "Room", data: {} };
        },
      }),
      project(_data, object) {
        return viewOf(object);
      },
      async inspect(_data, object) {
        const current = viewOf(object);
        return {
          topic: current.topic,
          memberCount: current.members.length,
          messageCount: current.messageCount,
          latestId: current.latestId,
          description: "Discussion on this session's timeline. Message reference URLs use location messages/<message_id>.",
        };
      },
      actions: [
        implementAction(SetRoomTopic, {
          async execute(input, object) {
            const topic = normalizeTopic(input.topic);
            const current = foldRoomTopic(object.session.snapshot(), object.ref.id);
            if (topic === current) return;
            object.commit(writer => { writer.append(RoomTopicChanged, { topic }); });
          },
        }),
        implementAction(SendRoomMessage, {
          async execute(input, object) {
            postMessage(object, { kind: "user" }, [{ kind: "text", text: input.text }], input.replyTo);
          },
        }),
      ],
    })],
    tools: [
      implementTool(RoomList, {
        async call(_state, _target, _args, context) {
          const snapshot = context.object.session.snapshot();
          const topic = foldRoomTopic(snapshot, context.object.ref.id);
          const { modelMembers } = membersOf(snapshot, context.object.ref);
          return { kind: "succeeded", data: { topic, members: modelMembers } };
        },
      }),
      implementTool(RoomRead, {
        async call(_state, target, _args, context) {
          const snapshot = context.object.session.snapshot();
          const normalized = target ? {
            ...target,
            ...(target.since !== undefined ? { since: normalizeRoomMessageId(target.since) } : {}),
            ...(target.messageIds !== undefined ? { messageIds: target.messageIds.map(normalizeRoomMessageId) } : {}),
          } : null;
          const page = readRoomPage(snapshot, context.object.ref.id, normalized);
          if (page.kind === "invalid_cursor") {
            return {
              kind: "rejected",
              error: {
                code: "invalid_cursor",
                message: "The since message ID is not on this Room's current timeline path. Call read with target null to retrieve current messages.",
              },
            };
          }
          return {
            kind: "succeeded",
            data: { messages: page.messages.map(toModelRoomEntry), cursor: page.cursor, truncated: page.truncated },
          };
        },
      }),
      implementTool(RoomSend, {
        async call(_state, target, args, context) {
          try {
            const result = postMessage(context.object, roomAuthor(context.caller), args.parts, target?.replyTo ? normalizeRoomMessageId(target.replyTo) : undefined);
            return { kind: "succeeded", data: result };
          } catch (error) {
            if (error instanceof PluginApiError && error.reason === "message_not_found") {
              return { kind: "rejected", error: { code: error.reason, message: error.message } };
            }
            throw error;
          }
        },
      }),
      implementTool(RoomSetTopic, {
        async call(_state, _target, args, context) {
          const topic = normalizeTopic(args.topic);
          const current = foldRoomTopic(context.object.session.snapshot(), context.object.ref.id);
          if (topic !== current) {
            context.object.commit(writer => { writer.append(RoomTopicChanged, { topic }); });
          }
          return { kind: "succeeded", data: { topic } };
        },
      }),
    ],
  };
});

export const roomCreation = defineAgentCreation({
  id: CreateRoom.id,
  creation: CreateRoom,
  description: "Create a session discussion Room with an optional topic and initial Agent members.",
  inputSchema: roomCreateSchema.extend({
    resources: z.array(z.string().min(1)).optional()
      .describe("Resource IDs of linked Agents to expose to the new Room as members."),
    expose_self: z.boolean().optional()
      .describe("Agent callers can join as a member to receive mentions. Defaults to false."),
  }).describe("Optional Room title, discussion topic, and initial Agent members."),
  toInput: ({ resources: _resources, expose_self: _exposeSelf, ...input }) => input,
  toOptions({ resources, expose_self }, { object }) {
    if (expose_self && object.ref.kind !== Agent.kind)
      throw new PluginApiError("invalid_argument", "Only an Agent can join a Room with expose_self. The creator already receives access to the Room.");
    if (resources?.length) {
      const snapshot = object.session.snapshot();
      if (resources.some(id => !snapshot.resources.get(Agent, id)))
        throw new PluginApiError("invalid_argument", "Room members must be Agents. resources accepts linked Agent IDs.");
    }
    return { resources, exposeSelf: expose_self };
  },
  guidelines: [
    "The creator receives access to the Room. Membership enables mention notifications for Agents and is independent of access to read and post.",
    "Room messages and topic changes are stored in session timeline history and follow branch selection.",
  ],
});
