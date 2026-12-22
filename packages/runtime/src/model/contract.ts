import type { ModelSettings } from "../shared/model.ts";
import type { ModelCompletion, ModelTermination, Presentation, NativeCheckpoint, ModelItem, ModelToolDeclaration, SystemPrompt, ResolvedModelItem, ModelRequestIdentity, ModelResponse, ModelEvent, RequestTiming, ErrorDetails, Usage } from "@asterism-app/sdk/contracts";

export function normalFinish(reason: string): boolean {
  return reason === "stop" || reason === "tool-calls";
}
export const nonRetryableFinishReasons: ReadonlySet<string> = new Set(["length", "content-filter"]);

/** message is a failure summary; details retain the original exception and response diagnostics. */
export class ModelFailure extends Error {
  constructor(readonly code: string, message: string, public details?: ErrorDetails,
    readonly origin: "model" | "software" = "software", readonly retryable = origin === "model") { super(message.trim() ? message : "Model execution failed."); }
}
export type ToolDeclaration = ModelToolDeclaration;
export type { ModelEvent, StreamPart } from "@asterism-app/sdk/contracts";
export type { ResolvedInputPart, ResolvedModelItem } from "@asterism-app/sdk/contracts";
export interface ModelInput extends ModelRequestIdentity {
  settings: ModelSettings; system: SystemPrompt; messages: ResolvedModelItem[]; tools: ToolDeclaration[]; maxOutputTokens?: number;
  checkpoint?: NativeCheckpoint; compact?: boolean;
}
export type ModelValidationInput = Omit<ModelInput, "messages"> & { messages: readonly (ModelItem | ResolvedModelItem)[] };
export type Finish = Extract<ModelEvent, { type: "finish" }>;
export type PartEvent = Exclude<ModelEvent, Finish | { type: "compaction" }>;

/** One receiver writes these facts independently of stream consumption and tool execution. */
export interface ModelReceipt {
  usage: Usage | null;
  response?: ModelResponse | null;
  responseId?: string;
  timing?: RequestTiming;
  reason?: string;
  rawFinishReason?: string;
}

export function modelCompletion(received: ModelReceipt, termination: ModelTermination, extensions: Presentation[]): ModelCompletion {
  return { termination, usage: received.usage, finishReason: received.reason ?? null, rawFinishReason: received.rawFinishReason ?? null,
    providerResponseId: received.responseId ?? null, ...(received.timing && { timing: received.timing }),
    ...(extensions.length && { extensions }) };
}

export interface PreparedModel {
  /** A receiver running ahead of its consumer exposes partial facts even if finish is never delivered. */
  readonly received?: ModelReceipt;
  stream(signal: AbortSignal): AsyncIterable<ModelEvent>;
}
export interface ModelAdapter {
  /** Native continuation format this adapter produces for the target; recorded as the output's `adapter` origin. */
  format(settings: ModelSettings): string;
  validate(input: ModelValidationInput): void;
  prepare(input: ModelInput): PreparedModel;
}
