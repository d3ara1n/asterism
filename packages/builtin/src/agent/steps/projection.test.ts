import { describe, expect, it } from "vitest";
import type { ToolOutcome } from "@asterism-app/sdk/contracts";
import { readRecords } from "../../shared/record-reading.ts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { call, message, node } from "@asterism-app/runtime/session/test-nodes.ts";
import type { NewNode } from "@asterism-app/runtime/shared/session.ts";
import { UpdateStepsResult, type AgentStep } from "./contract.ts";
import { agentStepsRead } from "./projection.ts";

const impl = { id: UpdateStepsResult.id };

function stepsOutcome(steps: AgentStep[]): ToolOutcome {
  return { kind: "succeeded", implementation: impl, model: [{ kind: "text", text: "ok" }], data: { steps } };
}

function stepsCall(
  agentId: string,
  responseId: string,
  ordinal: number,
  callId: string,
  steps: AgentStep[],
  extra?: { outcome?: ToolOutcome | null; phantom?: boolean },
) {
  return call(agentId, responseId, ordinal, callId, {
    name: "update_steps",
    arguments: { steps },
    outcome: extra?.outcome !== undefined ? extra.outcome : stepsOutcome(steps),
    phantom: extra?.phantom,
  });
}

function project(values: NewNode[], agentId = "a") {
  const path = values.map((value, index) => node(String(index), index ? String(index - 1) : null, value));
  const snapshot = sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null));
  const index = snapshot.records.index({ scope: "timeline" });
  return readRecords(agentStepsRead(index, agentId), snapshot.records.all);
}

