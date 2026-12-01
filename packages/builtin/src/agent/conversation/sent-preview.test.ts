import { describe, expect, it } from "vitest";
import type { ToolCallInput, ToolOutcome } from "@asterism-app/sdk/contracts";
import { ChatSend } from "../../messaging/contract.ts";
import { AgentSend } from "../send/contract.ts";
import { sentPreview } from "./sent-preview.ts";

const text = (text: string) => ({ kind: "text", text });
const file = (path: string) => ({ kind: "file-reference",
  ref: { source: { sessionId: "session", id: "directory", kind: "test.directory" }, locator: { path } } });
const call = (parts: ReturnType<typeof text | typeof file>[]) => ({
  name: "resource_call",
  input: { kind: "structured", value: { resource_id: "target", tool: "send", args: { parts } } } satisfies ToolCallInput,
});

describe("sent preview", () => {
  it("counts all attachments in a completed send even when the platform only returns one receipt", () => {
    const outcome: ToolOutcome = { kind: "succeeded", implementation: { id: ChatSend.id }, data: {}, model: [] };
    expect(sentPreview(call([file("one.pdf"), file("two.pdf")]), outcome)).toEqual({ attachments: 2 });
  });

  it("uses the accepted text for a send to another Agent whose receipt has no body", () => {
    const outcome: ToolOutcome = { kind: "succeeded", implementation: { id: AgentSend.id }, data: { name: "Reviewer" }, model: [] };
    expect(sentPreview(call([text("Review this\nby Friday."), file("draft.pdf")]), outcome)).toEqual({ text: "Review this\nby Friday." });
  });

  it("does not preview the unconfirmed tail of a partial send", () => {
    const outcome: ToolOutcome = {
      kind: "partial", implementation: { id: ChatSend.id }, data: { parts: [text("Accepted.")] }, model: [], message: "Delivery ended early.",
    };
    expect(sentPreview(call([text("Accepted."), text("Unconfirmed.")]), outcome)).toEqual({ text: "Accepted." });
  });
});
