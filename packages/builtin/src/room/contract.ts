import { z } from "zod";
import { defineAction, defineCall, defineCreation, defineImplementation, defineRecord, defineTool, fileReferencePartSchema, resourceTitleSchema } from "@asterism-app/sdk/contracts";
import { builtin, List, Read, Send } from "@asterism-app/builtin-api/contracts";
import { definePrefixedLocation } from "../shared/reference-location.ts";

export const Room = builtin.resource("room", z.strictObject({}));

const roomMessagesLocation = definePrefixedLocation("messages");
export const roomMessageLocation = roomMessagesLocation.format;
/** Parse a Room reference location (`messages/<id>` or a bare single-segment `<id>`) into its message ID. */
export const parseRoomMessageLocation = roomMessagesLocation.parse;
export const normalizeRoomMessageId = roomMessagesLocation.normalize;

export const roomTopicSchema = z.string().trim().max(500);
const userSender = z.strictObject({ kind: z.literal("user") });
const namedSender = z.strictObject({ kind: z.enum(["agent", "reactor"]), title: z.string().min(1) });
const resourceSender = z.strictObject({ kind: z.literal("resource"), resourceKind: z.string().min(1), title: z.string().min(1) });
const sourceId = { resourceId: z.string().min(1) };
export const roomRecordSenderSchema = z.discriminatedUnion("kind", [
  userSender, namedSender.extend(sourceId), resourceSender.extend(sourceId),
]);
export type RoomRecordSender = z.infer<typeof roomRecordSenderSchema>;

export const roomSenderSchema = z.discriminatedUnion("kind", [userSender, namedSender, resourceSender]);
export type RoomSender = z.infer<typeof roomSenderSchema>;

export const roomPartSchema = z.union([
  z.strictObject({ kind: z.literal("text"), text: z.string() }),
  fileReferencePartSchema,
]);
export type RoomPart = z.infer<typeof roomPartSchema>;

export const RoomTopicChanged = defineRecord(builtin.name("room.topic-changed"), {
  preview: "detail",
  schema: z.strictObject({ topic: z.string().nullable() }),
});

export const RoomMessage = defineRecord(builtin.name("room.message"), {
  preview: "primary",
  schema: z.strictObject({
    sender: roomRecordSenderSchema,
    parts: z.array(roomPartSchema).min(1),
    replyTo: z.string().min(1).optional(),
  }),
});

export const roomRecordEntrySchema = z.strictObject({
  id: z.string().min(1),
  sentAt: z.string(),
  sender: roomRecordSenderSchema,
  parts: z.array(roomPartSchema),
  replyTo: z.string().min(1).optional(),
});
export type RoomRecordEntry = z.infer<typeof roomRecordEntrySchema>;

export const roomEntrySchema = z.strictObject({
  id: z.string().min(1),
  sentAt: z.string(),
  sender: roomSenderSchema,
  parts: z.array(roomPartSchema),
  replyTo: z.string().min(1).optional(),
});
export type RoomEntry = z.infer<typeof roomEntrySchema>;

export const roomMemberSchema = z.strictObject({
  title: z.string(),
  type: z.string(),
});
export type RoomMember = z.infer<typeof roomMemberSchema>;

export const roomViewMemberSchema = z.strictObject({
  resourceId: z.string().min(1),
  title: z.string(),
  type: z.string(),
});
export type RoomViewMember = z.infer<typeof roomViewMemberSchema>;

export const roomCreateSchema = z.strictObject({
  title: resourceTitleSchema.optional().describe("Optional display title for the Room."),
  topic: roomTopicSchema.optional().describe("Optional discussion topic recorded on the session timeline."),
});

export const CreateRoom = defineCreation(Room, {
  id: builtin.name("room.create"),
  schema: roomCreateSchema,
});

export const RoomView = builtin.data("room.card", z.strictObject({
  topic: z.string().nullable(),
  members: z.array(roomViewMemberSchema),
  messageCount: z.number().int().nonnegative(),
  latestId: z.string().nullable(),
}));
export type RoomCardData = z.infer<typeof RoomView.schema>;

export const SetRoomTopic = defineAction(Room, {
  id: builtin.name("room.set-topic"),
  schema: z.strictObject({ topic: roomTopicSchema.nullable() }),
});

