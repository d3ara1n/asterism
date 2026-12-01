/** The domain owns the stage shape and its invocation. Contract identity is the shared exported object. */
declare const implementation: unique symbol;
export interface TransformerContract<D extends object = object> { readonly id: string; readonly [implementation]?: D }
export function defineTransformerContract<D extends object>(id: string): TransformerContract<D> { return Object.freeze({ id }); }
export type TransformerContribution<D extends object = object> = { readonly contract: TransformerContract<D>; readonly id: string } & D;
export interface TransformerDirectory {
  capture<D extends object>(contract: TransformerContract<D>): readonly TransformerContribution<D>[];
}
/** One pair per exchange. Outbound runs in registration order, inbound in reverse order. */
export interface Transformer<Outbound, Inbound> {
  outbound(value: Outbound): Outbound | Promise<Outbound>;
  inbound(value: Inbound): Inbound;
}
