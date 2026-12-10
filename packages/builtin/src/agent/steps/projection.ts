import type { RecordInfo, SessionRecord, ToolOutcome } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, decodeExecution, executionRecordIds, type AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import { turnStartRead } from "../input-message.ts";
import type { RecordRead } from "../../shared/record-reading.ts";
import { UpdateStepsResult, isTerminalStepStatus, type AgentStep } from "./contract.ts";

const pageSize = 32;

export interface AgentStepsSnapshot {
  readonly steps: readonly AgentStep[];
  readonly fromEarlierTurn: boolean;
}

export interface StepsHit {
  readonly recordId: string;
  readonly responseId: string;
  readonly ordinal: number;
  readonly steps: readonly AgentStep[];
}

/** Single-slot cache for the immutable timeline prefix strictly before a history window boundary. */
export interface StepsPrefixCache {
  entry: { readonly before: string; readonly hit: StepsHit | null } | null;
}

export interface AgentStepsReadOptions {
  /** Conversation records already fetched for [from, tip], in timeline order. */
  readonly loaded?: readonly SessionRecord[];
  /** Inclusive starting record ID of loaded; undefined means loaded begins at index[0]. */
  readonly from?: string;
  /** Optional prefix cache retained with the conversation reading window. */
  readonly cache?: StepsPrefixCache;
}

function decodeStepsOutcome(name: string, outcome: ToolOutcome | null): readonly AgentStep[] | null {
  if (outcome?.kind !== "succeeded") return null;
  if (outcome.implementation !== undefined && outcome.implementation.id !== UpdateStepsResult.id) return null;
  if (outcome.implementation === undefined && name !== "update_steps") return null;
  const parsed = UpdateStepsResult.schema.safeParse(outcome.data);
  return parsed.success ? parsed.data.steps : null;
}

function decodeStepsBlock(block: AgentResponseBlock): readonly AgentStep[] | null {
  if (block.kind !== "toolcall" || block.phantom) return null;
  return decodeStepsOutcome(block.name, block.outcome);
}

function isPendingStepsBlock(block: AgentResponseBlock): boolean {
  if (block.kind !== "toolcall" || block.phantom || block.outcome !== null) return false;
  return block.name === "update_steps";
}

function mergeStepsHit(newer: StepsHit | null, older: StepsHit | null): StepsHit | null {
  if (!newer) return older;
  if (!older) return newer;
  if (older.responseId === newer.responseId && older.ordinal > newer.ordinal) return older;
  return newer;
}

function scanRecords(records: readonly SessionRecord[], initial: StepsHit | null): {
  best: StepsHit | null; done: boolean; sawPending: boolean;
} {
  let best = initial;
  let sawPending = false;
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    if (best) {
      const input = AgentInputMessage.decode(record);
      if (input?.status === "known" && input.data.startsTurn) return { best, done: true, sawPending };
    }
    const decoded = decodeExecution(record);
    if (decoded?.status !== "known") continue;
    const { block } = decoded.data;
    if (isPendingStepsBlock(block)) sawPending = true;
    if (best && block.responseId !== best.responseId) return { best, done: true, sawPending };
    const steps = decodeStepsBlock(block);
    if (!steps || block.kind !== "toolcall") continue;
    if (!best || block.ordinal > best.ordinal) {
      best = { recordId: record.id, responseId: block.responseId, ordinal: block.ordinal, steps };
    }
  }
  return { best, done: false, sawPending };
}

function* findLatestTurnPos(
  index: readonly RecordInfo[],
  agentId: string,
  options?: AgentStepsReadOptions,
  fromPos = 0,
): RecordRead<number> {
  if (options?.loaded) {
    for (let i = options.loaded.length - 1; i >= 0; i--) {
      const input = AgentInputMessage.decode(options.loaded[i]!);
      if (input?.status === "known" && input.data.startsTurn) {
        return index.findIndex(record => record.id === input.record.id);
      }
    }
    if (fromPos <= 0) return -1;
    const hasEarlierInput = index.slice(0, fromPos)
      .some(record => record.source?.resource?.id === agentId && record.contract.id === AgentInputMessage.id);
    if (!hasEarlierInput) return -1;
    const earlierTurn = yield* turnStartRead(agentId, options.from);
    return earlierTurn ? index.findIndex(record => record.id === earlierTurn.id) : -1;
  }
  const latestTurn = yield* turnStartRead(agentId);
  return latestTurn ? index.findIndex(record => record.id === latestTurn.id) : -1;
}

