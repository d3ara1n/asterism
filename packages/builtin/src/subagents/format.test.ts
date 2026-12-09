import { describe, expect, it } from "vitest";
import type { TaskSnapshot } from "./contract.ts";
import { formatSubagentTaskMarkdown } from "./format.ts";

describe("formatSubagentTaskMarkdown", () => {
  it("formats metadata and non-empty sections while omitting empty optional blocks", () => {
    const task: TaskSnapshot = {
      input: {
        id: "sub-2",
        name: "Docs Audit",
        runId: "run-1",
        role: "researcher",
        model: null,
        task: "Inspect docs for drift.",
        context: "Focus on plugin-sdk.md",
        submittedBy: { id: "agent-1", title: "Lead" },
      },
      status: { phase: "finished", outcome: "partial", code: "max_turns", message: "Turn budget reached." },
      output: {
        result: "Found 2 stale paragraphs.",
        usage: { model: "anthropic/claude", requests: 3, elapsedMs: 4200, input: 100, output: 50, total: 150, reasoning: null, cacheRead: null, cacheWrite: null },
        activity: [],
        undelivered: [],
      },
      createdAt: "2026-12-09T10:00:00Z",
      finishedAt: "2026-12-09T10:01:00Z",
    };

    expect(formatSubagentTaskMarkdown(task)).toBe([
      "# sub-2 · Docs Audit",
      "",
      "- ID: sub-2",
      "- Status: partial",
      "- Role: researcher",
      "- Model: anthropic/claude",
      "- Submitted by: Lead",
      "",
      "## Task",
      "",
      "Inspect docs for drift.",
      "",
      "## Background",
      "",
      "Focus on plugin-sdk.md",
      "",
      "## Report",
      "",
      "Found 2 stale paragraphs.",
      "",
      "## Outcome note",
      "",
      "Turn budget reached.",
    ].join("\n"));
  });
});
