import { defineTransformerContract, type Transformer, type TransformerContribution } from "./transformers.ts";
import type { ModelEvent, LanguageModelTarget, ModelItem, ModelToolDeclaration, SystemPrompt } from "./models.ts";
import type { ModelRequestPart } from "./model-input.ts";

/** The model-content boundary, after attachment resolution and before provider-specific encoding. */
interface ModelExchangeStage { open(context: ModelExchangeContext): Transformer<ModelExchangeContent, AsyncIterable<ModelEvent>> }
export const ModelProviderExchange = defineTransformerContract<ModelExchangeStage>("model.provider-exchange");
export type ModelExchangeTransformer = TransformerContribution<ModelExchangeStage>;
export type ResolvedInputPart = Extract<ModelRequestPart, { kind: "text" }> | { kind: "file"; data: Uint8Array; mediaType: string; filename?: string };
export type ResolvedModelItem = Extract<ModelItem, { kind: "output" }>
  | { kind: "input" | "context"; parts: readonly ResolvedInputPart[] }
  | { kind: "result"; callId: string; name: string; error: boolean; parts: readonly ResolvedInputPart[] };
export interface ModelExchangeContent { system: SystemPrompt; messages: ResolvedModelItem[]; tools: ModelToolDeclaration[] }
export interface ModelExchangeContext { readonly target: Readonly<LanguageModelTarget>; readonly sessionId?: string; readonly signal: AbortSignal }
