import type { z } from "zod";
import type { UiText } from "./i18n.ts";
import type { Json } from "./json.ts";
import { contractReferenceSchema } from "./presentation.ts";
import type { ContentReader } from "./content-runtime.ts";

/**
 * Stable contract for a plugin session entry point.
 * Assembles and initializes a new session topology (used by Home views, headless commands, and protocol adapters).
 */
export interface EntryContract<
  Input extends z.ZodType<Json> = z.ZodType<Json>,
  Output extends z.ZodType<Json> = z.ZodType<Json>,
> {
  readonly id: string;
  readonly title: UiText;
  readonly description: string;
  readonly input: Input;
  readonly output: Output;
}

export function defineEntry<
  Input extends z.ZodType<Json>,
  Output extends z.ZodType<Json>,
>(id: string, definition: {
  title: UiText;
  description: string;
  input: Input;
  output: Output;
}): EntryContract<Input, Output> {
  if (!definition.description.trim()) throw new Error(`Missing entry description: ${id}`);
  return Object.freeze({ ...contractReferenceSchema.parse({ id }), ...definition });
}

export interface EntryOptions<Content = ContentReader> {
  signal?: AbortSignal;
  content?: Content;
}

export interface PluginEntries<Content = ContentReader> {
  invoke<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
    contract: EntryContract<Input, Output>,
    input: NoInfer<z.input<Input>> & Json,
    options?: EntryOptions<Content>,
  ): Promise<z.output<Output>>;
}
