import { agentUrl, referenceMarkdown, type Decoded, type Json, type SessionSnapshot } from "@asterism-app/sdk/contracts";
import { resourceEventText } from "@asterism-app/builtin-api/contracts";
import {
  RoomMessage, RoomTopicChanged, roomReadDefaultLimit,
  type RoomEntry, type RoomPart, type RoomReadTarget, type RoomRecordEntry, type RoomRecordSender, type RoomSender,
} from "./contract.ts";

export function normalizeTopic(topic: string | null | undefined): string | null {
  if (topic === null || topic === undefined) return null;
  const trimmed = topic.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function foldRoomTopic(snapshot: SessionSnapshot, roomId: string): string | null {
  const latest = snapshot.records.last(RoomTopicChanged, { scope: "timeline", source: roomId });
  return latest?.status === "known" ? latest.data.topic : null;
}

function toRecordEntry(decoded: Decoded<typeof RoomMessage.schema._output>): RoomRecordEntry | null {
  if (decoded.status !== "known") return null;
  return {
    id: decoded.record.id,
    sentAt: decoded.record.createdAt,
    sender: decoded.data.sender,
    parts: decoded.data.parts,
    ...(decoded.data.replyTo ? { replyTo: decoded.data.replyTo } : {}),
  };
}

export function toModelRoomSender(sender: RoomRecordSender): RoomSender {
  if (sender.kind === "user") return sender;
  const { resourceId: _id, ...author } = sender;
  return author;
}

export function toModelRoomEntry(entry: RoomRecordEntry): RoomEntry {
  return {
    id: entry.id,
    sentAt: entry.sentAt,
    sender: toModelRoomSender(entry.sender),
    parts: entry.parts,
    ...(entry.replyTo ? { replyTo: entry.replyTo } : {}),
  };
}

export function hasRoomMessage(snapshot: SessionSnapshot, roomId: string, messageId: string): boolean {
  return snapshot.records.index({ scope: "timeline", source: roomId, contracts: [RoomMessage.id], ids: [messageId] }).length > 0;
}

export type RoomPageOutcome =
  | { kind: "ok"; messages: RoomRecordEntry[]; cursor: string | null; truncated: boolean }
  | { kind: "invalid_cursor" };

export function readRoomPage(snapshot: SessionSnapshot, roomId: string, target: RoomReadTarget | null): RoomPageOutcome {
  if (target?.messageIds) {
    const entries = snapshot.records.query(RoomMessage, {
      scope: "timeline", source: roomId, ids: target.messageIds,
    }).map(toRecordEntry).filter((entry): entry is RoomRecordEntry => entry !== null);
    return { kind: "ok", messages: entries, cursor: entries.at(-1)?.id ?? null, truncated: false };
  }

  const limit = target?.limit ?? roomReadDefaultLimit;

  if (target?.since) {
    if (!hasRoomMessage(snapshot, roomId, target.since)) return { kind: "invalid_cursor" };
    // `from` is inclusive, so request limit + 2 to skip `since` itself and detect truncation cleanly.
    const rows = snapshot.records.query(RoomMessage, {
      scope: "timeline", source: roomId, from: target.since, edge: "first", limit: limit + 2,
    });
    const after = rows.filter(row => row.record.id !== target.since);
    const truncated = after.length > limit;
    const messages = after.slice(0, limit).map(toRecordEntry).filter((entry): entry is RoomRecordEntry => entry !== null);
    return { kind: "ok", messages, cursor: messages.at(-1)?.id ?? target.since, truncated };
  }

  const rows = snapshot.records.query(RoomMessage, {
    scope: "timeline", source: roomId, edge: "last", limit: limit + 1,
  });
  const truncated = rows.length > limit;
  const slice = truncated ? rows.slice(rows.length - limit) : rows;
  const messages = slice.map(toRecordEntry).filter((entry): entry is RoomRecordEntry => entry !== null);
  return { kind: "ok", messages, cursor: messages.at(-1)?.id ?? null, truncated };
}

export function roomMessageText(parts: readonly RoomPart[]): string {
  return parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n").trim();
}

export function formatRoomMentionNotification(input: {
  roomId: string;
  roomTitle: string;
  messageId: string;
  sender: RoomSender;
  replyTo?: string;
  text: string;
}): string {
  const author = input.sender;
  const from = author.kind === "user" ? "User"
    : author.kind === "agent" ? referenceMarkdown(author.title, agentUrl(author.title))
    : `${author.kind === "resource" ? author.resourceKind : "Reactor"} ${author.title}`;
  const body = [`${from} mentioned you in **${input.roomTitle}**`];
  if (input.text) body.push("", input.text);
  const sender: Json = author.kind === "user" ? "user" : author;
  return resourceEventText({
    event: "room.mention",
    room: input.roomId,
    message: input.messageId,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    sender,
  }, body.join("\n"));
}