/**
 * Resolve the active steps snapshot for an Agent from its timeline.
 * Reuses loaded conversation records when supplied and caches the immutable prefix before `from`
 * so long sessions without steps avoid repeated full-history scans.
 */
export function* agentStepsRead(
  index: readonly RecordInfo[],
  agentId: string,
  options?: AgentStepsReadOptions,
): RecordRead<AgentStepsSnapshot | null> {
  const fromPos = options?.from ? index.findIndex(record => record.id === options.from) : 0;
  const latestTurnPos = yield* findLatestTurnPos(index, agentId, options, fromPos);

  let best: StepsHit | null = null;
  let before: string | undefined;
  let stopAt: string | undefined;
  let cachedHit: StepsHit | null = null;
  let mergeCachedHit = false;
  let shouldScan = true;
  let cachingPrefix = false;
  let sawPending = false;

  if (options?.loaded) {
    const windowScan = scanRecords(options.loaded, null);
    best = windowScan.best;
    const hasEarlierExecution = fromPos > 0 && index.slice(0, fromPos).some(
      record => record.source?.resource?.id === agentId && executionRecordIds.includes(record.contract.id),
    );
    const cachedEntry = options.cache?.entry ?? null;
    const cachedPos = cachedEntry ? index.findIndex(record => record.id === cachedEntry.before) : -1;

    if (windowScan.done || !hasEarlierExecution) {
      shouldScan = false;
    } else if (cachedEntry && options.from && cachedPos === fromPos) {
      best = mergeStepsHit(best, cachedEntry.hit);
      shouldScan = false;
    } else if (cachedEntry && options.from && cachedPos >= 0 && cachedPos < fromPos) {
      const hasDeltaExecution = index.slice(cachedPos, fromPos).some(
        record => record.source?.resource?.id === agentId && executionRecordIds.includes(record.contract.id),
      );
      cachingPrefix = !best && Boolean(options.cache);
      if (!hasDeltaExecution) {
        best = mergeStepsHit(best, cachedEntry.hit);
        shouldScan = false;
        if (cachingPrefix && options.cache) {
          options.cache.entry = { before: options.from, hit: best };
        }
      } else {
        before = options.from;
        stopAt = cachedEntry.before;
        cachedHit = cachedEntry.hit;
        mergeCachedHit = true;
      }
    } else {
      before = options.from;
      cachingPrefix = !best && Boolean(options.from && options.cache);
    }
  }

  if (shouldScan) {
    let done = false;
    for (;;) {
      const records: readonly SessionRecord[] = yield {
        scope: "timeline",
        contracts: executionRecordIds,
        source: agentId,
        edge: "last",
        limit: pageSize,
        ...(stopAt ? { from: stopAt } : {}),
        before,
      };
      if (!records.length) break;
      const batch = scanRecords(records, best);
      best = batch.best;
      if (batch.sawPending) sawPending = true;
      if (batch.done) {
        done = true;
        break;
      }
      if (records.length < pageSize || (stopAt && records[0]!.id === stopAt)) break;
      before = records[0]!.id;
    }
    if (!done && mergeCachedHit) {
      best = mergeStepsHit(best, cachedHit);
    }
    if (cachingPrefix && !sawPending && options?.from && options.cache) {
      options.cache.entry = { before: options.from, hit: best };
    }
  }

  if (!best) return null;
  const recordPos = index.findIndex(record => record.id === best.recordId);
  const fromEarlierTurn = latestTurnPos >= 0 && recordPos >= 0 && recordPos < latestTurnPos;
  return visibleSteps(best.steps, fromEarlierTurn);
}

/** Apply visibility rules: empty lists clear immediately; all-terminal lists clear once a newer turn starts. */
export function visibleSteps(steps: readonly AgentStep[], fromEarlierTurn: boolean): AgentStepsSnapshot | null {
  if (steps.length === 0) return null;
  if (fromEarlierTurn && steps.every(step => isTerminalStepStatus(step.status))) return null;
  return { steps, fromEarlierTurn };
}
