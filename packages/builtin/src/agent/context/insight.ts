import { completionData, type ModelInputPart, type ModelItem, type SessionSnapshot, type SessionRecord, type ModelBlock, type RecordInfo } from "@asterism-app/sdk/contracts";
import { contextMessages, agentContextRead, agentCheckpointRead, effectivePruning, changedByPruning, type CheckpointSelection, type AgentContext } from "../context-projection.ts";
import { decodeExecution, executionRecordIds, AgentRequestContext, ContextPruning, type AgentRequestContextData, type TimelinePosition, type AgentTimelineSnapshot } from "@asterism-app/builtin-api/contracts";
import { readRecords, type RecordRead } from "../../shared/record-reading.ts";
import { nativeCheckpointCharacters } from "../context-budget.ts";

/** Only measured categories have rows. A measured zero is distinct from an absent measurement. */
export function systemComposition(blocks: NonNullable<AgentRequestContextData["system"]>) {
  const sizes: Partial<Record<typeof blocks[number]["kind"], number>> = {};
  let total = 0;
  for (const block of blocks) {
    sizes[block.kind] = (sizes[block.kind] ?? 0) + block.characters;
    total += block.characters;
  }
  return { total, sizes };
}

/** Fixed categories and display order for conversation composition. */
export const conversationCategories = ["user", "agentMessage", "eventMessage", "assistant", "thinking", "toolcall", "result", "context", "checkpoint"] as const;
export type ConversationCategory = typeof conversationCategories[number];

export interface ContextInsight {
  /** A report with an unknown checkpoint cannot describe the selected projection. */
  usage: { input: number; model: string; scope: string; staleAfterMaintenance: boolean } | null;
  conversation: { characters: Record<ConversationCategory, number>; total: number; files: number };
  /** Terminal extension from the same work request used for window usage. */
  system: { responseId: string; diagnostics: AgentRequestContextData } | null;
}

/** Character counts use Unicode code points, matching request diagnostics. */
export const characters = (text: string) => [...text].length;

function addParts(parts: readonly ModelInputPart[], category: ConversationCategory, target: ContextInsight["conversation"]) {
  for (const part of parts) {
    if (part.kind === "text") target.characters[category] += characters(part.text);
    else target.files++;
  }
}
function addItem(item: ModelItem, inputCategory: "user" | "agentMessage" | "eventMessage", target: ContextInsight["conversation"]) {
  if (item.kind === "input" || item.kind === "context")
    return addParts(item.parts, item.kind === "input" ? inputCategory : "context", target);
  if (item.kind === "result") return addParts(item.outcome.model, "result", target);
  if (item.kind !== "output") return;
  for (const part of item.parts) {
    if (part.kind === "text") target.characters.assistant += characters(part.text);
    else if (part.kind === "thinking") target.characters.thinking += characters(part.text || part.summary);
    else target.characters.toolcall += characters(part.input.kind === "structured" ? JSON.stringify(part.input.value) : part.input.text);
  }
}

