import type { RecordInfo } from "@asterism-app/sdk/contracts";

/** Pixel distance from the loaded edge at which adjacent chunks load automatically. */
export const windowPrefetchMarginPx = 600;
/** Minimum off-viewport margin required on a side before chunks on that side may be evicted. */
export const windowEvictionMarginPx = windowPrefetchMarginPx * 2;

export interface RecordWindowConfig {
  /** Target number of records per chunk before splitting at a preferred boundary. */
  readonly chunkSize?: number;
  /** Hard cap on records per chunk when no preferred boundary appears. */
  readonly maxChunkSize?: number;
  /** Minimum records to include in an initial or reset tail window. */
  readonly initialSize?: number;
  /** Resident record count above which off-viewport chunks become eligible for batch eviction. */
  readonly highWatermark?: number;
  /** Target resident record count after a batch eviction. */
  readonly lowWatermark?: number;
  /** Number of chunks on each side of the reading anchor always protected from eviction. */
  readonly safeChunkMargin?: number;
  /** Optional predicate marking preferred chunk start boundaries (for example, turn starts). */
  readonly preferBoundary?: (record: RecordInfo) => boolean;
}

export interface RecordChunk {
  /** Inclusive index into the filtered record list. */
  readonly start: number;
  /** Exclusive index into the filtered record list. */
  readonly end: number;
}

export interface RecordWindowRange {
  /** Inclusive starting record ID of the active window, or undefined when no records exist. */
  readonly from: string | undefined;
  /** Exclusive ending record ID of the active window, or undefined when the window reaches the tip. */
  readonly before: string | undefined;
  /** True when records exist strictly before the active window. */
  readonly earlier: boolean;
  /** True when records exist strictly after the active window. */
  readonly later: boolean;
  /** Number of resource records currently resident in the active window. */
  readonly residentCount: number;
  /** Inclusive first active chunk index. */
  readonly startChunk: number;
  /** Exclusive last active chunk index. */
  readonly endChunk: number;
  /** Total chunks across the observable range. */
  readonly totalChunks: number;
}

export type LocateWindowResult = "inside" | "teleported" | "missing";
export type EvictionSide = "head" | "tail" | null;

export interface RecordEvictOptions {
  /** Record ID near the top of the visible viewport. */
  readonly anchorId?: string | null;
  /** Record ID near the bottom of the visible viewport; defaults to `anchorId`. */
  readonly endAnchorId?: string | null;
  /** True when the viewport is pinned to the live bottom edge. */
  readonly atBottom?: boolean;
  /** Whether head eviction is allowed (defaults to true). */
  readonly allowHead?: boolean;
  /** Whether tail eviction is allowed (defaults to true). */
  readonly allowTail?: boolean;
}

/**
 * Returns true when `next` differs from `previous` solely by adding or removing items at the start.
 * Virtua's `shift` prop requires this exact invariant to preserve scroll position without jitter.
 */
export function isStartShifted<T>(previous: readonly T[], next: readonly T[], keyOf: (item: T) => string): boolean {
  const delta = next.length - previous.length;
  if (delta > 0 && previous.length > 0) {
    return previous.every((item, index) => keyOf(item) === keyOf(next[index + delta]!));
  }
  if (delta < 0 && next.length > 0) {
    const removed = -delta;
    return next.every((item, index) => keyOf(item) === keyOf(previous[index + removed]!));
  }
  return false;
}

const defaultChunkSize = 64;
const defaultMaxChunkSize = 100;
const defaultInitialSize = 80;
const defaultHighWatermark = 320;
const defaultLowWatermark = 200;
const defaultSafeChunkMargin = 1;

/**
 * Partitions an ordered record sequence into forward-aligned chunks.
 * Because splitting scans left-to-right from the lower bound, appending records at the tail
 * leaves every previously closed chunk immutable.
 */
