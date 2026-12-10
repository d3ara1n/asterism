import { describe, expect, it } from "vitest";
import type { RecordInfo } from "@asterism-app/sdk/contracts";
import { RecordResidencyWindow, isStartShifted, partitionRecordChunks } from "./record-window.ts";

function makeRecords(count: number, contractAt: (index: number) => string = () => "example/msg"): RecordInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    sessionId: "s",
    id: `r-${i}`,
    parentId: i > 0 ? `r-${i - 1}` : null,
    sequence: i + 1,
    createdAt: "2026-12-10T00:00:00Z",
    contract: { id: contractAt(i) },
    source: null,
    pending: false,
  }));
}

describe("Forward-aligned chunk partitioning", () => {
  it("keeps closed chunk boundaries immutable as records append at the tail", () => {
    const initial = makeRecords(150);
    const before = partitionRecordChunks(initial, 64, 100);
    expect(before).toEqual([
      { start: 0, end: 64 },
      { start: 64, end: 128 },
      { start: 128, end: 150 },
    ]);

    const extended = makeRecords(210);
    const after = partitionRecordChunks(extended, 64, 100);
    // The first two closed chunks stay byte-for-byte identical.
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(after.slice(2)).toEqual([
      { start: 128, end: 192 },
      { start: 192, end: 210 },
    ]);
  });

  it("aligns chunk boundaries to preferred turn starts and falls back to maxChunkSize on huge turns", () => {
    // Turn starts at 0, 72 (preferred split >= 64), and then no turn start until 200 (hits cap 100 at 172).
    const records = makeRecords(210, i => (i === 0 || i === 72 || i === 200 ? "turn" : "step"));
    const chunks = partitionRecordChunks(records, 64, 100, r => r.contract.id === "turn");
    expect(chunks).toEqual([
      { start: 0, end: 72 },
      { start: 72, end: 172 },
      { start: 172, end: 210 },
    ]);
  });
});

