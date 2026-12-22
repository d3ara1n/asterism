import type { ModelEvent, ModelItem, ModelPart, ToolCallInput } from "@asterism-app/sdk/contracts";
import type { PeekResult } from "./contract.ts";

type Finish = Extract<ModelEvent, { type: "finish" }>;
type Call = Extract<ModelPart, { kind: "toolcall" }>;
type Part = Exclude<ModelPart, Call> | (Omit<Call, "input"> & { input: ToolCallInput | null });

/** Delivers tool calls only after a complete terminal state; native continuation data stays in this investigation's temporary messages. */
export async function collectPeekResponse(events: AsyncIterable<ModelEvent>, signal: AbortSignal, callbacks: {
  progress(phase: PeekResult["phase"], report: string): void;
  finish(event: Finish): void;
}) {
  const parts = new Map<string, Part>();
  let report = "";
  let finish: Finish | undefined;
  for await (const event of events) {
    signal.throwIfAborted();
    if (event.type === "compaction") throw new Error("Unexpected compaction during an investigation.");
    if (event.type === "finish") {
      finish = event; callbacks.finish(event);
      continue;
    }
    if (event.type === "part.start") {
      const part = event.part;
      parts.set(part.id, part.kind === "toolcall"
        ? { kind: "toolcall", name: part.name, callId: part.callId, input: null, continuation: null }
        : part.kind === "thinking" ? { kind: "thinking", text: "", summary: "", continuation: null }
          : { kind: "text", text: "", continuation: null });
      if (part.kind === "text" && report) {
        report = "";
        callbacks.progress("writing", report);
      }
      if (part.kind === "thinking" && !report) callbacks.progress("thinking", "");
      if (part.kind === "toolcall" && !report)
        callbacks.progress(part.name === "read_records" ? "reading" : "searching", "");
      continue;
    }
    const part = parts.get(event.partId)!;
    if (event.type === "part.delta") {
      if (part.kind === "text") {
        part.text += event.delta;
        report = part.text;
        callbacks.progress("writing", report);
      } else if (part.kind === "thinking") {
        if (event.channel === "summary") part.summary += event.delta;
        else part.text += event.delta;
      }
    } else {
      part.continuation = event.continuation ?? null;
      if (part.kind === "toolcall") part.input = event.input ?? null;
    }
  }
  signal.throwIfAborted();
  if (!finish) throw new Error("The investigation stream ended without completion.");
  const calls: Call[] = [];
  const outputParts: ModelPart[] = [];
  for (const value of parts.values()) {
    if (value.kind !== "toolcall") { outputParts.push(value); continue; }
    if (!value.input) continue;
    const call = { ...value, input: value.input };
    outputParts.push(call);
    calls.push(call);
  }
  const output: Extract<ModelItem, { kind: "output" }> = {
    kind: "output", parts: outputParts,
    scope: finish.source?.scope ?? "", adapter: finish.source?.adapter ?? "",
  };
  return { finish, calls, output, report: report.trim() };
}
