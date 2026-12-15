import { z } from "zod";
import type { UiText } from "./i18n.ts";
import type { Json } from "./json.ts";
import { contractReferenceSchema } from "./presentation.ts";

/** Structured JSON-in / JSON-out headless task command (e.g. single-turn automation or evaluation trial). */
export interface HeadlessTaskCommandContract<
  Input extends z.ZodType<Json> = z.ZodType<Json>,
  Output extends z.ZodType<Json> = z.ZodType<Json>,
> {
  readonly kind: "task";
  readonly id: string;
  readonly title: UiText;
  readonly description: string;
  readonly input: Input;
  readonly output: Output;
}

/** Long-lived or streaming stdio protocol command (e.g. ACP or MCP server) that natively owns stdin/stdout/stderr. */
export interface HeadlessStdioCommandContract<
  Input extends z.ZodType<Json> = z.ZodType<Json>,
> {
  readonly kind: "stdio";
  readonly id: string;
  readonly title: UiText;
  readonly description: string;
  readonly input: Input;
}

export type HeadlessCommandContract =
  | HeadlessTaskCommandContract
  | HeadlessStdioCommandContract;

const emptyCommandInput = z.strictObject({});

export function defineHeadlessCommand<
  Input extends z.ZodType<Json>,
  Output extends z.ZodType<Json>,
>(id: string, definition: {
  readonly kind: "task";
  readonly title: UiText;
  readonly description: string;
  readonly input: Input;
  readonly output: Output;
}): HeadlessTaskCommandContract<Input, Output>;
export function defineHeadlessCommand<
  Input extends z.ZodType<Json> = typeof emptyCommandInput,
>(id: string, definition: {
  readonly kind: "stdio";
  readonly title: UiText;
  readonly description: string;
  readonly input?: Input;
}): HeadlessStdioCommandContract<Input>;
export function defineHeadlessCommand(id: string, definition: {
  readonly kind: "task" | "stdio";
  readonly title: UiText;
  readonly description: string;
  readonly input?: z.ZodType<Json>;
  readonly output?: z.ZodType<Json>;
}): HeadlessCommandContract {
  if (!definition.description.trim()) throw new Error(`Missing headless command description: ${id}`);
  const { id: parsedId } = contractReferenceSchema.parse({ id });
  if (definition.kind === "task") {
    return Object.freeze({
      kind: "task" as const,
      id: parsedId,
      title: definition.title,
      description: definition.description,
      input: definition.input!,
      output: definition.output!,
    });
  }
  return Object.freeze({
    kind: "stdio" as const,
    id: parsedId,
    title: definition.title,
    description: definition.description,
    input: definition.input ?? emptyCommandInput,
  });
}
