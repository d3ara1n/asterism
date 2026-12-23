import { expect, it } from "vitest";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import { islandSummaryInput, summaryLine } from "./island-summary.ts";

const completion = { usage: null, finishReason: "stop", rawFinishReason: null, providerResponseId: null };

it("sends only the completed Agent's reply in model order, without progress, thinking or nested widget source", () => {
  const path = [
    node("input", null, message("a", "Private input")),
    node("progress", "input", text("a", "previous", 0, "Earlier progress")),
    node("thinking", "progress", thinking("a", "reply", 0, "Thinking", { requestParentId: "progress" })),
    node("end", "thinking", text("a", "reply", 2, "Passed.", { requestParentId: "progress", completion })),
    node("start", "end", text("a", "reply", 1, "Checks:\n\n> ~~~widget[Preview]\n> <button>Run</button>\n> ~~~", { requestParentId: "progress" })),
    node("other", "start", text("b", "other", 0, "Another Agent", { completion })),
  ];
  const snapshot = sessionSnapshot(nodeView("s", "", path, "other"));
  expect(islandSummaryInput(snapshot, "a", "start")).toBe("Checks: Passed.");
});

it("does not use a different completed reply after a path change", () => {
  const path = [node("input", null, message("a", "Question")), node("other", "input", text("a", "reply", 0, "Different reply", { completion }))];
  expect(islandSummaryInput(sessionSnapshot(nodeView("s", "", path, "other")), "a", "original")).toBe("");
});

it("keeps the outcome and next step when the Utility reply wraps or exceeds the suggested length", () => {
  expect(summaryLine("  Both desktop builds passed.\n\n  Check full-screen behavior on macOS.  "))
    .toBe("Both desktop builds passed. Check full-screen behavior on macOS.");
  expect(summaryLine(" \n ")).toBeNull();
  expect(summaryLine("Result\n\n```widget\n<button>internal</button>\n```")).toBe("Result");
});