describe("Agent steps timeline projection", () => {
  it("Ignores unrelated agents and returns null when the agent has no steps", () => {
    const otherSteps: AgentStep[] = [{ title: "Other agent work", status: "in_progress" }];
    expect(project([message("b", "Start"), stepsCall("b", "r1", 0, "c1", otherSteps)], "a")).toBeNull();
  });

  it("Keeps all-terminal steps visible within the same turn and clears them on the next turn", () => {
    const doneSteps: AgentStep[] = [
      { title: "Edit parser", status: "done" },
      { title: "Optional cleanup", status: "skipped" },
      { title: "External check", status: "failed" },
    ];
    const sameTurn = [message("a", "Work"), stepsCall("a", "r1", 0, "c1", doneSteps)];
    expect(project(sameTurn)).toEqual({ steps: doneSteps, fromEarlierTurn: false });

    // Non-turn-starting follow-up input stays within the same turn.
    expect(project([...sameTurn, message("a", "Note", false)])).toEqual({ steps: doneSteps, fromEarlierTurn: false });

    // Starting a new turn hides the previous all-terminal list.
    expect(project([...sameTurn, message("a", "Next task", true)])).toBeNull();
  });

  it("Retains unfinished steps across later turns and across record paging boundaries", () => {
    const ongoing: AgentStep[] = [
      { title: "Step 1", status: "done" },
      { title: "Step 2", status: "pending" },
    ];
    const manyToolCalls = Array.from({ length: 40 }, (_, i) => call("a", `r-pad-${i}`, 0, `pad-${i}`));
    const values = [
      message("a", "Big task"),
      stepsCall("a", "r1", 0, "c1", ongoing),
      message("a", "Clarification turn"),
      ...manyToolCalls,
    ];
    expect(project(values)).toEqual({ steps: ongoing, fromEarlierTurn: true });
  });

  it("Clears immediately when update_steps succeeds with an empty array", () => {
    const values = [
      message("a", "Work"),
      stepsCall("a", "r1", 0, "c1", [{ title: "Draft", status: "in_progress" }]),
      stepsCall("a", "r2", 0, "c2", []),
    ];
    expect(project(values)).toBeNull();
  });

  it("Ignores failed, pending, and phantom update_steps calls and keeps the previous succeeded snapshot", () => {
    const valid: AgentStep[] = [{ title: "Valid step", status: "in_progress" }];
    const failedOutcome: ToolOutcome = {
      kind: "failed", implementation: impl, model: [{ kind: "text", text: "err" }],
      data: null, error: { code: "error", message: "boom" },
    };
    const values = [
      message("a", "Work"),
      stepsCall("a", "r1", 0, "c1", valid),
      stepsCall("a", "r2", 0, "c2", [{ title: "Failed", status: "done" }], { outcome: failedOutcome }),
      stepsCall("a", "r3", 0, "c3", [{ title: "Pending", status: "done" }], { outcome: null }),
      stepsCall("a", "r4", 0, "c4", [{ title: "Phantom", status: "done" }], { phantom: true }),
    ];
    expect(project(values)).toEqual({ steps: valid, fromEarlierTurn: false });
  });

  it("Folds concurrent update_steps calls within the latest response by highest ordinal", () => {
    const earlierOrdinal: AgentStep[] = [{ title: "Ordinal 0", status: "in_progress" }];
    const laterOrdinal: AgentStep[] = [{ title: "Ordinal 2", status: "done" }];
    // Even if ordinal 0 is saved after ordinal 2 on the timeline, ordinal 2 wins within the same response.
    const values = [
      message("a", "Work"),
      stepsCall("a", "r1", 2, "c2", laterOrdinal),
      stepsCall("a", "r1", 0, "c1", earlierOrdinal),
    ];
    expect(project(values)).toEqual({ steps: laterOrdinal, fromEarlierTurn: false });
  });

  it("Restores the earlier snapshot when rewinding the timeline path", () => {
    const first: AgentStep[] = [{ title: "First", status: "in_progress" }];
    const second: AgentStep[] = [{ title: "First", status: "done" }, { title: "Second", status: "in_progress" }];
    const full = [
      message("a", "Work"),
      stepsCall("a", "r1", 0, "c1", first),
      stepsCall("a", "r2", 0, "c2", second),
    ];
    expect(project(full)).toEqual({ steps: second, fromEarlierTurn: false });
    expect(project(full.slice(0, 2))).toEqual({ steps: first, fromEarlierTurn: false });
  });

  it("Reuses loaded window bodies and caches the earlier prefix across subsequent reads", () => {
    const earlierCalls = Array.from({ length: 40 }, (_, i) => call("a", `old-${i}`, 0, `c-old-${i}`));
    const values = [message("a", "Turn 1"), ...earlierCalls, message("a", "Turn 2"), call("a", "r2", 0, "c2")];
    const path = values.map((value, index) => node(String(index), index ? String(index - 1) : null, value));
    const snapshot = sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null));
    const index = snapshot.records.index({ scope: "timeline" });
    const from = String(earlierCalls.length + 1); // Turn 2 start
    const loaded = snapshot.records.all({ scope: "timeline", from, source: "a" });
    const cache = { entry: null };

    let queries = 0;
    const countedAll: typeof snapshot.records.all = query => {
      queries++;
      return snapshot.records.all(query);
    };

    expect(readRecords(agentStepsRead(index, "a", { loaded, from, cache }), countedAll)).toBeNull();
    expect(queries).toBeGreaterThan(0);

    // A subsequent read with the same window boundary reuses the cached prefix without querying earlier pages.
    queries = 0;
    expect(readRecords(agentStepsRead(index, "a", { loaded, from, cache }), countedAll)).toBeNull();
    expect(queries).toBe(0);

    // When loaded bodies already contain a succeeded update_steps after the turn start, no prefix query is issued.
    const latest: AgentStep[] = [{ title: "Window step", status: "in_progress" }];
    const withSteps = [...values, stepsCall("a", "r3", 0, "c3", latest)];
    const path2 = withSteps.map((value, i) => node(String(i), i ? String(i - 1) : null, value));
    const snap2 = sessionView(nodeView("s", "", path2, path2.at(-1)?.id ?? null));
    const index2 = snap2.records.index({ scope: "timeline" });
    const loaded2 = snap2.records.all({ scope: "timeline", from, source: "a" });
    queries = 0;
    expect(readRecords(agentStepsRead(index2, "a", { loaded: loaded2, from, cache: { entry: null } }), query => {
      queries++;
      return snap2.records.all(query);
    })).toEqual({ steps: latest, fromEarlierTurn: false });
    expect(queries).toBe(0);
  });

  it("Scans only the delta and merges the cached hit when from advances past cache.entry.before", () => {
    const earlySteps: AgentStep[] = [{ title: "Ongoing task", status: "in_progress" }];
    const oldCalls = Array.from({ length: 80 }, (_, i) => call("a", `old-${i}`, 0, `c-old-${i}`));
    const deltaCalls = Array.from({ length: 10 }, (_, i) => call("a", `delta-${i}`, 0, `c-delta-${i}`));
    const recentCalls = Array.from({ length: 10 }, (_, i) => call("a", `recent-${i}`, 0, `c-recent-${i}`));
    const values = [
      message("a", "Turn 1"),
      stepsCall("a", "r-steps", 0, "c-steps", earlySteps),
      ...oldCalls,
      message("a", "Turn 2"),
      ...deltaCalls,
      message("a", "Turn 3"),
      ...recentCalls,
    ];
    const path = values.map((value, i) => node(String(i), i ? String(i - 1) : null, value));
    const snapshot = sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null));
    const index = snapshot.records.index({ scope: "timeline" });

    // Seed cache at Turn 2 start (index 82).
    const firstFrom = String(2 + oldCalls.length);
    const cache = { entry: null as { before: string; hit: { recordId: string; responseId: string; ordinal: number; steps: readonly AgentStep[] } | null } | null };
    const firstLoaded = snapshot.records.all({ scope: "timeline", from: firstFrom, source: "a" });
    expect(readRecords(agentStepsRead(index, "a", { loaded: firstLoaded, from: firstFrom, cache }), snapshot.records.all))
      .toEqual({ steps: earlySteps, fromEarlierTurn: true });
    expect(cache.entry?.before).toBe(firstFrom);

    // Advance `from` to Turn 3 start (index 93). Only the 10 delta calls between firstFrom and nextFrom may be queried.
    const nextFrom = String(2 + oldCalls.length + 1 + deltaCalls.length);
    const nextLoaded = snapshot.records.all({ scope: "timeline", from: nextFrom, source: "a" });
    const queriedIds: string[] = [];
    const trackedAll: typeof snapshot.records.all = query => {
      const records = snapshot.records.all(query);
      queriedIds.push(...records.map(record => record.id));
      return records;
    };
    expect(readRecords(agentStepsRead(index, "a", { loaded: nextLoaded, from: nextFrom, cache }), trackedAll))
      .toEqual({ steps: earlySteps, fromEarlierTurn: true });
    // Never re-reads anything before `firstFrom` (oldCalls or the original steps record at id "1").
    expect(queriedIds.every(id => Number(id) >= Number(firstFrom) && Number(id) < Number(nextFrom))).toBe(true);
    expect(queriedIds.length).toBe(deltaCalls.length);
    // Cache checkpoint advances to nextFrom with the merged hit.
    expect(cache.entry?.before).toBe(nextFrom);
    expect(cache.entry?.hit?.steps).toEqual(earlySteps);
  });
});