export function partitionRecordChunks(
  records: readonly RecordInfo[],
  chunkSize = defaultChunkSize,
  maxChunkSize = defaultMaxChunkSize,
  preferBoundary?: (record: RecordInfo) => boolean,
): RecordChunk[] {
  if (records.length === 0) return [];
  const target = Math.max(1, chunkSize);
  const cap = Math.max(target, maxChunkSize);
  const chunks: RecordChunk[] = [];
  let start = 0;
  for (let i = 1; i < records.length; i++) {
    const length = i - start;
    if (length >= cap || (length >= target && (!preferBoundary || preferBoundary(records[i]!)))) {
      chunks.push({ start, end: i });
      start = i;
    }
  }
  chunks.push({ start, end: records.length });
  return chunks;
}

function findChunkIndex(chunks: readonly RecordChunk[], recordIndex: number): number {
  let low = 0;
  let high = chunks.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const chunk = chunks[mid]!;
    if (recordIndex < chunk.start) high = mid - 1;
    else if (recordIndex >= chunk.end) low = mid + 1;
    else return mid;
  }
  return -1;
}

/**
 * Frontend-only bidirectional residency window over an ordered record index.
 * Owns forward-aligned chunk selection, automatic earlier/later expansion, O(1) teleportation
 * for locate operations, and one-sided batch eviction using high/low watermark hysteresis.
 */
export class RecordResidencyWindow {
  private readonly chunkSize: number;
  private readonly maxChunkSize: number;
  private readonly initialSize: number;
  readonly highWatermark: number;
  private readonly lowWatermark: number;
  private readonly safeChunkMargin: number;
  private readonly preferBoundary?: (record: RecordInfo) => boolean;

  private initialized = false;
  private startChunk = 0;
  private endChunk = 0;
  private pinnedToTip = true;
  private lastTipId: string | null = null;
  private firstId: string | null = null;

  constructor(config: RecordWindowConfig = {}) {
    this.chunkSize = config.chunkSize ?? defaultChunkSize;
    this.maxChunkSize = Math.max(this.chunkSize, config.maxChunkSize ?? defaultMaxChunkSize);
    this.initialSize = config.initialSize ?? defaultInitialSize;
    this.lowWatermark = config.lowWatermark ?? defaultLowWatermark;
    this.highWatermark = Math.max(this.lowWatermark + this.chunkSize, config.highWatermark ?? defaultHighWatermark);
    this.safeChunkMargin = Math.max(0, config.safeChunkMargin ?? defaultSafeChunkMargin);
    this.preferBoundary = config.preferBoundary;
  }

  /** Reconciles the window against the latest ordered index without evicting or disturbing reading continuity. */
  observe(records: readonly RecordInfo[]): RecordWindowRange {
    const chunks = this.chunksOf(records);
    const tipId = records.at(-1)?.id ?? null;
    const headId = records[0]?.id ?? null;
    const pathChanged = this.initialized && (
      (this.firstId !== null && headId !== this.firstId)
      || (this.lastTipId !== null && !records.some(record => record.id === this.lastTipId))
    );
    const becameNonEmpty = this.firstId === null && headId !== null;

    if (!this.initialized || pathChanged || becameNonEmpty) {
      this.resetToTail(chunks);
      this.initialized = true;
    } else if (chunks.length === 0) {
      this.startChunk = 0;
      this.endChunk = 0;
      this.pinnedToTip = true;
    } else if (this.pinnedToTip) {
      this.endChunk = chunks.length;
      if (this.startChunk >= this.endChunk) this.resetToTail(chunks);
    } else {
      this.startChunk = Math.min(this.startChunk, chunks.length - 1);
      this.endChunk = Math.min(Math.max(this.endChunk, this.startChunk + 1), chunks.length);
      if (this.endChunk === chunks.length) this.pinnedToTip = true;
    }

    this.firstId = headId;
    this.lastTipId = tipId;
    return this.rangeOf(records, chunks);
  }

  /** Expands one chunk toward earlier history. Returns true when the range changed. */
  loadEarlier(records: readonly RecordInfo[]): boolean {
    const chunks = this.chunksOf(records);
    if (!this.initialized) this.observe(records);
    if (this.startChunk <= 0 || chunks.length === 0) return false;
    this.startChunk--;
    return true;
  }

  /** Expands one chunk toward newer history. Returns true when the range changed. */
  loadLater(records: readonly RecordInfo[]): boolean {
    const chunks = this.chunksOf(records);
    if (!this.initialized) this.observe(records);
    if (this.endChunk >= chunks.length) return false;
    this.endChunk++;
    if (this.endChunk >= chunks.length) this.pinnedToTip = true;
    return true;
  }

