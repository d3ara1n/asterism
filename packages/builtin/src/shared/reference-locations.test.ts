import { describe, expect, it } from "vitest";
import { parseResourceUrl } from "@asterism-app/sdk/contracts";
import { formatAgentTurnReference, parseAgentTurnLocation } from "../agent/reference.ts";
import { parseBoardItemLocation } from "../board/model.ts";
import { formatNoteReference } from "../notes/reference.ts";
import { parseLineFragment } from "../filesystem/line-fragment.ts";
import { normalizeChatMessageId, parseChatMessageLocation } from "../messaging/contract.ts";
import { normalizeRoomMessageId, parseRoomMessageLocation } from "../room/contract.ts";
import { normalizeSubagentTaskId, parseSubagentTaskLocation } from "../subagents/contract.ts";
import { normalizeTodoItemId, parseTodoItemLocation } from "../todo/contract.ts";
import { sliceSnippet } from "./reference-location.ts";

describe("resource reference locations", () => {
  it("formats Note references with round-trippable line fragments and escaped labels", () => {
    const single = formatNoteReference("note/1", "Design [v1]", { startLine: 12, endLine: 12 });
    expect(single).toBe("[Design \\[v1\\]:12](resource:note%2F1/#12)");
    const parsedSingle = parseResourceUrl("resource:note%2F1/#12");
    expect(parsedSingle).toEqual({ resourceId: "note/1", location: "", fragment: "12" });
    expect(parseLineFragment(parsedSingle?.fragment)).toEqual({ startLine: 12 });

    const range = formatNoteReference("note-2", "Notes", { startLine: 5, endLine: 18 });
    expect(range).toBe("[Notes:5-18](resource:note-2/#5-18)");
    expect(parseLineFragment(parseResourceUrl("resource:note-2/#5-18")?.fragment)).toEqual({ startLine: 5, endLine: 18 });

    expect(formatNoteReference("note-2", "Notes")).toBe("[Notes](resource:note-2/)");
  });

  it("parses Board item locations and rejects nested or unrelated paths", () => {
    expect(parseBoardItemLocation("items/T-12")).toBe("T-12");
    expect(parseBoardItemLocation("T-12")).toBe("T-12");
    expect(parseBoardItemLocation("")).toBeNull();
    expect(parseBoardItemLocation("items/")).toBeNull();
    expect(parseBoardItemLocation("groups/G-1")).toBeNull();
    expect(parseBoardItemLocation("items/T-12/comments")).toBeNull();
  });

  it("parses Todo item locations and rejects nested or empty paths", () => {
    expect(parseTodoItemLocation("items/task-42")).toBe("task-42");
    expect(parseTodoItemLocation("task-42")).toBe("task-42");
    expect(parseTodoItemLocation("")).toBeNull();
    expect(parseTodoItemLocation("items/")).toBeNull();
    expect(parseTodoItemLocation("other/task-42")).toBeNull();
    expect(parseTodoItemLocation("items/task-42/sub")).toBeNull();
    expect(normalizeTodoItemId("items/task-42")).toBe("task-42");
    expect(normalizeTodoItemId("task-42")).toBe("task-42");
  });

  it("parses and normalizes SubagentPool task locations", () => {
    expect(parseSubagentTaskLocation("tasks/sub-3")).toBe("sub-3");
    expect(parseSubagentTaskLocation("sub-3")).toBe("sub-3");
    expect(parseSubagentTaskLocation("tasks/sub-0")).toBeNull();
    expect(parseSubagentTaskLocation("items/sub-3")).toBeNull();
    expect(parseSubagentTaskLocation("tasks/sub-3/log")).toBeNull();
    expect(normalizeSubagentTaskId("tasks/sub-7")).toBe("sub-7");
    expect(normalizeSubagentTaskId("sub-7")).toBe("sub-7");
  });

  it("parses and normalizes Room and Chat message locations", () => {
    expect(parseRoomMessageLocation("messages/msg-9")).toBe("msg-9");
    expect(parseRoomMessageLocation("msg-9")).toBe("msg-9");
    expect(parseRoomMessageLocation("")).toBeNull();
    expect(parseRoomMessageLocation("messages/")).toBeNull();
    expect(parseRoomMessageLocation("threads/msg-9")).toBeNull();
    expect(parseRoomMessageLocation("messages/msg-9/reply")).toBeNull();
    expect(normalizeRoomMessageId("messages/msg-9")).toBe("msg-9");

    expect(parseChatMessageLocation("messages/10042")).toBe("10042");
    expect(parseChatMessageLocation("10042")).toBe("10042");
    expect(parseChatMessageLocation("")).toBeNull();
    expect(parseChatMessageLocation("messages/")).toBeNull();
    expect(parseChatMessageLocation("files/10042")).toBeNull();
    expect(normalizeChatMessageId("messages/10042")).toBe("10042");
  });

  it("parses and formats Agent turn references", () => {
    expect(parseAgentTurnLocation("turns/rec-1")).toBe("rec-1");
    expect(parseAgentTurnLocation("rec-1")).toBe("rec-1");
    expect(parseAgentTurnLocation("")).toBeNull();
    expect(parseAgentTurnLocation("turns/")).toBeNull();
    expect(parseAgentTurnLocation("messages/rec-1")).toBeNull();
    expect(parseAgentTurnLocation("turns/rec-1/block")).toBeNull();

    expect(formatAgentTurnReference("agent-1", "rec-1", "Reviewer", "Check   parser\nedge cases"))
      .toBe("[Reviewer: Check parser edge cases](resource:agent-1/turns/rec-1)");
    expect(formatAgentTurnReference("agent-1", "rec-1", "Reviewer"))
      .toBe("[Reviewer](resource:agent-1/turns/rec-1)");

    const emojiBoundary = `${"a".repeat(35)}😀tail`;
    expect(sliceSnippet(emojiBoundary)).toBe(`${"a".repeat(35)}…`);
  });
});
