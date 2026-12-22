import { describe, expect, it } from "vitest";
import { type ModelEvent } from "./contract.ts";
import { checkedEvents } from "./events.ts";

const text: ModelEvent = { type: "part.start", part: { id: "t", kind: "text" } };
const call: ModelEvent = { type: "part.start", part: { id: "c", kind: "toolcall", name: "read", callId: "one", inputKind: "structured" } };
const end: ModelEvent = { type: "part.end", partId: "t" };
const delta: ModelEvent = { type: "part.delta", partId: "t", delta: "text" };
const finish: ModelEvent = { type: "finish", reason: "stop", usage: null };

async function collect(events: ModelEvent[], origin: "model" | "software" = "model") {
  const sequence = async function* () { yield* events; };
  const collected: ModelEvent[] = [];
  for await (const event of checkedEvents(sequence(), false, origin)) collected.push(event);
  return collected;
}

describe("Model event lifecycle", () => {
  it.each<[string, ModelEvent[]]>([
    ["unknown part", [delta]],
    ["reused part ID", [text, end, text]],
    ["late delta", [text, end, delta]],
    ["repeated end", [text, end, end]],
    ["summary on text", [text, { ...delta, channel: "summary" }]],
    ["wrong input kind", [call, { type: "part.end", partId: "c", input: { kind: "freeform", text: "" } }]],
    ["reused call ID", [call, { ...call, part: { ...call.part, id: "other" } }]],
    ["repeated finish", [finish, finish]],
  ])("rejects %s before publishing the invalid event", async (_, events) => {
    await expect(collect([...events, finish])).rejects.toMatchObject({ code: "protocol", origin: "model", retryable: true });
  });

  it("does not blame the provider for invalid transformed events", async () => {
    await expect(collect([text, end, delta, finish], "software")).rejects.toMatchObject({ origin: "software", retryable: false });
  });

  it("delivers a limit with an open draft but rejects an unclosed successful generation", async () => {
    const events: ModelEvent[] = [text, delta, call, { ...finish, reason: "length" }];
    expect(await collect(events)).toEqual(events);
    await expect(collect([text, delta, finish])).rejects.toMatchObject({ code: "incomplete" });
  });
});
