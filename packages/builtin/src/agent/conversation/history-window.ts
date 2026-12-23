import type { RecordInfo } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, ContextPruning, ContextCheckpoint, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import type { StepsPrefixCache } from "../steps/projection.ts";
import type { InputPreview } from "./navigation.ts";
import { RecordResidencyWindow, type EvictionSide, type LocateWindowResult, type RecordEvictOptions, type RecordWindowConfig } from "../../shared/record-window.ts";

export interface HistoryBoundary { checkpointId: string; startId: string }
export interface HistoryRange {
  boundary: HistoryBoundary | null;
  from?: string;
  before?: string;
  earlier: boolean;
  later: boolean;
  residentCount: number;
}
export type ConversationLocateResult = LocateWindowResult | "before-boundary";
export const conversationRecordIds: readonly string[] = [AgentInputMessage.id, ContextPruning.id, ContextCheckpoint.id, ...executionRecordIds];

export function belongsToConversation(record: RecordInfo, source: string, group: string | null): boolean {
  return record.source?.resource?.id === source && (record.group ?? null) === group;
}

const conversationWindowConfig: RecordWindowConfig = {
  chunkSize: 64,
  maxChunkSize: 100,
  initialSize: 80,
  highWatermark: 320,
  lowWatermark: 200,
  safeChunkMargin: 1,
  preferBoundary: record => record.contract.id === AgentInputMessage.id,
};

/**
 * Frontend-only residency window for one Agent conversation or one Reactor run.
 * Keeps the checkpoint lower bound pinned across appended checkpoints while delegating
 * forward-aligned chunking, bidirectional auto-loading, O(1) locate teleportation, and
 * watermark batch eviction to RecordResidencyWindow.
 */
export class ConversationHistoryWindow {
  private initialized = false;
  private tip: string | null = null;
  private boundary: HistoryBoundary | null = null;
  private readonly residency: RecordResidencyWindow;
  readonly stepsPrefix: StepsPrefixCache = { entry: null };
  /** Immutable input display data only. The current path supplies membership and order on each read. */
  readonly inputPreviews = new Map<string, InputPreview | null>();

  constructor(
    readonly source: string,
    readonly group: string | null = null,
    config: RecordWindowConfig = conversationWindowConfig,
    residency: RecordResidencyWindow = new RecordResidencyWindow(config),
  ) {
    this.residency = residency;
  }

  get highWatermark(): number {
    return this.residency.highWatermark;
  }

  get query() {
    return { scope: "timeline" as const, source: this.source, group: this.group };
  }

  /** Agent checkpoints and feedback can point at any session position, even another resource's.
   * A run only uses positions within its own group. */
  get positions() {
    return this.group === null ? { scope: "timeline" as const } : this.query;
  }

  observe(path: readonly RecordInfo[], checkpoint: HistoryBoundary | null, follow = false): HistoryRange {
    if (!this.initialized || (follow && checkpoint?.checkpointId !== this.boundary?.checkpointId)
      || (this.tip === null && path.length > 0) || (this.tip !== null && !path.some(record => record.id === this.tip))) {
      this.boundary = checkpoint;
      this.residency.reset();
      this.inputPreviews.clear();
      this.initialized = true;
    }
    this.tip = path.at(-1)?.id ?? null;
    const bound = this.lowerBound(path);
    const records = this.conversationRecords(path, bound);
    const range = this.residency.observe(records);
    const from = range.earlier ? range.from : path[bound]?.id;
    return {
      boundary: this.boundary,
      from,
      before: range.before,
      earlier: range.earlier,
      later: range.later,
      residentCount: range.residentCount,
    };
  }

  /** Independent readers can start at the same range without moving the card's reading window. */
  fork(): ConversationHistoryWindow {
    const window = new ConversationHistoryWindow(this.source, this.group, conversationWindowConfig, this.residency.fork());
    window.initialized = this.initialized;
    window.tip = this.tip;
    window.boundary = this.boundary;
    return window;
  }

  /** Expands one chunk earlier. Retained as `expand` for callers like ShareDialog. */
  expand(path: readonly RecordInfo[]): boolean {
    return this.loadEarlier(path);
  }

  loadEarlier(path: readonly RecordInfo[]): boolean {
    const bound = this.lowerBound(path);
    return this.residency.loadEarlier(this.conversationRecords(path, bound));
  }

  loadLater(path: readonly RecordInfo[]): boolean {
    const bound = this.lowerBound(path);
    return this.residency.loadLater(this.conversationRecords(path, bound));
  }

  /**
   * Locates a target conversation record in O(1) fetches.
   * Targets preceding the active checkpoint boundary fail immediately without reading bodies.
   */
  locate(path: readonly RecordInfo[], targetId: string): ConversationLocateResult {
    const bound = this.lowerBound(path);
    const pos = path.findIndex(record => record.id === targetId);
    if (pos < 0 || !this.isConversationRecord(path[pos]!)) return "missing";
    if (pos < bound) return "before-boundary";
    return this.residency.locate(this.conversationRecords(path, bound), targetId);
  }

  jumpToLatest(path: readonly RecordInfo[]): boolean {
    const bound = this.lowerBound(path);
    return this.residency.jumpToLatest(this.conversationRecords(path, bound));
  }

  evict(
    path: readonly RecordInfo[],
    options: RecordEvictOptions = {},
  ): EvictionSide {
    const bound = this.lowerBound(path);
    return this.residency.evict(this.conversationRecords(path, bound), options);
  }

  private isConversationRecord(record: RecordInfo): boolean {
    return belongsToConversation(record, this.source, this.group) && conversationRecordIds.includes(record.contract.id);
  }

  private conversationRecords(path: readonly RecordInfo[], bound: number): RecordInfo[] {
    const records: RecordInfo[] = [];
    for (let i = bound; i < path.length; i++) {
      const record = path[i]!;
      if (this.isConversationRecord(record)) records.push(record);
    }
    return records;
  }

  private lowerBound(path: readonly RecordInfo[]): number {
    const boundary = this.boundary ? path.findIndex(record => record.id === this.boundary!.startId) : 0;
    if (boundary < 0) throw new Error("The conversation reading boundary is outside the current path.");
    return boundary;
  }
}
