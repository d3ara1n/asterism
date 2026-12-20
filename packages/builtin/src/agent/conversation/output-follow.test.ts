import { describe, expect, it } from "vitest";
import { followsGesture, relocateAnchor } from "./output-follow";
import { timelineKey, type TimelineItem } from "./timeline";

const input = (id: string): TimelineItem => ({ kind: "message", id, createdAt: "", sender: { kind: "user" }, parts: [] });
const question = input("question");
const live = { kind: "text", id: "live", responseId: "answer", ordinal: 0, text: "First", endedAt: null } as const;
const final = { ...live, id: "saved", createdAt: "2026-01-01T00:00:00Z", text: "First and last", endedAt: 1 };
const reading = { key: timelineKey(live), index: 1, offset: -230 };

describe("Conversation reading anchors", () => {
  it("leaves a reader inside a response alone when live text becomes a saved record", () => {
    const next = relocateAnchor(reading, [question, live], [question, final], new Map());
    expect(next.scroll).toBe(false);
    expect(next.anchor?.offset).toBe(-230);
  });

  it("leaves head compensation to the virtualizer but tracks the new index for later folds", () => {
    const before = [question, final];
    const next = relocateAnchor(reading, before, [input("earlier"), ...before], new Map());
    expect(next.scroll).toBe(false);
    expect(next.anchor?.index).toBe(2);
  });

  it("preserves an offset across a process insertion and lands on the summary if the anchor itself folds", () => {
    const summary: TimelineItem = { kind: "conversation-process", id: "summary", open: false, content: [], tools: [],
      summary: { errors: 0, partial: 0, notices: 0, compressions: 0 } };
    const next = relocateAnchor(reading, [question, live], [question, summary, final], new Map());
    expect(next).toMatchObject({ scroll: true, anchor: { index: 2, offset: -230 } });
    const folded = relocateAnchor(reading, [question, live], [question, summary], new Map([[reading.key, summary.id]]));
    expect(folded).toMatchObject({ scroll: true, anchor: { key: summary.id, index: 1, offset: 0 } });
  });

  it("does not mistake a clamp to a shorter document for scrolling down to the tip", () => {
    expect(followsGesture(true, 900, 870, false)).toBe(false);
    expect(followsGesture(false, 870, 760, true)).toBe(false);
    expect(followsGesture(false, 760, 930, true)).toBe(true);
  });
});
