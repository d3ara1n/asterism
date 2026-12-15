import type { z } from "zod";
import type { ContentReader } from "./content-runtime.ts";
import type {
  HeadlessCommandContract,
  HeadlessStdioCommandContract,
  HeadlessTaskCommandContract,
} from "./headless-commands.ts";
import type { Json } from "./json.ts";

/** Execution context for a structured JSON headless task command. */
export interface HeadlessTaskContext {
  readonly signal: AbortSignal;
  readonly content: ContentReader;
}

/** Raw stdio transport streams granted to a native stdio headless command (such as ACP or MCP servers). */
export interface HeadlessStdioStreams {
  readonly stdin: NodeJS.ReadableStream;
  readonly stdout: NodeJS.WritableStream;
  readonly stderr: NodeJS.WritableStream;
}

/** Execution context for a native stdio headless command. */
export interface HeadlessStdioContext extends HeadlessStdioStreams {
  readonly signal: AbortSignal;
}

export type HeadlessCommandContribution =
  | {
    readonly kind: "task";
    readonly contract: HeadlessTaskCommandContract;
    execute(input: Json, context: HeadlessTaskContext): Promise<Json>;
  }
  | {
    readonly kind: "stdio";
    readonly contract: HeadlessStdioCommandContract;
    execute(input: Json, context: HeadlessStdioContext): Promise<number | void>;
  };

export function implementHeadlessCommand<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
  contract: HeadlessTaskCommandContract<Input, Output>,
  execute: (input: NoInfer<z.output<Input>>, context: HeadlessTaskContext) => Promise<NoInfer<z.input<Output>> & Json>,
): HeadlessCommandContribution;
export function implementHeadlessCommand<Input extends z.ZodType<Json>>(
  contract: HeadlessStdioCommandContract<Input>,
  execute: (input: NoInfer<z.output<Input>>, context: HeadlessStdioContext) => Promise<number | void>,
): HeadlessCommandContribution;
export function implementHeadlessCommand(
  contract: HeadlessCommandContract,
  execute: (input: never, context: never) => Promise<unknown>,
): HeadlessCommandContribution {
  if (contract.kind === "task") {
    return {
      kind: "task",
      contract,
      execute: (input, context) => (execute as (i: Json, c: HeadlessTaskContext) => Promise<Json>)(input, context),
    };
  }
  return {
    kind: "stdio",
    contract,
    execute: (input, context) => (execute as (i: Json, c: HeadlessStdioContext) => Promise<number | void>)(input, context),
  };
}
