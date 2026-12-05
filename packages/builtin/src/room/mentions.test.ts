import { describe, expect, it } from "vitest";
import { extractAgentReferences } from "./mentions.ts";

describe("Room agent reference extraction", () => {
  it("extracts unique decoded agent: titles in order while ignoring other schemes and plain @ text", () => {
    const names = extractAgentReferences([{
      kind: "text",
      text: [
        "Hi [Code Reviewer](agent:Code%20Reviewer), please check [Builder](resource:agent-1/)'s diff in [app.ts](resource:dir-1/app.ts).",
        "Also cc [QA Lead](agent:QA%20Lead) and [Code Reviewer again](agent:Code%20Reviewer), email ops@example.com, @asterism-app/sdk.",
        "See [guide](skill:review) and [model](model:openai/gpt-5).",
      ].join("\n"),
    }]);
    expect(names).toEqual(["Code Reviewer", "QA Lead"]);
  });

  it("ignores agent: links inside fenced code blocks and inline code spans", () => {
    const names = extractAgentReferences([{
      kind: "text",
      text: [
        "Inline `[Ghost1](agent:Ghost%201)` and ``[Ghost2](agent:Ghost%202)`` should not trigger.",
        "```md",
        "[Ghost3](agent:Ghost%203)",
        "```",
        "~~~text",
        "[Ghost4](agent:Ghost%204)",
        "~~~",
        "Real ref: [Active](agent:Active) and unclosed `backtick [AlsoActive](agent:Also%20Active).",
      ].join("\n"),
    }]);
    expect(names).toEqual(["Active", "Also Active"]);
  });
});
