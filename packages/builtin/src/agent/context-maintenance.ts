import { describeError, type ErrorDetails, type ModelResponse } from "@asterism-app/sdk/contracts";
import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";
import { compressionReserve, underContextPressure, type CompressionPlan } from "./context-budget.ts";
import { agentRequestRetries, nextRetry, waitForRetry } from "./retry.ts";
import { generateMaintenance, InvalidMaintenanceOutput, maintenancePrompts,
  type MaintenancePlan, type MaintenanceCompletion, type MaintenanceRequest, type MaintenanceServices } from "./maintenance-generation.ts";
import type { MaintenanceOperation } from "./feedback.ts";

export type MaintenanceResult = { tokensBefore: number; model: string; completion: MaintenanceCompletion } & (
  | { type: "shake"; reasons: Record<string, string> }
  | { type: "compression"; keptFrom: string; content: CheckpointContent }
);

/** A successful operation appends a fact at the tip; the checkpoint boundary refers to an earlier position. */
export interface MaintenanceContext {
  tokensBefore: number;
  fixedTokens: number;
  window: number | null | undefined;
  native: boolean;
  reviewed: boolean;
  shakeMarkers(): number;
  planCompression(capacity?: number): CompressionPlan | null;
  prepare(signal: AbortSignal, plan: MaintenancePlan): MaintenanceRequest | Promise<MaintenanceRequest>;
  begin(operation: MaintenanceOperation): (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => void;
  measured?(completion: MaintenanceCompletion, response: ModelResponse | null): void;
  apply(result: MaintenanceResult): void;
}

type Capture = () => MaintenanceContext;
/** The activity already carries the failure and its diagnostics. Stop without reporting a second incident. */
export class MaintenanceFailure extends Error {}

function oversized(context: MaintenanceContext, kind: keyof typeof maintenancePrompts, markers = 0) {
  return context.window != null && context.tokensBefore + Math.ceil(maintenancePrompts[kind].length / 4) + markers >= context.window;
}

/** A failed review has no timeline record. Remember exhaustion for this run until a checkpoint starts a new cycle. */
export function createContextMaintenance(services: MaintenanceServices, signal: AbortSignal) {
  let shakeExhausted = false;
  async function maintain(capture: Capture, context: MaintenanceContext) {
    const markers = !shakeExhausted && !context.reviewed ? context.shakeMarkers() : 0;
    const segment = markers > 0 && oversized(context, "shake", markers);
    if (markers && !segment) {
      shakeExhausted = !await perform(services, signal, context, { kind: "shake", targets: new Map() });
      signal.throwIfAborted();
      context = capture();
      if (!underContextPressure(context.tokensBefore, context.window)) return;
    }
    const compact = planCompaction(services, capture, context, segment);
    if (compact) {
      await compact(signal);
      shakeExhausted = false;
    }
  }
  // No maintenance means the captured request is ready to use, without another history projection.
  return (capture: Capture, context = capture()) => {
    signal.throwIfAborted();
    if (underContextPressure(context.tokensBefore, context.window)) return maintain(capture, context);
  };
}

function compaction(context: MaintenanceContext, plan: CompressionPlan): MaintenancePlan {
  return { kind: context.native ? "native" : "summary", keptFrom: plan.keptFrom, read: context.native ? plan.replace : plan.read };
}

/** Manual entry checks eligibility synchronously. A completed segment is never replayed on retry. */
export function planCompaction(services: MaintenanceServices, capture: Capture, initial = capture(), segment = false) {
  if (segment || oversized(initial, initial.native ? "native" : "summary"))
    return (signal: AbortSignal) => compactSegments(services, capture, initial, signal);
  const plan = initial.planCompression();
  return plan && ((signal: AbortSignal) => perform(services, signal, initial, compaction(initial, plan)));
}

async function compactSegments(services: MaintenanceServices, capture: Capture, context: MaintenanceContext, signal: AbortSignal) {
  do {
    signal.throwIfAborted();
    const capacity = context.window! - compressionReserve(context.window) - context.fixedTokens;
    if (capacity <= 0) throw new Error("The model window has no space for conversation groups after fixed input and the context reserve.");
    const plan = context.planCompression(capacity);
    if (!plan) throw new Error("Context maintenance cannot fit a complete conversation group and advance the checkpoint within the model window.");
    await perform(services, signal, context, compaction(context, plan));
    signal.throwIfAborted();
    context = capture();
  } while (underContextPressure(context.tokensBefore, context.window));
  return true;
}

async function perform(services: MaintenanceServices, signal: AbortSignal, context: MaintenanceContext, plan: MaintenancePlan) {
  const end = context.begin(plan.kind === "shake" ? "shake" : "compression");
  let completed = false, failure: ErrorDetails | undefined;
  try {
    let result;
    for (let retries = 0; ; retries++) {
      signal.throwIfAborted();
      if (plan.kind === "shake") plan.targets.clear();
      const request = await context.prepare(signal, plan);
      try {
        result = await generateMaintenance(services, signal, request, plan, context.measured);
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
        if (plan.kind === "shake" && error instanceof InvalidMaintenanceOutput) return false;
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
