import type { TransformerContract, TransformerContribution, TransformerDirectory } from "@asterism-app/sdk/contracts";

/** A loader installs only contributions from fully assembled plugins, in the configured plugin order. */
export class TransformerRegistry implements TransformerDirectory {
  private readonly entries = new Map<TransformerContract, TransformerContribution[]>();
  constructor(contributions: readonly TransformerContribution[]) {
    for (const contribution of contributions) {
      const entries = this.entries.get(contribution.contract) ?? [];
      entries.push(Object.freeze({ ...contribution }));
      this.entries.set(contribution.contract, entries);
    }
    for (const stages of this.entries.values()) Object.freeze(stages);
  }
  capture<D extends object>(contract: TransformerContract<D>): readonly TransformerContribution<D>[] {
    // Only the identical typed declaration can retrieve these erased contributions.
    return (this.entries.get(contract) ?? []) as TransformerContribution<D>[];
  }
}

/** Capture per-call stage state and unwind it in reverse order for every inbound representation. */
export async function openExchange<C extends { signal: AbortSignal }, O, S extends { outbound(value: O): O | Promise<O> }>(
  chain: readonly { open(context: C): S }[], context: C, value: O) {
  const stages: S[] = [];
  for (const item of chain) {
    context.signal.throwIfAborted();
    const stage = item.open(context);
    value = await stage.outbound(value);
    stages.push(stage);
  }
  context.signal.throwIfAborted();
  return { outbound: value, returning: stages.reverse() };
}
