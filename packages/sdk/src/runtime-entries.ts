import type { z } from "zod";
import type { EntryContract } from "./entries.ts";
import type { Json } from "./json.ts";
import type { Source } from "./workspace.ts";
import type { ContentReader } from "./content-runtime.ts";

/** Raw process stdio streams handed to a headless entry that claims transport ownership (such as ACP or MCP servers). */
export interface EntryStdioStreams {
  readonly stdin: NodeJS.ReadableStream;
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
}

/**
 * Optional stdio ownership controller available to entries invoked from a headless CLI surface.
 * Claiming stdio grants exclusive ownership of stdin/stdout for streaming output or long-lived protocols
 * and suppresses the CLI's default JSON output envelope on return.
 */
export interface EntryStdio {
  readonly claimed: boolean;
  claim(): EntryStdioStreams;
}

export interface EntryContext {
  /** Host-bound caller identity; null for desktop user or headless CLI invocations. */
  readonly source: Source;
  readonly signal: AbortSignal;
  readonly content: ContentReader;
  /** True when the caller awaits completion (such as headless execution); false when an interactive surface only starts and opens a session. */
  readonly wait: boolean;
  /** Announce a session ready for the invoking surface to open or track. */
  open(sessionId: string): void;
  /** Present when invoked from a headless CLI surface; null for GUI or in-process plugin invocations. */
  readonly stdio: EntryStdio | null;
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
