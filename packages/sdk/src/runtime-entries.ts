import type { z } from "zod";
import type { EntryContract } from "./entries.ts";
import type { Json } from "./json.ts";
import type { Source } from "./workspace.ts";
import type { ContentReader } from "./content-runtime.ts";

export interface EntryContext {
  /** Host-bound caller identity; null for desktop user or headless CLI invocations. */
  readonly source: Source;
  readonly signal: AbortSignal;
  readonly content: ContentReader;
  /** True when the caller awaits completion (such as headless execution); false when an interactive surface only starts and opens a session. */
  readonly wait: boolean;
  /** Announce a session ready for the invoking surface to open or track. */
  open(sessionId: string): void;
  /** Emit a structured progress event to callers observing execution. */
  emit(event: Json): void;
}

export interface EntryContribution {
  readonly contract: EntryContract;
  execute(input: Json, context: EntryContext): Promise<Json>;
}

/** Implementations receive parsed input and return JSON accepted by the output schema before caller-side decoding. */
export function implementEntry<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
  contract: EntryContract<Input, Output>,
  execute: (input: NoInfer<z.output<Input>>, context: EntryContext) => Promise<NoInfer<z.input<Output>> & Json>,
): EntryContribution {
  return { contract, execute: (input, context) => execute(input as z.output<Input>, context) };
}