/** Reads only the current path; conversation composition reuses the next request's model projection, while window usage and the system section use only saved actual measurements. */
export function contextInsight(snapshot: Pick<SessionSnapshot, "records">, agentId: string): ContextInsight {
  return readRecords(agentInsightRead(snapshot.records.index({ scope: "timeline" }), agentId), snapshot.records.all);
}
export function* agentInsightRead(index: readonly RecordInfo[], agentId: string, selection?: CheckpointSelection): RecordRead<ContextInsight> {
  const context = yield* agentContextRead(index, agentId, selection);
  const measurement = latestTimelineMeasurement(context) ?? (yield* latestMeasurementRead(agentId, context.path[0]?.id));
  return contextInsightFromRecords(context, measurement, staleMeasurement(context, measurement));
}
export function* agentMeasurementsRead(index: readonly RecordInfo[], agentId: string, selection?: CheckpointSelection): RecordRead<Pick<ContextInsight, "usage" | "system">> {
  const measurement = yield* latestMeasurementRead(agentId);
  if (!measurement) return { usage: null, system: null };
  const { checkpoint } = yield* agentCheckpointRead(index, agentId, selection);
  const staleAfterMaintenance = changedCheckpoint(measurement, checkpoint) || (yield* hasEffectiveMaintenanceAfter(index, agentId, measurement.record.sequence));
  return contextMeasurements(staleAfterMaintenance, measurement);
}
function changedCheckpoint(measurement: ContextMeasurement, checkpoint: AgentContext["checkpoint"]) {
  const used = completionData(measurement.block.completion!, AgentRequestContext)?.checkpointId;
  return used !== (checkpoint?.record.id ?? null);
}
function* hasEffectiveMaintenanceAfter(index: readonly RecordInfo[], agentId: string, afterSequence: number): RecordRead<boolean> {
  const pruningIds: string[] = [];
  for (const record of index) {
    if (record.source?.resource?.id !== agentId || record.sequence <= afterSequence) continue;
    if (record.contract.id === ContextPruning.id) pruningIds.push(record.id);
  }
  if (!pruningIds.length) return false;
  const records = yield { scope: "timeline", ids: pruningIds };
  return records.some(effectivePruning);
}
function* latestMeasurementRead(agentId: string, before?: string): RecordRead<ContextMeasurement | null> {
  let limit = 1;
  for (;;) {
    const records = yield { scope: "timeline", contracts: executionRecordIds, source: agentId, before, edge: "last", limit };
    const measurement = contextMeasurement(records, agentId);
    if (measurement || !records.length) return measurement;
    before = records[0]!.id;
    limit = 32;
  }
}
interface ContextMeasurement { record: TimelinePosition; block: ModelBlock }
function latestTimelineMeasurement(timeline: AgentTimelineSnapshot): ContextMeasurement | null {
  const record = timeline.path.findLast(entry => entry.kind === "execution" && entry.block.completion);
  return record?.kind === "execution" ? { record, block: record.block } : null;
}
function staleMeasurement(timeline: AgentTimelineSnapshot, measurement: ContextMeasurement | null) {
  return measurement !== null && (changedCheckpoint(measurement, timeline.checkpoint) || timeline.path.some(record =>
    record.sequence > measurement.record.sequence && changedByPruning(record)));
}
function contextMeasurement(records: readonly SessionRecord[], agentId: string): ContextMeasurement | null {
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index]!;
    if (record.source?.resource?.id !== agentId) continue;
    const execution = decodeExecution(record);
    if (execution?.status === "known" && execution.data.block.completion) return { record, block: execution.data.block };
  }
  return null;
}
function contextInsightFromRecords(context: AgentContext, measurement: ContextMeasurement | null, staleAfterMaintenance: boolean): ContextInsight {
  const conversation: ContextInsight["conversation"] = {
    characters: Object.fromEntries(conversationCategories.map(category => [category, 0])) as Record<ConversationCategory, number>,
    total: 0, files: 0,
  };
  const content = context.checkpoint?.data.content;
  if (content?.kind === "native") conversation.characters.checkpoint = nativeCheckpointCharacters(content);
  if (content?.kind === "summary") {
    // Summary measurements include the prompt envelope actually projected.
    const summary = contextMessages(context)[0]!;
    if (summary.kind === "context") addParts(summary.parts, "checkpoint", conversation);
  }
  for (const group of context.groups) {
    const input = context.path[group.first]!;
    const sender = input.kind === "input" ? input.data.sender.kind : "user";
    const category = sender === "user" ? "user" : sender === "agent" ? "agentMessage" : "eventMessage";
    group.items.forEach(item => addItem(item, category, conversation));
  }
  conversation.total = conversationCategories.reduce((sum, category) => sum + conversation.characters[category], 0);
  return { conversation, ...contextMeasurements(staleAfterMaintenance, measurement) };
}
function contextMeasurements(staleAfterMaintenance: boolean, measurement: ContextMeasurement | null): Pick<ContextInsight, "usage" | "system"> {
  let usage: ContextInsight["usage"] = null, system: ContextInsight["system"] = null;
  if (measurement?.block.completion) {
    const { block } = measurement;
    const diagnostics = completionData(block.completion, AgentRequestContext);
    if (diagnostics) system = { responseId: block.responseId, diagnostics };
    const input = block.completion?.usage?.input;
    if (input != null) usage = { input, model: block.source.model, scope: block.source.scope, staleAfterMaintenance };
  }
  return { usage, system };
}

/** Allocates tiles by largest remainder, with at least one tile per nonzero category; details provide exact values. */
export function allocateTiles(values: readonly number[], tiles: number): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map(value => value / total * tiles);
  const counts = exact.map((value, index) => values[index]! > 0 ? Math.max(1, Math.floor(value)) : 0);
  let rest = tiles - counts.reduce((sum, value) => sum + value, 0);
  const order = exact.map((value, index) => ({ index, remainder: value - Math.floor(value) })).filter(({ index }) => values[index]! > 0);
  order.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; rest > 0 && order.length; i = (i + 1) % order.length, rest--) counts[order[i]!.index]!++;
  // Reclaim tiles from the largest category when minimum allocations exceed the total.
  while (rest < 0) { const largest = counts.indexOf(Math.max(...counts)); counts[largest]!--; rest++; }
  return counts;
}
