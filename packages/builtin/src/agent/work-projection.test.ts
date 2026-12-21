import { expect, test } from "vitest";
import { implementTransformer, type TransformerContribution } from "@asterism-app/sdk/runtime";
import { AgentContextProjection } from "@asterism-app/builtin-api/contracts";
import { TransformerRegistry } from "@asterism-app/runtime/plugins/transformers.ts";
import { projectAgentContext } from "./projection.ts";
import { createWorkProjection } from "./work-projection.ts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { call, message, node } from "@asterism-app/runtime/session/test-nodes.ts";

const nodes = [
  node("start", null, message("a", "first")),
  node("check", "start", call("a", "first", 0, "check-call", { name: "diagnostic", requestParentId: "start" })),
  node("steer", "check", message("a", "steer", false)),
  node("next", "steer", message("a", "next turn")),
];
const snapshot = (tip: string) => sessionView(nodeView("s", "", nodes.slice(0, nodes.findIndex(n => n.id === tip) + 1), tip));
function projection(...contributions: TransformerContribution[]) {
  const work = createWorkProjection({ transformers: new TransformerRegistry(contributions) });
  return (view: ReturnType<typeof snapshot>, id: string, startsTurn = false) => work(view, id, projectAgentContext(view, id), startsTurn);
}

test("an independent transform omits old diagnostics and a later transform annotates that projection", () => {
  const work = projection(implementTransformer(AgentContextProjection, { id: "omit", transform: (units, request) => units.filter(unit => unit.turn === request.turn ||
    !unit.items.some(({ item }) => item.kind === "result" && item.name === "diagnostic")) }),
  implementTransformer(AgentContextProjection, { id: "annotate", transform(units, request) {
    if (units.some(unit => unit.items.some(({ item }) => item.kind === "result"))) return units;
    return [...units, { turn: request.turn, items: [{ item: { kind: "context", parts: [{ kind: "text", text: "No pending diagnostics" }] } }] }];
  } }));
  expect(work(snapshot("steer"), "a").map(item => item.kind)).toEqual(["input", "output", "result", "input"]);
  const projected = work(snapshot("next"), "a");
  expect(projected.map(item => item.kind)).toEqual(["input", "input", "input", "context"]);
  expect(projected.at(-1)).toEqual({ kind: "context", parts: [{ kind: "text", text: "No pending diagnostics" }] });
  expect(work(snapshot("steer"), "a", true).map(item => item.kind)).toEqual(["input", "input", "context"]);
  expect(projection()(snapshot("next"), "a").map(item => item.kind)).toEqual(["input", "output", "result", "input", "input"]);
});

test("a transform cannot leave behind an unpaired historical tool call", () => {
  const work = projection(implementTransformer(AgentContextProjection, { id: "split", transform: units => units.map(unit => ({ ...unit, items: unit.items.filter(({ item }) => item.kind !== "result") })) }));
  expect(() => work(snapshot("next"), "a")).toThrow("must remain paired");
});
