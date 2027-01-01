import type { RecordInfo } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { RecordResidencyWindow, type RecordWindowRange } from "../shared/record-window.ts";
import { observeRecords, type HistoryObservation } from "../shared/history-observation.ts";
import { RoomMessage, type RoomRecordEntry } from "./contract.ts";

export interface RoomWindowReading extends RecordWindowRange {
  readonly messages: readonly RoomRecordEntry[];
  readonly index: readonly RecordInfo[];
}

/** Messages are immutable appends. Resolve the tip on the same path as the window:
 * a canvas node's presentation can still belong to the previous render. */
export function observeRoom(previous: HistoryObservation | null, snapshot: RendererSessionSnapshot | null, roomId: string) {
  if (!snapshot) return null;
  const latest = snapshot.records.index({ scope: "timeline", source: roomId, contracts: [RoomMessage.id], edge: "last" })[0];
  return observeRecords(previous, snapshot, JSON.stringify([roomId, latest?.id]));
}

/** Reads the active Room residency window directly from the session's frontend record store. */
export async function readRoomWindow(
  snapshot: RendererSessionSnapshot,
  roomId: string,
  window: RecordResidencyWindow,
  signal?: AbortSignal,
): Promise<RoomWindowReading> {
  signal?.throwIfAborted();
  const index = snapshot.records.index({ scope: "timeline", source: roomId, contracts: [RoomMessage.id] });
  const range = window.observe(index);
  if (!range.from) return { messages: [], index, ...range };
  const query = {
    scope: "timeline" as const,
    source: roomId,
    contracts: [RoomMessage.id],
    from: range.from,
    ...(range.before ? { before: range.before } : {}),
  };
  const records = await snapshot.records.all(query, { signal });
  const messages: RoomRecordEntry[] = [];
  for (const record of records) {
    const decoded = RoomMessage.decode(record);
    if (decoded?.status !== "known") continue;
    messages.push({
      id: record.id,
      sentAt: record.createdAt,
      sender: decoded.data.sender,
      parts: decoded.data.parts,
      ...(decoded.data.replyTo ? { replyTo: decoded.data.replyTo } : {}),
    });
  }
  return { messages, index, ...range };
}
