import { describeError, type ErrorDetails, type Usage, type ModelResponse } from "@asterism-app/sdk/contracts";
import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";
import type { RequestExecution } from "@asterism-app/sdk/runtime";
import { underContextPressure, type CompressionPlan } from "./context-budget.ts";
import { agentRequestRetries, nextRetry, waitForRetry } from "./retry.ts";
import { generateMaintenance, InvalidMaintenanceOutput, maintenancePrompts,
  type MaintenancePlan, type MaintenanceCompletion, type MaintenanceRequest } from "./maintenance-generation.ts";
import type { MaintenanceOperation } from "./feedback.ts";

export type MaintenanceResult = { tokensBefore: number; model: string; completion: MaintenanceCompletion } & (
  | { type: "pruning"; reasons: Record<string, string> }
  | { type: "compression"; keptFrom: string; content: CheckpointContent }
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
  planCompression(segmented: boolean): CompressionPlan | null;
  prepare(plan: MaintenancePlan): MaintenanceRequest | Promise<MaintenanceRequest>;
  begin(operation: MaintenanceOperation): (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => void;
  measured?(usage: Usage | null, response: ModelResponse | null): void;
  apply(result: MaintenanceResult): void;
}

/** The activity already carries the failure and its diagnostics. Stop without reporting a second incident. */
export class MaintenanceFailure extends Error {}

function oversized(context: MaintenanceContext, kind: keyof typeof maintenancePrompts, markers = 0) {
  return context.window != null && context.tokensBefore + Math.ceil(maintenancePrompts[kind].length / 4) + markers >= context.window;
}

/** A failed review has no timeline record. Remember exhaustion for this run until a checkpoint starts a new cycle. */
export function createContextMaintenance() {
  let pruningExhausted = false;
  // One step per captured environment. Each subsequent segment or work request captures afresh.
  return async (context: MaintenanceContext, signal: AbortSignal, mode: "auto" | "manual" | "segment") => {
    signal.throwIfAborted();
    if (mode !== "manual" && !underContextPressure(context.tokensBefore, context.window)) return "ready";
    const markers = mode === "auto" && !pruningExhausted && !context.reviewed ? context.pruningMarkers() : 0;
    if (markers && !oversized(context, "pruning", markers)) {
      pruningExhausted = !await perform(signal, context, { kind: "pruning", targets: new Map() });
      return "auto";
    }
    const kind = context.native ? "native" : "summary";
    const segmented = mode === "segment" || markers > 0 || oversized(context, kind);
    if (context.capacity !== undefined && context.capacity <= 0)
      throw new Error("The model window has no space for conversation groups after fixed input and the context reserve.");
    const plan = context.planCompression(segmented);
    if (!plan) {
      if (segmented) throw new Error("Context maintenance cannot fit a complete conversation group and advance the checkpoint within the model window.");
      return "ready";
    }
    await perform(signal, context, { kind, keptFrom: plan.keptFrom, read: context.native ? plan.replace : plan.read });
    pruningExhausted = false;
    return segmented ? "segment" : "compacted";
  };
}

async function perform(signal: AbortSignal, context: MaintenanceContext, plan: MaintenancePlan) {
  const end = context.begin(plan.kind === "pruning" ? "pruning" : "compression");
  let completed = false, failure: ErrorDetails | undefined;
  try {
    let result;
    for (let retries = 0; ; retries++) {
      signal.throwIfAborted();
      if (plan.kind === "pruning") plan.targets.clear();
      const request = await context.prepare(plan);
      try {
        result = await generateMaintenance(context.stream, signal, request, plan, context.measured);
        break;
      } catch (error) {
        signal.throwIfAborted();
        const details = describeError(error);
        const retryable = error instanceof Error && "retryable" in error && error.retryable === true;
        const retry = nextRetry({ reason: "failed", retryable }, retries, agentRequestRetries, Infinity);
        if (retry !== null) {
          // Resample invalid output immediately. Provider failures use the work loop's cancellable backoff.
          if (!(error instanceof InvalidMaintenanceOutput)) await waitForRetry(details, retry, signal);
          continue;
        }
        // Attached diagnostics can describe the upstream cause rather than the adapter's diagnosis.
        failure = error instanceof Error && "code" in error && error.code === "native_compaction_failed" && details.code !== error.code
          ? { code: error.code, message: error.message, causes: [details] } : details;
        if (plan.kind === "pruning" && error instanceof InvalidMaintenanceOutput) return false;
        throw new MaintenanceFailure(failure.message);
      }
    }
    signal.throwIfAborted();
    context.apply({ ...result, tokensBefore: context.tokensBefore });
    completed = true;
    return true;
  } finally {
    end(completed ? "completed" : signal.aborted ? "cancelled" : "failed", failure);
  }
}
