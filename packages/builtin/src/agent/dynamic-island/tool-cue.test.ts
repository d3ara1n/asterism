import { expect, it } from "vitest";
import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { toolCue, toolDisplay } from "./tool-cue";

const tools = {
  label: (_name: string, implementation: string | null) => implementation === "fs.read" ? "读取文件" : null,
  icon: () => null,
};
const live: Extract<ModelLiveBlock, { kind: "toolcall" }> = {
  kind: "toolcall", id: "live", responseId: "response", ordinal: 1, state: "input", name: "resource_call",
  input: null, draft: null, invocation: null, result: null,
};
const saved = { responseId: live.responseId, ordinal: live.ordinal, name: live.name, implementation: "fs.read" };

it("never exposes a dispatch name, even without a registered renderer", () => {
  expect(toolCue(live, tools, "工具调用")).toBeNull();
  expect(toolCue({ ...live, name: "resource_call_text", state: "executing" }, tools, "工具调用")?.label).toBe("工具调用");
  expect(toolCue(saved, tools, "工具调用")?.label).toBe("读取文件");
});

it("a result fills the same call without replaying its entrance; another call of that tool gets its own beat", () => {
  const executing = toolCue({ ...live, state: "executing", invocation: { implementation: { id: "fs.read" } } }, tools, "工具调用");
  const finished = toolCue(saved, tools, "工具调用");
  const another = toolCue({ ...saved, ordinal: 2 }, tools, "工具调用");
  const displayed = { ...toolDisplay(null, 1, executing)!, holding: false };
  expect(toolDisplay(displayed, 1, finished)).toBe(displayed);
  expect(toolDisplay(displayed, 1, another)?.holding).toBe(true);
});

it("coalesces a burst to the latest cue but releases immediately for attention, termination or a different run", () => {
  const first = toolDisplay(null, 1, toolCue(saved, tools, "工具调用"))!;
  const second = { call: "second", label: "Search", icon: null };
  const third = { call: "third", label: "Build", icon: null };
  expect(toolDisplay(first, 1, second)).toBe(first);
  expect(toolDisplay(first, 1, null)).toBe(first);
  expect(toolDisplay({ ...first, holding: false }, 1, third)?.cue).toBe(third);
  expect(toolDisplay(first, null, null)).toBeNull();
  expect(toolDisplay(first, 2, null)).toBeNull();
});