describe("RecordResidencyWindow bidirectional loading, hysteresis eviction, and O(1) locate", () => {
  it("loads an initial bounded tail window, tracks new tail appends, and expands earlier chunk by chunk", () => {
    const records = makeRecords(260);
    const window = new RecordResidencyWindow({ chunkSize: 64, maxChunkSize: 100, initialSize: 80 });
    // Chunks: [0,64), [64,128), [128,192), [192,256), [256,260).
    // Initial tail needs >= 80 records -> [192,260) = 68 < 80 -> includes [128,260) = 132 records.
    const first = window.observe(records);
    expect(first).toMatchObject({ from: "r-128", before: undefined, earlier: true, later: false, residentCount: 132 });

    // Appending at the tip extends the pinned window without shifting startChunk.
    const grown = makeRecords(280);
    expect(window.observe(grown)).toMatchObject({ from: "r-128", before: undefined, earlier: true, later: false, residentCount: 152 });

    expect(window.loadEarlier(grown)).toBe(true);
    expect(window.observe(grown)).toMatchObject({ from: "r-64", before: undefined, earlier: true, later: false });

    expect(window.loadEarlier(grown)).toBe(true);
    expect(window.observe(grown)).toMatchObject({ from: "r-0", before: undefined, earlier: false, later: false });
    expect(window.loadEarlier(grown)).toBe(false);
  });

  it("batch-evicts only after exceeding highWatermark down to lowWatermark while protecting the reading anchor", () => {
    const records = makeRecords(400);
    const window = new RecordResidencyWindow({
      chunkSize: 64,
      maxChunkSize: 64,
      initialSize: 64,
      highWatermark: 320,
      lowWatermark: 192,
      safeChunkMargin: 1,
    });
    // Start at tail [320, 400) -> expand up to 336 records (> 320) across [64, 400).
    window.observe(records);
    while (window.observe(records).residentCount <= 320) window.loadEarlier(records);
    const expanded = window.observe(records);
    expect(expanded.residentCount).toBeGreaterThan(320);

    // At the bottom, batch-evicts head chunks in one shot down to <= 192.
    expect(window.evict(records, { atBottom: true })).toBe("head");
    const afterHeadEvict = window.observe(records);
    expect(afterHeadEvict.residentCount).toBeLessThanOrEqual(192);
    expect(afterHeadEvict.earlier).toBe(true);
    expect(afterHeadEvict.later).toBe(false);
    // Below highWatermark -> no further eviction (hysteresis).
    expect(window.evict(records, { atBottom: true })).toBeNull();

    // Expand all the way to the start, anchor near the top -> evicts from the tail only, preserving safe margin around anchor.
    while (window.loadEarlier(records)) { /* expand to head */ }
    expect(window.evict(records, { anchorId: "r-10", atBottom: false })).toBe("tail");
    const afterTailEvict = window.observe(records);
    expect(afterTailEvict.from).toBe("r-0");
    expect(afterTailEvict.earlier).toBe(false);
    expect(afterTailEvict.later).toBe(true);
    expect(afterTailEvict.before).toBeDefined();
    expect(afterTailEvict.residentCount).toBeLessThanOrEqual(192);
  });

  it("teleports directly around a distant record in O(1), loads later toward tip, and jumps back to latest", () => {
    const records = makeRecords(500);
    const window = new RecordResidencyWindow({ chunkSize: 64, maxChunkSize: 64, initialSize: 64, safeChunkMargin: 1 });
    window.observe(records);

    expect(window.locate(records, "nonexistent")).toBe("missing");
    expect(window.locate(records, "r-490")).toBe("inside");

    // Target r-70 is in chunk 1 ([64, 128)); teleport centers [0, 3) = [0, 192).
    expect(window.locate(records, "r-70")).toBe("teleported");
    const landed = window.observe(records);
    expect(landed).toMatchObject({ from: "r-0", before: "r-192", earlier: false, later: true, residentCount: 192 });

    // New records appended at tip do not disturb an unpinned historical window.
    const appended = makeRecords(550);
    expect(window.observe(appended)).toMatchObject({ from: "r-0", before: "r-192", earlier: false, later: true });

    // Scrolling forward loads the next chunk.
    expect(window.loadLater(appended)).toBe(true);
    expect(window.observe(appended)).toMatchObject({ from: "r-0", before: "r-256", later: true });

    // Jumping back to latest resets straight to the tip and resumes pinning.
    expect(window.jumpToLatest(appended)).toBe(true);
    const atTip = window.observe(appended);
    expect(atTip.later).toBe(false);
    expect(atTip.before).toBeUndefined();
    expect(atTip.earlier).toBe(true);
  });

  it("resets cleanly when the timeline rewinds or switches branches", () => {
    const original = makeRecords(200);
    const window = new RecordResidencyWindow({ chunkSize: 64, maxChunkSize: 64, initialSize: 64 });
    window.observe(original);
    window.locate(original, "r-10");
    expect(window.observe(original).later).toBe(true);

    // Rewind drops the previously seen tip -> window resets to the new branch tip.
    const rewound = makeRecords(100);
    const next = window.observe(rewound);
    expect(next.later).toBe(false);
    expect(next.before).toBeUndefined();
  });

  it("resets to a bounded tail window when transitioning from empty to multi-chunk records", () => {
    const window = new RecordResidencyWindow({ chunkSize: 64, maxChunkSize: 64, initialSize: 80 });
    expect(window.observe([])).toMatchObject({ from: undefined, before: undefined, earlier: false, later: false, residentCount: 0 });

    // Chunks: [0,64), [64,128), [128,192), [192,256), [256,260).
    // Must load only the bounded tail [128, 260) instead of all chunks [0, 260).
    const populated = makeRecords(260);
    expect(window.observe(populated)).toMatchObject({
      from: "r-128",
      before: undefined,
      earlier: true,
      later: false,
      residentCount: 132,
    });
  });

  it("protects every chunk spanning the visible viewport range and respects allowHead/allowTail guards during eviction", () => {
    // 7 chunks of 64 records = 448 records total.
    const records = makeRecords(448);
    const window = new RecordResidencyWindow({
      chunkSize: 64,
      maxChunkSize: 64,
      initialSize: 64,
      highWatermark: 320,
      lowWatermark: 192,
      safeChunkMargin: 1,
    });
    window.observe(records);
    while (window.loadEarlier(records)) { /* load all 7 chunks [0, 7) */ }
    expect(window.observe(records)).toMatchObject({ startChunk: 0, endChunk: 7, residentCount: 448 });

    // Viewport spans chunks 1..4 (r-70 at top, r-300 at bottom) -> safe range is [0, 6).
    // Only chunk 6 (tail) is evictable; head chunk 0 is protected by safeChunkMargin.
    expect(window.evict(records, { anchorId: "r-70", endAnchorId: "r-300", atBottom: false })).toBe("tail");
    expect(window.observe(records)).toMatchObject({ startChunk: 0, endChunk: 6 });

    // Even when pinned at bottom, a tall/folded viewport starting in chunk 2 protects chunks [1, 7).
    window.loadLater(records);
    expect(window.observe(records)).toMatchObject({ startChunk: 0, endChunk: 7 });
    expect(window.evict(records, { anchorId: "r-130", endAnchorId: "r-447", atBottom: true })).toBe("head");
    expect(window.observe(records)).toMatchObject({ startChunk: 1, endChunk: 7 });

    // Disallowing head eviction prevents trimming when the top margin is still inside the prefetch band.
    window.loadEarlier(records);
    expect(window.evict(records, { anchorId: "r-390", endAnchorId: "r-447", atBottom: true, allowHead: false })).toBeNull();
    expect(window.observe(records)).toMatchObject({ startChunk: 0, endChunk: 7 });
  });
});

describe("isStartShifted detection for virtua shift prop", () => {
  const key = (id: string) => id;
  it("returns true for pure head-prepend and pure head-trim, false for tail edits, middle edits, or teleports", () => {
    expect(isStartShifted(["c", "d"], ["a", "b", "c", "d"], key)).toBe(true);
    expect(isStartShifted(["a", "b", "c", "d"], ["c", "d"], key)).toBe(true);
    expect(isStartShifted(["a", "b"], ["a", "b", "c"], key)).toBe(false);
    expect(isStartShifted(["a", "b", "c"], ["a", "b"], key)).toBe(false);
    expect(isStartShifted(["a", "b", "c"], ["a", "x", "c"], key)).toBe(false);
    expect(isStartShifted(["a", "b"], ["x", "y"], key)).toBe(false);
    expect(isStartShifted([], ["a", "b"], key)).toBe(false);
    expect(isStartShifted(["a", "b"], [], key)).toBe(false);
  });
});
