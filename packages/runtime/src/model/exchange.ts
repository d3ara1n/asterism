import { openExchange } from "../plugins/transformers.ts";
import type { LanguageModelTarget, ModelExchangeContent } from "@asterism-app/sdk/contracts";
import type { ModelExchangeTransformer } from "@asterism-app/sdk/runtime";
import { modelExpression, modelScope, type ModelSettings } from "../shared/model.ts";
import { ModelFailure, type ModelAdapter, type ModelInput, type Finish, type ModelEvent, type ModelReceipt } from "./contract.ts";
import { checkedEvents, incompleteGeneration } from "./events.ts";

export interface ResolvedTarget {
  settings: ModelSettings;
  adapter: ModelAdapter;
  exchange?: { chain: readonly ModelExchangeTransformer[]; target: LanguageModelTarget };
}

export function modelSource({ settings, adapter }: ResolvedTarget) {
  return { model: modelExpression(settings), adapter: adapter.format(settings), scope: modelScope(settings) };
}

/** One invocation serves either a stream consumer or a tool batch. A transformer owns content,
 * not the provider's measurements or the decision that its stream has ended successfully. */
export async function prepareInvocation({ settings, adapter, exchange }: ResolvedTarget, input: Omit<ModelInput, "settings">, signal: AbortSignal) {
  const compact = !!input.compact;
  const stages = exchange && await openExchange(exchange.chain,
    { target: Object.freeze({ ...exchange.target }), sessionId: input.sessionId, signal },
    structuredClone<ModelExchangeContent>({ system: input.system, messages: input.messages, tools: input.tools }));
  const { system, messages, tools } = stages?.outbound ?? input;
  const prepared = adapter.prepare({ ...input, system, messages, tools, settings });
  let received = prepared.received;
  let finish: Finish | undefined;
  let drained = false;

  async function* provider() {
    for await (const event of checkedEvents(prepared.stream(signal), compact, "model")) {
      if (event.type === "finish") {
        finish = event;
        // Event-only adapters report their receipt at finish. A synthetic EOF is not a provider stop reason.
        received ??= event;
        yield structuredClone(event);
      } else yield event;
    }
    drained = true;
  }

  async function* transformed({ returning }: NonNullable<typeof stages>) {
    let events: AsyncIterable<ModelEvent> = provider();
    for (const stage of returning) events = stage.inbound(events);
    for await (const event of checkedEvents(events, compact, "software")) {
      if (event.type !== "finish") { yield event; continue; }
      if (!finish || event.reason !== finish.reason)
        throw new ModelFailure("protocol", "The transformed stream changed the model's terminal reason.");
      yield structuredClone(finish);
    }
    if (!drained) throw new ModelFailure("protocol", "The transformed stream ended before the provider stream settled.");
  }

  return {
    events: stages ? transformed(stages) : provider(),
    get received(): ModelReceipt { return received ?? { usage: null }; },
    get incomplete() { return compact || !finish ? undefined : incompleteGeneration(finish.reason, finish.rawFinishReason); },
  };
}
export type ModelInvocation = Awaited<ReturnType<typeof prepareInvocation>>;
