import { expect, it } from "vitest";
import { checkpointStorage } from "./checkpoints.ts";

const migrate = checkpointStorage.migrations[1];
const contract = "asterism.builtin/agent.context-summary";

it("preserves the original boundary, model and completion when tagging saved summaries", () => {
  const facts = { keptFrom: "input-1", tokensBefore: 12345, model: "provider/model:high",
    completion: { finishReason: "stop", rawFinishReason: null, providerResponseId: "saved", usage: null } };
  expect(migrate(contract, { ...facts, summary: "  Earlier work\n下一步" })).toEqual({
    ...facts, content: { kind: "summary", text: "  Earlier work\n下一步" },
  });
});

it("does not overwrite existing checkpoint content on an ambiguous row", () => {
  const data = { summary: "conflicting", content: { kind: "native", protocol: "anthropic", payload: ["saved"] } };
  expect(migrate(contract, data)).toEqual(data);
});
