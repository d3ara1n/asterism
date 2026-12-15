import { describe, expect, it } from "vitest";
import { defineRecord, type Json, type UiText } from "@asterism-app/sdk/contracts";
import { recordRenderer } from "@asterism-app/sdk/renderer";
import { z } from "zod";
import { ViewRegistry } from "../modules/registry.ts";
import type { SessionNode, SessionPreview } from "@asterism-app/runtime/shared/session.ts";
import { selectPreviewHistory, summarizePreviewObjects } from "./session-preview-model.ts";

const Primary = defineRecord("test.preview/primary", { preview: "primary", schema: z.object({ text: z.string() }) });
const Detail = defineRecord("test.preview/detail", { preview: "detail", schema: z.object({ step: z.string() }) });
const Omitted = defineRecord("test.preview/omitted", { preview: "omit", schema: z.object({ note: z.string() }) });
const DefaultPriority = defineRecord("test.preview/default", { schema: z.object({ text: z.string() }) });

const views = new ViewRegistry([{
  resources: [], cards: [], tools: [],
  records: [
    recordRenderer(Primary, { title: () => "Message", detail: data => data.text }),
    recordRenderer(Detail, { title: () => "Tool call", detail: data => data.step }),
    recordRenderer(Omitted, { title: () => "Thinking", detail: data => data.note }),
    recordRenderer(DefaultPriority, { title: data => data.text }),
  ],
}]);

const formatter = {
  text: (value: UiText) => typeof value === "string" ? value : value.defaultMessage,
  formatMessage: (message: { id: string; defaultMessage: string }) => message.defaultMessage,
};

let seq = 0;
function node(contract: string, data: Json, resource?: { id: string; kind: string }): SessionNode {
  const id = `n-${++seq}`;
  return {
    id, sessionId: "s1", parentId: null, createdAt: `2026-01-01T00:00:${String(seq).padStart(2, "0")}Z`,
    source: resource ? { plugin: "test.preview", resource: { sessionId: "s1", ...resource } } : null,
    contract, data, model: null, recipient: null,
  };
}

function makePreview(overrides: Partial<SessionPreview>): SessionPreview {
  return {
    sessionId: "s1", objects: [], recent: [], resourceTitles: {},
    timelineCount: 0, totalCount: 0, branchCount: 0, rewound: false,
    ...overrides,
  };
}

describe("selectPreviewHistory", () => {
  it("prefers primary records over intervening detail and omitted records, returned chronologically", () => {
    const preview = makePreview({
      objects: [{ id: "a1", kind: "agent", title: "Assistant" }],
      resourceTitles: { a1: "Assistant" },
      recent: [
        node(Primary.id, { text: "First question" }, { id: "a1", kind: "agent" }),
        node(Omitted.id, { note: "Hidden thinking" }, { id: "a1", kind: "agent" }),
        node(Detail.id, { step: "read_file · a.ts" }, { id: "a1", kind: "agent" }),
        node(Primary.id, { text: "Answer   with\nnewlines" }, { id: "a1", kind: "agent" }),
        node(Detail.id, { step: "run_command" }, { id: "a1", kind: "agent" }),
      ],
    });

    const items = selectPreviewHistory(preview, views, formatter, 3);
    expect(items.map(item => ({ text: item.text, priority: item.priority, sourceTitle: item.sourceTitle }))).toEqual([
      { text: "First question", priority: "primary", sourceTitle: undefined },
      { text: "Answer with newlines", priority: "primary", sourceTitle: undefined },
    ]);
  });

  it("falls back to detail and undeclared-priority records when no primary record exists, skipping unknown and blank items", () => {
    const preview = makePreview({
      recent: [
        node("unregistered/contract", { raw: true }),
        node(Omitted.id, { note: "ignored" }),
        node(DefaultPriority.id, { text: "   " }),
        node(DefaultPriority.id, { text: "Plugin event" }),
        node(Detail.id, { step: "Read file" }),
      ],
    });

    const items = selectPreviewHistory(preview, views, formatter, 3);
    expect(items.map(item => item.text)).toEqual(["Plugin event", "Tool call · Read file"]);
  });

  it("includes source resource titles when multiple sources or sibling resources of the same kind exist", () => {
    const multiSource = makePreview({
      objects: [{ id: "a1", kind: "agent", title: "Planner" }, { id: "a2", kind: "agent", title: "Reviewer" }],
      resourceTitles: { a1: "Planner", a2: "Reviewer" },
      recent: [
        node(Primary.id, { text: "Drafted plan" }, { id: "a1", kind: "agent" }),
        node(Primary.id, { text: "Approved" }, { id: "a2", kind: "agent" }),
      ],
    });
    expect(selectPreviewHistory(multiSource, views, formatter).map(item => item.sourceTitle)).toEqual(["Planner", "Reviewer"]);

    const multiSameKind = makePreview({
      objects: [{ id: "a1", kind: "agent", title: "Planner" }, { id: "a2", kind: "agent", title: "Reviewer" }],
      resourceTitles: { a1: "Planner", a2: "Reviewer" },
      recent: [node(Primary.id, { text: "Drafted plan" }, { id: "a1", kind: "agent" })],
    });
    expect(selectPreviewHistory(multiSameKind, views, formatter).map(item => item.sourceTitle)).toEqual(["Planner"]);
  });
});

describe("summarizePreviewObjects", () => {
  it("caps visible resources and reports overflow count", () => {
    const objects = Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, kind: "note", title: `Note ${i}` }));
    const summary = summarizePreviewObjects(objects, 5);
    expect(summary.visible).toHaveLength(5);
    expect(summary.overflow).toBe(2);
    expect(summary.total).toBe(7);
  });
});
