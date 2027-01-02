import type { ModelEvent, ModelResponse, Usage } from "@asterism-app/sdk/contracts";
import type { ObjectExecutor, ObjectReader, PluginTasks } from "@asterism-app/sdk/runtime";
import { Execution } from "@asterism-app/builtin-api/contracts";
import type { InputPrediction } from "./data.ts";

export const predictionPrompt = [
  "Continue the conversation with one plausible next message from the human user's perspective.",
  "Draw on the user's goals, preferences and the current state of the conversation. Respond to the substance of the latest reply in a way the user might naturally find worth saying.",
  "Prefer a meaningful, context-specific contribution over a generic acknowledgment, even when the acknowledgment is more predictable. The message can express a thought, question, concern, decision or conclusion.",
  "Match the human user's language and voice. Their past messages reflect how they express themselves in context. Agent messages and resource events are separate speakers.",
  "Return only the user's message as one short line of plain text, at most 120 characters.",
  "If no natural continuation comes to mind, return exactly NO_PREDICTION.",
].join("\n");

export async function collectPrediction(events: AsyncIterable<ModelEvent>, measured: (usage: Usage | null, response: ModelResponse | null) => void) {
  const textParts = new Set<string>();
  let text = "", stopped = false, tool = false;
  for await (const event of events) {
    if (event.type === "part.start") {
      if (event.part.kind === "text") textParts.add(event.part.id);
      if (event.part.kind === "toolcall") tool = true;
    } else if (event.type === "part.delta" && textParts.has(event.partId)) {
      text += event.delta;
    } else if (event.type === "finish") {
      measured(event.usage, event.response ?? null);
      stopped = event.reason === "stop";
    }
  }
  text = text.trim();
  if (!stopped || tool || !text || text.includes("NO_PREDICTION") || /[\r\n]/u.test(text) || [...text].length > 120) return null;
  return text;
}

function lastReply(object: ObjectReader) {
  return object.session.snapshot().records.index({
    scope: "timeline", source: object.ref.id, group: null, contracts: [Execution.id], edge: "last", limit: 1,
  })[0]?.id;
}

/** Only a live turn can offer a prediction. The composer decides when its input is empty enough to request it. */
export function createInputPredictions(tasks: PluginTasks) {
  const turns = new Map<string, { inputId: string; state: InputPrediction }>();
  const clear = (id: string) => {
    const entry = turns.get(id);
    if (entry?.state?.status === "generating") tasks.cancel(`prediction:${entry.state.replyId}`);
    turns.delete(id);
  };
  return {
    clear,
    offer(object: ObjectReader, inputId: string) {
      const replyId = lastReply(object);
      if (replyId) turns.set(object.ref.id, { inputId, state: { status: "idle", replyId } });
    },
    view(object: ObjectReader): InputPrediction {
      const state = turns.get(object.ref.id)?.state;
      return state && state.replyId === lastReply(object) ? state : null;
    },
    start(object: ObjectExecutor, replyId: string, generate: (signal: AbortSignal, turn: string) => Promise<string | null>) {
      const entry = turns.get(object.ref.id);
      if (entry?.state?.status !== "idle" || entry.state.replyId !== replyId || lastReply(object) !== replyId) return;
      entry.state = { status: "generating", replyId };
      const started = tasks.start(`prediction:${replyId}`, async signal => {
        let text: string | null = null;
        try { text = await generate(signal, entry.inputId); }
        finally {
          entry.state = text ? { status: "ready", replyId, text } : null;
          if (!signal.aborted) object.invalidate();
        }
      }, { object: object.ref, affectsHistory: false });
      if (!started) entry.state = null;
      object.invalidate();
    },
  };
}
