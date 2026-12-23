import { describeError, type ErrorDetails, type Usage, type ModelResponse } from "@asterism-app/sdk/contracts";
import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";
import type { RequestExecution } from "@asterism-app/sdk/runtime";
import { underContextPressure, type CompactionPlan } from "./context-budget.ts";
import { agentRequestRetries, nextRetry, waitForRetry } from "./retry.ts";
import { generateMaintenance, InvalidMaintenanceOutput, maintenanceOperation, maintenancePrompts,
  type MaintenancePlan, type MaintenanceCompletion, type MaintenanceRequest } from "./maintenance-generation.ts";
import { feedbackOrigin, type MaintenanceOperation, type MaintenanceOutcome } from "./feedback.ts";

export type MaintenanceResult = { tokensBefore: number; model: string; completion: MaintenanceCompletion } & (
  | { type: "pruning"; reasons: Record<string, string> }
  | { type: "compaction"; compactedThrough: string; content: CheckpointContent }
);

/** A successful operation appends a fact at the tip; the checkpoint boundary refers to an earlier position. */
export interface MaintenanceContext {
  tokensBefore: number;
  capacity: number | undefined;
  stream: RequestExecution["stream"];
  window: number | null | undefined;
  native: boolean;
  reviewed: boolean;
  pruningMarkers(): number;
  planCompaction(segmented: boolean): CompactionPlan | null;
  prepare(plan: MaintenancePlan): MaintenanceRequest | Promise<MaintenanceRequest>;
  begin(operation: MaintenanceOperation): (status: MaintenanceOutcome, details?: ErrorDetails) => void;
  measured?(usage: Usage | null, response: ModelResponse | null): void;
  apply(result: MaintenanceResult): void;
}

/** The activity already carries the failure and its diagnostics. Stop without reporting a second notice. */
export class MaintenanceFailure extends Error {
  constructor(readonly operation: MaintenanceOperation, message: string, cause: unknown) { super(message, { cause }); }
}

function oversized(context: MaintenanceContext, kind: keyof typeof maintenancePrompts, markers = 0) {
  return context.window != null && context.tokensBefore + Math.ceil(maintenancePrompts[kind].length / 4) + markers >= context.window;
}

export type MaintenanceMode = "auto" | "compact" | "segment" | { through: string };

/** A failed review has no timeline record. Remember exhaustion for this run until a checkpoint starts a new cycle. */
export function createContextMaintenance() {
  let pruningExhausted = false;
  // One step per captured environment. Each subsequent segment or work request captures afresh.
  return async (context: MaintenanceContext, signal: AbortSignal, mode: MaintenanceMode) => {
    signal.throwIfAborted();
    if ((mode === "auto" || mode === "segment") && !underContextPressure(context.tokensBefore, context.window)) return "ready";
    const markers = mode === "auto" && !pruningExhausted && !context.reviewed ? context.pruningMarkers() : 0;
    if (markers && !oversized(context, "pruning", markers)) {
      pruningExhausted = !await perform(signal, context, { kind: "pruning", targets: new Map() });
      return pruningExhausted ? "compact" : "auto";
    }
    const kind = context.native ? "native" : "summary";
    const segmented = mode === "segment" || markers > 0 || oversized(context, kind);
    if (context.capacity !== undefined && context.capacity <= 0)
      throw new Error("The model window has no space for conversation groups after fixed input and the context reserve.");
    const plan = context.planCompaction(segmented);
    if (!plan) {
      if (segmented || typeof mode === "object") throw new Error("Context maintenance cannot fit a complete conversation group and advance the checkpoint within the model window.");
      return "ready";
    }
    await perform(signal, context, { kind, compactedThrough: plan.compactedThrough, read: context.native ? plan.replace : plan.read });
    pruningExhausted = false;
    if (typeof mode === "object") return plan.compactedThrough === mode.through ? "compacted" : "segment";
    return segmented ? "segment" : "compacted";
  };
}

async function perform(signal: AbortSignal, context: MaintenanceContext, plan: MaintenancePlan) {
  const operation = maintenanceOperation(plan);
  const end = context.begin(operation);
  let outcome: MaintenanceOutcome = "failed", failure: ErrorDetails | undefined;
  try {
    let result;
    for (let retries = 0; ; retries++) {
      signal.throwIfAborted();
      const request = await context.prepare(plan);
      try {
        result = await generateMaintenance(context.stream, signal, request, plan, context.measured);
        break;
      } catch (error) {
        signal.throwIfAborted();
        if (plan.kind === "pruning") {
          if (error instanceof InvalidMaintenanceOutput || feedbackOrigin(error) === "model") {
            failure = describeError(error);
            outcome = "fallback";
            return false;
          }
          throw error;
        }
        const retryable = error instanceof Error && "retryable" in error && error.retryable === true;
        const retry = nextRetry({ reason: "failed", retryable }, retries, agentRequestRetries, Infinity);
        if (retry === null) throw error;
        // Resample invalid output immediately. Provider failures use the work loop's cancellable backoff.
        if (!(error instanceof InvalidMaintenanceOutput)) await waitForRetry(describeError(error), retry, signal);
      }
    }
    signal.throwIfAborted();
    context.apply({ ...result, tokensBefore: context.tokensBefore });
    outcome = "completed";
    return true;
  } catch (error) {
    signal.throwIfAborted();
    // Preparation and persistence belong to this operation but never enter the generation retry loop.
    const details = describeError(error);
    failure = error instanceof Error && "code" in error && error.code === "native_compaction_failed" && details.code !== error.code
      ? { code: error.code, message: error.message, causes: [details] } : details;
    throw new MaintenanceFailure(operation, failure.message, error);
  } finally {
    end(outcome === "failed" && signal.aborted ? "cancelled" : outcome, failure);
  }
}
