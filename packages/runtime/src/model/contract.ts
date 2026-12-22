import type { ModelSettings } from "../shared/model.ts";
import type { NativeCheckpoint, ModelItem, ModelToolDeclaration, SystemPrompt, ResolvedModelItem, ModelRequestIdentity, ModelResponse, ModelEvent, RequestTiming, ErrorDetails, Usage } from "@asterism-app/sdk/contracts";

export const nonRetryableFinishReasons: ReadonlySet<string> = new Set(["length", "content-filter"]);

/** message is a failure summary; details retain the original exception and response diagnostics. */
export class ModelFailure extends Error {
  timing?: RequestTiming;
  response?: ModelResponse | null;
  usage?: Usage | null;
  providerResponseId?: string;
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
/** Receiver measurements survive a stream consumer returning before the finish event. */
export interface ModelMeasurement {
  timing?: RequestTiming;
  usage?: Usage | null;
}
export interface PreparedModel {
  stream(signal: AbortSignal, measurement?: ModelMeasurement): AsyncIterable<ModelEvent>;
}
export interface ModelAdapter {
  /** Native continuation format this adapter produces for the target; recorded as the output's `adapter` origin. */
  format(settings: ModelSettings): string;
  validate(input: ModelValidationInput): void;
  prepare(input: ModelInput): PreparedModel;
}
