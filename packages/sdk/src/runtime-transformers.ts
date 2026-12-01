import type { TransformerContract, TransformerContribution } from "./transformers.ts";
export type { Transformer, TransformerContract, TransformerContribution, TransformerDirectory } from "./transformers.ts";
export type { ModelExchangeTransformer } from "./model-exchange.ts";

export function implementTransformer<D extends object>(contract: TransformerContract<D>, definition: NoInfer<D> & { id: string }): TransformerContribution<D> {
  return { ...definition, contract };
}