  /**
   * Ensures a target record is resident.
   * When already inside the active window, does nothing and returns "inside".
   * When outside, teleports the window directly around the target chunk in O(1) fetches.
   */
  locate(records: readonly RecordInfo[], targetId: string): LocateWindowResult {
    const chunks = this.chunksOf(records);
    if (!this.initialized) this.observe(records);
    const index = records.findIndex(record => record.id === targetId);
    if (index < 0) return "missing";
    const targetChunk = findChunkIndex(chunks, index);
    if (targetChunk < 0) return "missing";
    if (targetChunk >= this.startChunk && targetChunk < this.endChunk) return "inside";

    const margin = Math.max(1, this.safeChunkMargin);
    let start = Math.max(0, targetChunk - margin);
    let end = Math.min(chunks.length, targetChunk + margin + 1);
    // When teleporting near the tip, include up to the tip if within one extra step or initial size.
    while (start > 0 && end === chunks.length && chunks[end - 1]!.end - chunks[start]!.start < this.initialSize) {
      start--;
    }
    this.startChunk = start;
    this.endChunk = end;
    this.pinnedToTip = end === chunks.length;
    this.firstId = records[0]?.id ?? null;
    this.lastTipId = records.at(-1)?.id ?? null;
    return "teleported";
  }

  /** Resets the active window back to the newest tail chunks. Returns true when the range changed. */
  jumpToLatest(records: readonly RecordInfo[]): boolean {
    const chunks = this.chunksOf(records);
    const prevStart = this.startChunk;
    const prevEnd = this.endChunk;
    const prevPinned = this.pinnedToTip;
    this.resetToTail(chunks);
    this.initialized = true;
    this.firstId = records[0]?.id ?? null;
    this.lastTipId = records.at(-1)?.id ?? null;
    return prevStart !== this.startChunk || prevEnd !== this.endChunk || prevPinned !== this.pinnedToTip;
  }

  /**
   * Batch-evicts off-viewport chunks from at most ONE side when resident records exceed highWatermark,
   * shrinking down to lowWatermark while always preserving every chunk spanning the visible viewport
   * plus `safeChunkMargin` chunks on each side.
   * Returning a single side guarantees a pure head-trim or pure tail-trim for virtual list shift stability.
   */
  evict(
    records: readonly RecordInfo[],
    options: RecordEvictOptions = {},
  ): EvictionSide {
    if (!this.initialized) return null;
    const chunks = this.chunksOf(records);
    if (chunks.length === 0 || this.startChunk >= this.endChunk) return null;

    const resident = chunks[this.endChunk - 1]!.end - chunks[this.startChunk]!.start;
    if (resident <= this.highWatermark) return null;

    const [anchorStart, anchorEnd] = this.resolveAnchorRange(records, chunks, options);
    const safeStart = Math.max(this.startChunk, anchorStart - this.safeChunkMargin);
    const safeEnd = Math.min(this.endChunk, anchorEnd + this.safeChunkMargin + 1);
    const headAvail = options.allowHead === false ? 0 : safeStart - this.startChunk;
    const tailAvail = options.allowTail === false ? 0 : this.endChunk - safeEnd;
    if (headAvail <= 0 && tailAvail <= 0) return null;

    if (headAvail > 0 && (options.atBottom || headAvail >= tailAvail)) {
      let nextStart = this.startChunk;
      while (nextStart < safeStart) {
        const count = chunks[this.endChunk - 1]!.end - chunks[nextStart]!.start;
        if (count <= this.lowWatermark) break;
        nextStart++;
      }
      if (nextStart > this.startChunk) {
        this.startChunk = nextStart;
        return "head";
      }
      return null;
    }

    if (tailAvail > 0) {
      let nextEnd = this.endChunk;
      while (nextEnd > safeEnd) {
        const count = chunks[nextEnd - 1]!.end - chunks[this.startChunk]!.start;
        if (count <= this.lowWatermark) break;
        nextEnd--;
      }
      if (nextEnd < this.endChunk) {
        this.endChunk = nextEnd;
        this.pinnedToTip = false;
        return "tail";
      }
    }
    return null;
  }

