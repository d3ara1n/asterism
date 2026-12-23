import { describe, expect, it } from "vitest";
import { performanceOverview } from "../diagnostics/performance";
import { enteringTimelineKeys } from "./timeline-presence";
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
    count: 1, toolCalls: 0, cache: null,
    usage: { input: emptyUsage, output: emptyUsage, cacheRead: emptyUsage, cacheWrite: emptyUsage, reasoning: emptyUsage },
    performance: performanceOverview([]),
  },
});
const process: TimelineItem = { kind: "conversation-process", id: "process", open: false,
  summary: { errors: 0, warnings: 0, partial: 0, notices: 0, compactions: 0 }, tools: [], content: [] };

describe("Timeline entrances", () => {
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
