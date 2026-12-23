import type { ContentReader, RetainedContentScope } from "./content-runtime.ts";
import type { ModelRunRequest, ModelRunResult, ModelRunObserver, ModelToolDeclaration, StreamRequest, ModelEvent, ModelInputOptions } from "./models.ts";
import type { LanguageModelInfo } from "./model-catalog.ts";
import type { ResourceRef, ResourceSnapshot } from "./workspace.ts";

export interface ResourceModelRequest extends Omit<ModelRunRequest, "tools" | "sessionId"> {
  /** Resource whose current links and tool caller identity supply this request's access. */
  access: ResourceRef;
  /** Paradigm-defined Agent role name, passed to tool implementations as caller identity. */
  agent?: string;
  /** Opaque execution binding supplied by the paradigm for this request and its tool batch. */
  executionId?: string;
  tools?: { allow?: readonly string[]; exclude?: readonly string[] };
  /** Resource type policy for calls; inspection retains information and adds a restriction notice. */
  resources?: { allow?: readonly string[]; exclude?: readonly string[] };
  /** Whether this execution has a user interaction endpoint. */
  interactive: boolean;
}
export interface ExecutionContentOptions {
  /** Input content from an independently owned conversation; omission uses the access owner's current history. */
  content?: ContentReader;
  /** Retain tool outputs for subsequent requests in a temporary conversation. */
  output?: RetainedContentScope;
}
export type ExecutionPolicy = Pick<ResourceModelRequest, "access" | "agent" | "executionId" | "target" | "interactive" | "tools" | "resources" | "signal">;
/** Available within withRequest. Preparation and generation share the captured resources and effective model. */
export interface RequestExecution {
  readonly signal: AbortSignal;
  readonly linked: readonly ResourceSnapshot[];
  readonly model: LanguageModelInfo | undefined;
  readonly declarations: readonly ModelToolDeclaration[];
  run(input: Omit<ResourceModelRequest, keyof ExecutionPolicy>, options?: ExecutionContentOptions): Promise<ModelRunResult>;
  /** Generation only, with the same tool declarations but no dispatch. */
  stream(input: Omit<StreamRequest, "target" | "signal" | "tools" | "sessionId">, options?: ModelInputOptions): AsyncIterable<ModelEvent>;
}
export interface ExecutionServices {
  /**
   * Register visible activity for this owned resource until work settles, including waits and cleanup.
   * Work receives a lifetime-bound signal; resource removal and plugin shutdown cancel and await it.
   * Each call owns an independent scope. Progress accepts a fraction in [0, 1], or null to clear it.
   * Viewing notifications does not consume activity. Registration neither changes timeline occupancy nor emits result notifications.
   */
  withActivity<T>(resource: ResourceRef, work: (context: { signal: AbortSignal; progress(value: number | null): void }) => Promise<T>,
    options?: { signal?: AbortSignal }): Promise<T>;
  /** Publish an open instance of an owned resource. Release the returned marker when the instance ends or is disposed. */
  openInstanceActivity(resource: ResourceRef): () => void;
  /** Hold the request environment across asynchronous prompt assembly, generation and tool completion. */
  withRequest<T>(policy: ExecutionPolicy, work: (request: RequestExecution) => Promise<T>): Promise<T>;
  /** Capture the owner's environment and hold resources through one request and tool batch. Callers own any timeline busy scope. */
  run(request: ResourceModelRequest, options?: ExecutionContentOptions): Promise<ModelRunResult>;
  /** Optional workbench output sink; the group applies to every live block published through this observer. */
  withProgress<T>(resource: ResourceRef, work: (observer: ModelRunObserver) => Promise<T>, group?: string): Promise<T>;
}
