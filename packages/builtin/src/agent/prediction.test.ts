import { expect, it } from "vitest";
import type { ModelEvent } from "@asterism-app/sdk/contracts";
import { collectPrediction } from "./prediction.ts";

async function* reply(text: string, reason = "stop"): AsyncIterable<ModelEvent> {
  yield { type: "part.start", part: { kind: "thinking", id: "thought" } };
  yield { type: "part.delta", partId: "thought", delta: "Possible follow-up" };
  yield { type: "part.end", partId: "thought" };
  yield { type: "part.start", part: { kind: "text", id: "message" } };
  yield { type: "part.delta", partId: "message", delta: text };
  yield { type: "part.end", partId: "message" };
  yield { type: "finish", reason, usage: null };
}

it("only offers the visible response, never the model's reasoning", async () => {
  expect(await collectPrediction(reply("继续"), () => {})).toBe("继续");
});

it("keeps abstentions, multiple alternatives and truncated messages out of direct send", async () => {
  expect(await collectPrediction(reply("NO_PREDICTION"), () => {})).toBeNull();
  expect(await collectPrediction(reply("Continue\nStop"), () => {})).toBeNull();
  expect(await collectPrediction(reply("Proceed if", "length"), () => {})).toBeNull();
});
