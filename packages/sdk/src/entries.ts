import type { z } from "zod";
import type { UiText } from "./i18n.ts";
import type { Json } from "./json.ts";
import { contractReferenceSchema } from "./presentation.ts";
import type { ContentReader } from "./content-runtime.ts";

/**
 * Stable contract for an externally invocable plugin entry point.
 * Shared across interactive surfaces (such as Home views) and headless execution.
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
  /** True when the caller awaits full completion (e.g. headless CLI); false when a UI surface opens a session and takes over. */
  wait?: boolean;
  /** Called when the entry announces a session ready to open or observe. */
  onOpen?(sessionId: string): void;
  /** Called when the entry emits a structured progress event. */
  onEmit?(event: Json): void;
}

export interface PluginEntries<Content = ContentReader> {
  invoke<Input extends z.ZodType<Json>, Output extends z.ZodType<Json>>(
    contract: EntryContract<Input, Output>,
    input: NoInfer<z.input<Input>> & Json,
    options?: EntryOptions<Content>,
  ): Promise<z.output<Output>>;
}
