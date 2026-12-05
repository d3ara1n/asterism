import { nanoid } from "nanoid";
import { z } from "zod";
import { agentUrl, type ResourceSnapshot, type SessionSnapshot } from "@asterism-app/sdk/contracts";
import { defineModule, implementAction, implementCall, implementCreation, implementResource, implementTool, PluginApiError, type ObjectExecutor, type ObjectReader } from "@asterism-app/sdk/runtime";
import { Agent, SubmitAgentInput, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { agentServices, defineAgentCreation } from "@asterism-app/builtin-api/runtime";
import { roomCard } from "../shared/card-appearance.ts";
import {
  CreateRoom, ReadRoomMessages, Room, RoomList, RoomMessage, RoomRead, RoomSend, RoomSetTopic, RoomTopicChanged, RoomView,
  SendRoomMessage, SetRoomTopic, roomCreateSchema, type RoomMember, type RoomPart, type RoomSender,
} from "./contract.ts";
import { extractAgentMentions } from "./mentions.ts";
import { foldRoomTopic, formatRoomMentionNotification, hasRoomMessage, normalizeTopic, readRoomPage, roomMessageText } from "./timeline.ts";

export default defineModule(plugin => {
  const agents = agentServices(plugin);

  const memberTypeOf = (snapshot: ResourceSnapshot): string => {
    try { return agents.describe(snapshot.ref).type; }
    catch { return snapshot.ref.kind; }
  };

  const membersOf = (snapshot: SessionSnapshot, roomRef: ResourceSnapshot["ref"]): { members: RoomMember[]; snapshots: Map<string, ResourceSnapshot> } => {
    const linked = snapshot.resources.linkedTo(roomRef).filter(item => item.ref.kind === Agent.kind);
    const snapshots = new Map<string, ResourceSnapshot>();
    const members: RoomMember[] = [];
    for (const item of linked) {
      if (snapshots.has(item.ref.id)) continue;
      snapshots.set(item.ref.id, item);
      members.push({
        resource_id: item.ref.id,
        title: item.title,
        type: memberTypeOf(item),
        mention: agentUrl(item.ref.id),
      });
    }
    return { members, snapshots };
  };

  const postMessage = (
    object: ObjectExecutor,
    sender: RoomSender,
    parts: readonly RoomPart[],
    replyTo?: string,
  ): { id: string; sentAt: string; notified: { resource_id: string; title: string }[] } => {
    const before = object.session.snapshot();
    if (replyTo && !hasRoomMessage(before, object.ref.id, replyTo)) {
      throw new PluginApiError("not_found", `Message "${replyTo}" was not found on this Room's current timeline path.`, "message_not_found");
    }
    const mentions = extractAgentMentions(parts);
    let recordId = "";
    object.commit(writer => {
      recordId = writer.append(RoomMessage, {
        sender,
        parts: [...parts],
        ...(replyTo ? { replyTo } : {}),
        mentions,
      });
    });

    const after = object.session.snapshot();
    const record = after.records.index({ scope: "timeline", source: object.ref.id, contracts: [RoomMessage.id], ids: [recordId] })[0];
    const sentAt = record?.createdAt ?? new Date().toISOString();
    const roomTitle = object.snapshot()?.title ?? "Room";
    const { snapshots } = membersOf(after, object.ref);

    const notified: { resource_id: string; title: string }[] = [];
    const senderId = sender.kind === "agent" ? sender.resourceId : null;
    const fileParts: AgentInputPart[] = parts.flatMap(part => part.kind === "file-reference" ? [part] : []);
    const bodyText = formatRoomMentionNotification({
      roomId: object.ref.id, roomTitle, messageId: recordId, sender, replyTo, text: roomMessageText(parts),
    });

    for (const targetId of mentions) {
      if (targetId === senderId) continue;
      const recipient = snapshots.get(targetId);
      if (!recipient) continue;
      notified.push({ resource_id: recipient.ref.id, title: recipient.title });
      const inputParts: AgentInputPart[] = [{ kind: "text", text: bodyText }, ...fileParts];
      plugin.tasks.start(`room-mention:${nanoid()}`, signal =>
        plugin.session(recipient.ref.sessionId).invoke(SubmitAgentInput, recipient.ref, {
          submissionId: nanoid(16),
          mode: "follow",
          parts: inputParts,
          sender: { kind: "event", resource: { ...object.ref }, name: roomTitle },
        }, { signal }), { object: object.ref, affectsHistory: false });
    }

    return { id: recordId, sentAt, notified };
  };

  const viewOf = (object: ObjectReader) => {
    const snapshot = object.session.snapshot();
    const topic = foldRoomTopic(snapshot, object.ref.id);
    const { members } = membersOf(snapshot, object.ref);
    const index = snapshot.records.index({ scope: "timeline", source: object.ref.id, contracts: [RoomMessage.id] });
    return {
      topic,
      members,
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
          description: "Session discussion room backed by session timeline history. All Agents with access can read every message; only exposed member Agents explicitly mentioned with [Name](agent:<resource_id>) in send text are notified.",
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
          const { members } = membersOf(snapshot, context.object.ref);
          return { kind: "succeeded", data: { topic, members } };
        },
      }),
      implementTool(RoomRead, {
        async call(_state, target, _args, context) {
          const snapshot = context.object.session.snapshot();
          const page = readRoomPage(snapshot, context.object.ref.id, target);
          if (page.kind === "invalid_cursor") {
            return {
              kind: "rejected",
              error: {
                code: "invalid_cursor",
                message: "The since message ID is not on this Room's current timeline path. Call read with target null to retrieve current messages.",
              },
            };
          }
          return { kind: "succeeded", data: { messages: page.messages, cursor: page.cursor, truncated: page.truncated } };
        },
      }),
      implementTool(RoomSend, {
        async call(_state, target, args, context) {
          const sender: RoomSender = { kind: "agent", resourceId: context.caller.ref.id, title: context.caller.title };
          try {
            const result = postMessage(context.object, sender, args.parts, target?.replyTo);
            return { kind: "succeeded", data: result };
          } catch (error) {
            if (error instanceof PluginApiError) {
              return { kind: "rejected", error: { code: error.reason ?? error.code, message: error.message } };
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
  description: "Create a session discussion Room for multi-Agent communication with optional topic and agent: mention notifications.",
  inputSchema: roomCreateSchema.extend({
    resources: z.array(z.string().min(1)).optional()
      .describe("Member Agent IDs from your current linked resources to expose to the new Room immediately."),
    expose_self: z.boolean().optional()
      .describe("Expose yourself as a member of the new Room so others can mention you. Defaults to false."),
  }).describe("Optional Room title, discussion topic, and initial exposed members."),
  toInput: ({ resources: _resources, expose_self: _exposeSelf, ...input }) => input,
  toOptions: ({ resources, expose_self }) => ({ resources, exposeSelf: expose_self }),
  guidelines: [
    "Room messages and topic changes are stored in session timeline history and follow branch selection.",
    "Use list to discover exposed members and their agent:<resource_id> mention URLs. Include [Name](agent:<resource_id>) in send text to notify specific members; unmentioned members can read all messages with read(since) without being interrupted.",
  ],
});
