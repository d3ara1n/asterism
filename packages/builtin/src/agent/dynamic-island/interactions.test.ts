import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { RendererTools } from "@asterism-app/sdk/renderer";
import { expect, it } from "vitest";
import { interactions } from "./interactions";

function call(ordinal: number, name: string, noticeAt: number): Extract<ModelLiveBlock, { kind: "toolcall" }> {
  return { kind: "toolcall", responseId: "response", ordinal, name, id: name, noticeAt,
    state: "executing", invocation: null, input: null, result: null, draft: null };
}

it("keeps the current question ahead of a late-ready call and removes waits settled in another window", () => {
  const a = call(0, "A", 10);
  const b = call(1, "B", 30);
  const c = call(2, "C", 20);
  const tools: Pick<RendererTools, "resolve"> = { resolve: props => ({ props, label: props.name }) };
  // The tool has sent its notice but explicitly has no action yet.
  const initial = interactions([a, b, c], { resolve: props => ({ props, label: props.name, attention: props.name !== "A" }) }, []);
  expect(initial.map(item => item.view.label)).toEqual(["C", "B"]);
  const pending = interactions([a, b, c], tools, initial.map(item => item.id));
  expect(pending.map(item => item.view.label)).toEqual(["C", "B", "A"]);
  expect(interactions([a, b], tools, pending.map(item => item.id)).map(item => item.view.label)).toEqual(["B", "A"]);
});
