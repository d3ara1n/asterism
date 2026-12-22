import { openExchange } from "../plugins/transformers.ts";
import type { LanguageModelTarget, ModelExchangeContent } from "@asterism-app/sdk/contracts";
import type { ModelExchangeTransformer } from "@asterism-app/sdk/runtime";
import type { ModelAdapter } from "./contract.ts";

/** Wrap the adapter once for either model entry point. Only content crosses the plugin boundary. */
export function exchangeAdapter(adapter: ModelAdapter, chain: readonly ModelExchangeTransformer[], target: LanguageModelTarget): ModelAdapter {
  if (!chain.length) return adapter;
  return {
    format: settings => adapter.format(settings),
    validate: input => adapter.validate(input),
    prepare(input) {
      return { async *stream(signal, measurement) {
        const context = { target: Object.freeze({ ...target }), sessionId: input.sessionId, signal };
        const content: ModelExchangeContent = structuredClone({ system: input.system, messages: input.messages, tools: input.tools });
        const { outbound: { system, messages, tools }, returning } = await openExchange(chain, context, content);
        let events = adapter.prepare({ ...input, system, messages, tools }).stream(signal, measurement);
        for (const stage of returning) events = stage.inbound(events);
        yield* events;
      } };
    },
  };
}
