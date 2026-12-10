import { describe, expect, it } from "vitest";
import { performanceOverview } from "../diagnostics/performance";
import { enteringTimelineKeys, retainExitingItems } from "./timeline-presence";
import { timelineKey, type TimelineItem } from "./timeline";

const text = (id: string): TimelineItem => ({ kind: "text", id, responseId: id, ordinal: 0, text: id, endedAt: 1 });
const savedText = (id: string): TimelineItem => ({ kind: "text", id, responseId: id, ordinal: 0, text: id, endedAt: 1, createdAt: "2026-07-21T10:00:00Z" });
const message = (id: string, sender: Extract<TimelineItem, { kind: "message" }>["sender"] = { kind: "user" }): TimelineItem =>
  ({ kind: "message", id, createdAt: "2026-07-21T10:00:00Z", parts: [], sender });
const emptyUsage = { value: null, count: 0 };
const metrics = (inputId: string): TimelineItem => ({
  kind: "turn-metrics", id: `turn-metrics:${inputId}`, inputId, incomplete: false,
  changes: null, sent: [], scheduled: [], replyMarkdown: null, replyCreatedAt: null, replyModel: null,
  metrics: {
    count: 1, cache: null,
    usage: { input: emptyUsage, output: emptyUsage, cacheRead: emptyUsage, cacheWrite: emptyUsage, reasoning: emptyUsage },
    performance: performanceOverview([]),
  },
});
const process: TimelineItem = { kind: "conversation-process", id: "process", open: false,
  summary: { errors: 0, partial: 0, notices: 0, compressions: 0 }, tools: [], content: [] };

describe("Entering item selection in the virtual list", () => {
  it("Animates user, event, and external agent messages appended at the live tail, even before trailing live blocks or turn metrics", () => {
    const first = message("first");
    expect([...enteringTimelineKeys([], [first], new Map())]).toEqual(["first"]);

    const reply = savedText("reply");
    const live = text("live");
    const event = message("event", { kind: "event", resource: { sessionId: "s", id: "timer-1", kind: "timer" }, name: "Timer" });
    const agent = message("agent", { kind: "agent", resource: { sessionId: "s", id: "agent-2", kind: "agent" }, name: "Reviewer" });
    const previous = [first, reply, live];
    const target = [first, reply, event, agent, live, metrics("first")];
    expect([...enteringTimelineKeys(previous, target, new Map())]).toEqual(["event", "agent"]);
  });

  it("Skips prepended earlier history messages while still animating a simultaneous tail append", () => {
    const earlier = message("earlier");
    const earlierReply = savedText("earlier-reply");
    const current = message("current");
    const currentReply = savedText("current-reply");
    const latest = message("latest", { kind: "event", resource: { sessionId: "s", id: "hook-1", kind: "webhook" }, name: "Hook" });
    const result = enteringTimelineKeys(
      [current, currentReply],
      [earlier, earlierReply, current, currentReply, latest],
      new Map(),
    );
    expect([...result]).toEqual(["latest"]);
  });

  it("Skips message entrances on branch switches and history jumps followed by saved replies", () => {
    const root = message("root");
    const branchA = savedText("branch-a");
    const branchB = message("branch-b");
    expect([...enteringTimelineKeys([root, branchA], [root, branchB], new Map())]).toEqual([]);

    const jumpedMessage = message("jumped");
    const jumpedReply = savedText("jumped-reply");
    expect([...enteringTimelineKeys([root], [root, jumpedMessage, jumpedReply], new Map())]).toEqual([]);
  });

  it("Animates both a newly folded process summary and a live steer message that closed it", () => {
    const start = message("start");
    const step = savedText("step");
    const steer = message("steer");
    const owners = new Map([[timelineKey(step), process.id]]);
    expect([...enteringTimelineKeys([start, step], [start, process, steer], owners)]).toEqual([process.id, "steer"]);
  });
});

describe("Exiting item order in the virtual list", () => {
  // Automatic folding adds a new summary row; retained visible process items should stay above it, while offscreen content occupies no exit position.
  it("Visible process items stay above the new summary, while offscreen process items are removed immediately", () => {
    const hidden = text("offscreen"), visible = text("visible"), answer = text("answer");
    const result = retainExitingItems([hidden, visible, answer], [process, answer],
      new Set([timelineKey(visible), timelineKey(answer)]),
      new Map([[timelineKey(hidden), process.id], [timelineKey(visible), process.id]]));
    expect(result.map(item => item.id)).toEqual(["visible", "process", "answer"]);
  });

  // Steer closes the preceding group; exiting entries stay above their own summary on each side of the input.
  it("Exiting process items do not cross intervening supplemental messages", () => {
    const before = text("before"), after = text("after"), answer = text("answer");
    const earlier: TimelineItem = { ...process, id: "earlier-process" };
    const steer: TimelineItem = { kind: "message", id: "steer", createdAt: "2026-07-21T10:00:00Z", parts: [], sender: { kind: "user" }, startsTurn: false };
    const result = retainExitingItems([before, steer, after, answer], [earlier, steer, process, answer],
      new Set([timelineKey(before), timelineKey(after)]),
      new Map([[timelineKey(before), earlier.id], [timelineKey(after), process.id]]));
    expect(result.map(item => item.id)).toEqual(["before", "earlier-process", "steer", "after", "process", "answer"]);
  });

  // Repeated clicks can restore an item before its exit completes; reuse the target version without duplicating the old item or losing the latest content.
  it("Restoring an item during exit uses the target content and shows it exactly once", () => {
    const old = text("visible"), updated = { ...text("visible"), text: "Updated" };
    const target = [updated, { ...process, open: true }];
    const result = retainExitingItems([old, process], target, new Set([timelineKey(old), process.id]), new Map());
    expect(result).toEqual(target);
    expect(result[0]).toBe(updated);
  });

  // Path switches also remove visible items; without a folding summary, position them relative to their original successor, keeping trailing exit items at the end.
  it("Ordinary removal preserves relative order and newly added items in the target", () => {
    const a = text("a"), b = text("b"), c = text("c"), d = text("d"), added = text("new");
    expect(retainExitingItems([a, b, c, d], [a, added, c], new Set([timelineKey(b), timelineKey(d)]), new Map()).map(item => item.id))
      .toEqual(["a", "new", "b", "c", "d"]);
  });

  // Disjoint window teleports replace the entire viewport without leaving mounted items from the old page animating at the end.
  it("Drops previous mounted items immediately on a disjoint window teleport", () => {
    const oldMsg = message("old-msg"), oldReply = savedText("old-reply");
    const newMsg = message("new-msg"), newReply = savedText("new-reply");
    const result = retainExitingItems(
      [oldMsg, oldReply],
      [newMsg, newReply],
      new Set([timelineKey(oldMsg), timelineKey(oldReply)]),
      new Map(),
    );
    expect(result.map(item => item.id)).toEqual(["new-msg", "new-reply"]);
  });
});