export const SendRoomMessage = defineAction(Room, {
  id: builtin.name("room.send-message"),
  schema: z.strictObject({
    text: z.string().trim().min(1),
    replyTo: z.string().min(1).optional(),
  }),
});

export const ReadRoomMessages = defineCall(builtin.name("room.messages"), {
  scope: "object",
  input: z.strictObject({
    limit: z.number().int().positive().max(500).optional(),
  }),
  output: z.strictObject({
    messages: z.array(roomRecordEntrySchema),
    truncated: z.boolean(),
  }),
});

export const roomReadDefaultLimit = 50;
export const roomReadTargetSchema = z.strictObject({
  since: z.string().min(1).optional().describe("Message ID cursor returned by an earlier read, send, or room notification. Returns only messages posted after that position on the current timeline path."),
  limit: z.number().int().positive().max(200).optional().describe(`Maximum messages to return (default ${roomReadDefaultLimit}, max 200).`),
  messageIds: z.array(z.string().min(1)).min(1).max(50).optional().describe("Specific message IDs on the current timeline path to retrieve (also accepts 'messages/<id>' from a resource reference). Cannot be combined with since or limit."),
}).refine(value => !value.messageIds || (value.since === undefined && value.limit === undefined), "messageIds cannot be combined with since or limit.");
export type RoomReadTarget = z.infer<typeof roomReadTargetSchema>;

export const RoomList = defineImplementation({
  ...builtin.data("room.list", z.strictObject({
    topic: z.string().nullable(),
    members: z.array(roomMemberSchema),
  }).describe("Current Room topic and the Agents eligible for mention notifications.")),
  resource: Room,
  tool: List,
  targetSchema: z.null().describe("Null lists the current topic and Agents exposed to this Room."),
  effect: "read",
  execution: "parallel",
});

export const RoomRead = defineImplementation({
  ...builtin.data("room.read", z.strictObject({
    messages: z.array(roomEntrySchema),
    cursor: z.string().nullable().describe("Latest returned message ID (or the supplied since cursor when no newer messages exist). Pass as since on the next read for incremental updates."),
    truncated: z.boolean().describe("True when additional messages exist beyond this page."),
  }).describe("Room messages in chronological order on the current timeline path. The sender identifies the author; list returns the Agents eligible for mentions.")),
  resource: Room,
  tool: Read,
  targetSchema: roomReadTargetSchema.nullable().describe(
    `Null reads the latest ${roomReadDefaultLimit} messages. Pass the returned cursor as since to read only newer messages on the current timeline path. If truncated is true on an incremental read, pass the new cursor as since to continue. messageIds selects specific messages by ID.`),
  effect: "read",
  execution: "parallel",
});

export const RoomSend = defineImplementation({
  ...builtin.data("room.send", z.strictObject({
    id: z.string().min(1),
    sentAt: z.string(),
    notified: z.array(roomMemberSchema)
      .describe("Member Agents notified by agent: references in this message."),
  }).describe("Committed message ID, timestamp, and notified members.")),
  resource: Room,
  tool: Send,
  targetSchema: z.strictObject({
    replyTo: z.string().min(1).optional().describe("Optional message ID on the current timeline path to reply to."),
  }).nullable().describe("Null posts a top-level message. replyTo posts a reply. Only explicit agent: references in prose notify matching member Agents other than the sender."),
  effect: "write",
  execution: "sequential",
});

export const RoomSetTopic = defineImplementation({
  ...builtin.data("room.set-topic", z.strictObject({
    topic: z.string().nullable(),
  }).describe("The committed Room topic on the current timeline path, or null when cleared.")),
  resource: Room,
  tool: defineTool({
    id: builtin.name("tool.room_set_topic"),
    name: "room_set_topic",
    description: "Set or clear this Room's discussion topic on the current session timeline.",
    guidelines: [
      "Pass a non-empty string to set the topic, or null (or an empty string) to clear it.",
      "Topic updates are recorded in session history and reconstructed per timeline branch.",
    ],
    argsSchema: z.strictObject({
      topic: roomTopicSchema.nullable().describe("New discussion topic, or null to clear."),
    }).describe("Desired Room topic."),
  }),
  targetSchema: z.null().describe("Applies to this Room."),
  effect: "write",
  execution: "sequential",
});
