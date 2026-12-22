import { ModelFailure, nonRetryableFinishReasons, normalFinish, type ModelEvent } from "./contract.ts";
import type { ToolCallInput } from "@asterism-app/sdk/contracts";

/** Only a normally stopped ordinary generation can authorize local tool execution. */
export function incompleteGeneration(reason: string, raw?: string): ModelFailure | undefined {
  if (normalFinish(reason)) return;
  return new ModelFailure("incomplete", `The model response ended with finish reason "${reason}"${raw ? ` (${raw})` : ""}. No tools were executed.`,
    undefined, "model", !nonRetryableFinishReasons.has(reason));
}

/** Check the provider stream and, only when transformed, the resulting local stream.
 * An abnormal finish can leave drafts open. Never synthesize ends for those drafts. */
export async function* checkedEvents(events: AsyncIterable<ModelEvent>, compact: boolean, origin: "model" | "software"): AsyncGenerator<ModelEvent> {
  const parts = new Map<string, "text" | "thinking" | ToolCallInput["kind"] | null>();
  const calls = new Set<string>();
  let checkpoint = false;
  let reason: string | undefined;
  const invalid = (message: string) => new ModelFailure("protocol", message, undefined, origin);
  for await (const event of events) {
    if (reason !== undefined) throw invalid("The model stream continued after completion.");
    if (event.type === "finish") {
      reason = event.reason;
    } else if (event.type === "compaction") {
      if (!compact || checkpoint) throw invalid("Unexpected native checkpoint.");
      checkpoint = true;
    } else if (compact) {
      throw invalid("Native compaction returned an ordinary response part.");
    } else if (event.type === "part.start") {
      const { part } = event;
      if (parts.has(part.id)) throw invalid("Duplicate response block.");
      if (part.kind === "toolcall") {
        if (calls.has(part.callId)) throw invalid("Duplicate tool call ID.");
        calls.add(part.callId);
      }
      parts.set(part.id, part.kind === "toolcall" ? part.inputKind : part.kind);
    } else {
      const part = parts.get(event.partId);
      if (!part) throw invalid("The model stream updated an inactive response block.");
      if (event.type === "part.delta") {
        if (event.channel === "summary" && part !== "thinking") throw invalid("Only thinking blocks can carry a summary.");
      } else {
        const expected = part === "text" || part === "thinking" ? undefined : part;
        if (event.input?.kind !== expected)
          throw invalid("The completed block does not have matching tool input.");
        parts.set(event.partId, null);
      }
    }
    yield event;
  }
  // Drain even after finish: a transport, checkpoint or transformer failure takes precedence.
  if (reason === undefined) {
    if (origin === "software") throw invalid("The transformed stream omitted completion.");
    throw new ModelFailure("interrupted", "The model stream ended without a terminal response.", undefined, "model");
  }
  if (compact && !checkpoint) throw invalid("Native compaction omitted its checkpoint.");
  if (normalFinish(reason) && [...parts.values()].some(Boolean)) {
    if (origin === "software") throw invalid("The transformed stream left response blocks open.");
    throw new ModelFailure("incomplete", "The model response ended with incomplete blocks. No tools were executed.", undefined, "model");
  }
}
