import { describe, expect, it } from "vitest";
import { extractAgentMentions } from "./mentions.ts";

describe("Room agent mention extraction", () => {
  it("extracts unique agent: targets in order while ignoring other schemes and plain @ text", () => {
    const mentions = extractAgentMentions([{
      kind: "text",
      text: [
        "Hi [Reviewer](agent:agent-2), please check [Builder](resource:agent-1/)'s diff in [app.ts](resource:dir-1/app.ts).",
        "Also cc [Tester](agent:agent-3) and [Reviewer again](agent:agent-2), email ops@example.com, @asterism-app/sdk.",
        "See [guide](skill:review) and [model](model:openai/gpt-5).",
      ].join("\n"),
    }]);
    expect(mentions).toEqual(["agent-2", "agent-3"]);
  });

  it("ignores agent: links inside fenced code blocks and inline code spans", () => {
    const mentions = extractAgentMentions([{
      kind: "text",
      text: [
        "Inline `[Ghost1](agent:ghost-1)` and ``[Ghost2](agent:ghost-2)`` should not trigger.",
        "```md",
        "[Ghost3](agent:ghost-3)",
        "```",
        "~~~text",
        "[Ghost4](agent:ghost-4)",
        "~~~",
        "Real mention: [Active](agent:real-1) and unclosed `backtick [AlsoActive](agent:real-2).",
      ].join("\n"),
    }]);
    expect(mentions).toEqual(["real-1", "real-2"]);
  });
});
