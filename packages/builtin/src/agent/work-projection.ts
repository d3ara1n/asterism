import type { ModelItem, SessionSnapshot } from "@asterism-app/sdk/contracts";
import type { PluginContext } from "@asterism-app/sdk/runtime";
import { captureAgentContextTransforms, type AgentContextUnit } from "@asterism-app/builtin-api/runtime";
import { contextMessages, type AgentContext } from "./projection.ts";
import { turnStartRead } from "./input-message.ts";
import type { AttachmentPosition } from "./recorded-attachment.ts";
import { reviewResult } from "./context-pruning.ts";
import { readRecords } from "../shared/record-reading.ts";

export type WorkMessages = (snapshot: Pick<SessionSnapshot, "id" | "records">, agentId: string, context: AgentContext, startsTurn: boolean) => ModelItem[];

function projectUnits(context: AgentContext, turn: number) {
  const turns = new Map<string, number>();
  for (const record of context.path) {
    if (record.kind === "input" && record.data.startsTurn) turn = record.sequence;
    turns.set(record.id, turn);
  }
  // Transformers track positions in the original model projection, including synthetic text.
  const inputOrigins = new Map<string, readonly (number | null)[]>();
  const units: AgentContextUnit[] = [];
  if (context.checkpoint?.data.content.kind === "summary") units.push({ turn: 0, items: [{ item: contextMessages({ ...context, groups: [] })[0]! }] });
  for (const group of context.groups) {
    const first = context.path[group.first]!;
    if (group.inputOrigins) inputOrigins.set(first.id, group.inputOrigins);
    const sourceTurn = group.startRecord !== undefined ? (group.startRecord === null ? 0 : turns.get(group.startRecord)) : turns.get(first.id);
    units.push({ turn: sourceTurn ?? turns.get(first.id) ?? 0, items: group.items.map(item => {
      const record = item.kind === "result" ? group.resultRecords?.get(item.callId) : item.kind === "output" ? null : first;
      const parts = item.kind === "result" ? item.outcome.model : item.parts;
      return record ? { item, origin: { recordId: record.id, parts: parts.map((_, index) => index) } } : { item };
    }) });
  }
  return { units, turn, inputOrigins };
}

/** Work and summary requests share this projection. Retention boundaries use the untransformed timeline. */
export function createWorkProjection(plugin: Pick<PluginContext, "transformers">): WorkMessages {
  return (snapshot, agentId, context, startsTurn) => {
    const run = captureAgentContextTransforms(plugin);
    if (!run) return contextMessages(context);
    const first = context.path[0];
    const initialTurn = first ? readRecords(turnStartRead(agentId, first.id), snapshot.records.all)?.sequence ?? 0 : 0;
    return projectWork(context, snapshot.id, agentId, initialTurn, run, undefined, startsTurn).map(({ item }) => item);
  };
}

export interface WorkItem {
  item: ModelItem;
  /** Parallel to the projected parts, before any attachment is replaced with a budget marker. */
  positions?: readonly (AttachmentPosition | undefined)[];
}

export function projectWork(context: AgentContext, sessionId: string, timelineId: string, initialTurn: number,
  run: ReturnType<typeof captureAgentContextTransforms> | undefined, pruningTargets?: Map<string, string>, startsTurn = false): WorkItem[] {
  const base = projectUnits(context, initialTurn);
  const turn = startsTurn ? (context.path.at(-1)?.sequence ?? 0) + 1 : base.turn;
  const units = run ? run(base.units, { sessionId, timelineId, turn }) : base.units;
  const results = pruningTargets && new Map(context.groups.flatMap(group =>
    Array.from(group.resultRecords?.values() ?? [], record => [record.id, record] as const)));
  const sequences = new Map(context.path.map(record => [record.id, record.sequence]));
  return units.flatMap(unit => unit.items.map(({ item, origin }): WorkItem => {
    if (!origin || item.kind === "output") return { item };
    const sequence = sequences.get(origin.recordId);
    const input = base.inputOrigins.get(origin.recordId);
    const parts = item.kind === "result" ? item.outcome.model : item.parts;
    const positions = parts.map((part, index) => {
      const projected = origin.parts[index];
      const original = input && projected != null ? input[projected] : projected;
      return part.kind === "file" && sequence !== undefined && original != null ? { record: sequence, part: original + 1 } : undefined;
    });
    const record = results?.get(origin.recordId);
    if (item.kind === "result" && record && pruningTargets)
      return { item: reviewResult(item, record, pruningTargets), positions: [undefined, ...positions] };
    return { item, positions };
  }));
}
