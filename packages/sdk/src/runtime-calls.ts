import { defineCall, type CallContract, type CallScope } from "./calls.ts";
import { z } from "zod";
import type { Json } from "./json.ts";
import type { ObjectReader } from "./objects.ts";
import type { ResourceRef, Source } from "./workspace.ts";
import type { ContentReader } from "./content-runtime.ts";

export type CallContext<S extends CallScope = CallScope> = {
  /** The host binds the source for backend plugin calls; null for desktop user calls. */
  readonly source: Source;
  readonly signal: AbortSignal;
  readonly content: ContentReader;
} & (S extends "object" ? { readonly object: ObjectReader } : { readonly object?: never });
export interface CallContribution {
  readonly contract: CallContract;
  /** Helper callbacks have a distinct transport, unavailable to renderer and plugin call clients. */
  readonly helper?: true;
  execute(input: Json, context: CallContext): Promise<Json>;
}
/** Implementations receive parsed input and return JSON accepted by the output schema before caller-side decoding. */
export function implementCall<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>, S extends CallScope>(contract: CallContract<Input, Output, S>,
  execute: (input: NoInfer<z.output<Input>>, context: CallContext<NoInfer<S>>) => Promise<NoInfer<z.input<Output>> & Json>): CallContribution {
  return { contract, execute: (input, context) => execute(input as z.output<Input>, context as CallContext<S>) };
}

/** Kernel observations about a connection from the application Helper, not client assertions. */
export const helperPeerSchema = z.strictObject({
  pid: z.number().int().positive(),
  parentPid: z.number().int().nonnegative(),
  parentExecutable: z.string().nullable(),
  /** Unix session leader and effective UID of the direct parent, when available. */
  sessionLeader: z.number().int().positive().nullable(),
  parentUid: z.number().int().nonnegative().nullable(),
});
export type HelperPeer = z.infer<typeof helperPeerSchema>;
export interface HelperBinding {
  readonly executable: string;
  /** Process environment additions. The route is visible to the process and its descendants. */
  readonly env: Record<string, string>;
}
/** Bind a registered external callback to a resource. Null when no local Helper endpoint is running. */
export type BindHelper = (id: string, object: ResourceRef, context: string) => HelperBinding | null;

const helperInput = z.strictObject({ context: z.string(), args: z.array(z.string()), peer: helperPeerSchema });
/** Register in module.calls. Return exact UTF-8 stdout on success, or null to exit unsuccessfully without output. */
export function implementHelper(id: string, handle: (input: z.infer<typeof helperInput>,
  context: { object: ObjectReader; signal: AbortSignal }) => Promise<string | null>): CallContribution {
  const contract = defineCall(id, { scope: "object", input: helperInput, output: z.string().nullable() });
  return { ...implementCall(contract, (input, { object, signal }) => handle(input, { object, signal })), helper: true };
}