  /** Resets the window so the next observe initializes freshly (for example on boundary change). */
  reset(): void {
    this.initialized = false;
    this.startChunk = 0;
    this.endChunk = 0;
    this.pinnedToTip = true;
    this.lastTipId = null;
    this.firstId = null;
  }

  /** Creates an independent copy starting at the same active window range. */
  fork(): RecordResidencyWindow {
    const copy = new RecordResidencyWindow({
      chunkSize: this.chunkSize,
      maxChunkSize: this.maxChunkSize,
      initialSize: this.initialSize,
      highWatermark: this.highWatermark,
      lowWatermark: this.lowWatermark,
      safeChunkMargin: this.safeChunkMargin,
      preferBoundary: this.preferBoundary,
    });
    copy.initialized = this.initialized;
    copy.startChunk = this.startChunk;
    copy.endChunk = this.endChunk;
    copy.pinnedToTip = this.pinnedToTip;
    copy.lastTipId = this.lastTipId;
    copy.firstId = this.firstId;
    return copy;
  }

  private chunksOf(records: readonly RecordInfo[]): RecordChunk[] {
    return partitionRecordChunks(records, this.chunkSize, this.maxChunkSize, this.preferBoundary);
  }

  private resetToTail(chunks: readonly RecordChunk[]): void {
    if (chunks.length === 0) {
      this.startChunk = 0;
      this.endChunk = 0;
      this.pinnedToTip = true;
      return;
    }
    let start = chunks.length - 1;
    let count = chunks[start]!.end - chunks[start]!.start;
    while (start > 0 && count < this.initialSize) {
      start--;
      count += chunks[start]!.end - chunks[start]!.start;
    }
    this.startChunk = start;
    this.endChunk = chunks.length;
    this.pinnedToTip = true;
  }

  private resolveRecordChunk(records: readonly RecordInfo[], chunks: readonly RecordChunk[], id: string | null | undefined): number | null {
    if (!id) return null;
    const idx = records.findIndex(record => record.id === id);
    if (idx < 0) return null;
    const chunk = findChunkIndex(chunks, idx);
    return chunk >= this.startChunk && chunk < this.endChunk ? chunk : null;
  }

  private resolveAnchorRange(
    records: readonly RecordInfo[],
    chunks: readonly RecordChunk[],
    options: RecordEvictOptions,
  ): [number, number] {
    const startChunk = this.resolveRecordChunk(records, chunks, options.anchorId);
    const endChunk = this.resolveRecordChunk(records, chunks, options.endAnchorId);
    if (options.atBottom && this.pinnedToTip) {
      const tipChunk = this.endChunk - 1;
      const top = startChunk !== null ? Math.min(startChunk, tipChunk) : tipChunk;
      return [top, tipChunk];
    }
    if (startChunk !== null && endChunk !== null) {
      return startChunk <= endChunk ? [startChunk, endChunk] : [endChunk, startChunk];
    }
    if (startChunk !== null) return [startChunk, startChunk];
    if (endChunk !== null) return [endChunk, endChunk];
    const mid = Math.floor((this.startChunk + this.endChunk - 1) / 2);
    return [mid, mid];
  }

  private rangeOf(records: readonly RecordInfo[], chunks: readonly RecordChunk[]): RecordWindowRange {
    if (chunks.length === 0 || this.startChunk >= this.endChunk) {
      return {
        from: undefined,
        before: undefined,
        earlier: false,
        later: false,
        residentCount: 0,
        startChunk: 0,
        endChunk: 0,
        totalChunks: chunks.length,
      };
    }
    const startRecord = chunks[this.startChunk]!.start;
    const endRecord = chunks[this.endChunk - 1]!.end;
    const later = this.endChunk < chunks.length;
    return {
      from: records[startRecord]?.id,
      before: later ? records[endRecord]?.id : undefined,
      earlier: this.startChunk > 0,
      later,
      residentCount: endRecord - startRecord,
      startChunk: this.startChunk,
      endChunk: this.endChunk,
      totalChunks: chunks.length,
    };
  }
}
