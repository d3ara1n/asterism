import { describeError, type ErrorDetails, type ModelResponse } from "@asterism-app/sdk/contracts";
import type { CheckpointContent } from "@asterism-app/builtin-api/contracts";
import { compressionReserve, underContextPressure, type CompressionPlan } from "./context-budget.ts";
import { parseShake } from "./context-shake.ts";
import { shakePrompt, summaryPrompt } from "./compression-prompt.ts";
import { generateMaintenance, type MaintenanceCompletion, type MaintenanceRequest, type MaintenanceServices } from "./maintenance-generation.ts";
import type { MaintenanceOperation } from "./feedback.ts";

type Result<Boundary> = { tokensBefore: number; model: string; completion: MaintenanceCompletion } & (
  | { type: "shake"; reasons: Record<string, string> }
  | { type: "compression"; keptFrom: Boundary; content: CheckpointContent }
);

/** The container supplies one captured projection and owns identities, legal boundaries and storage. */
export interface MaintenanceContext<Boundary> {
  tokensBefore: number;
  fixedTokens: number;
  window: number | null | undefined;
  native: boolean;
  reviewed: boolean;
  hasResults(): boolean;
  planCompression(capacity?: number): CompressionPlan<Boundary> | null;
  prepare(signal: AbortSignal, targets?: Set<string>, read?: number): MaintenanceRequest | Promise<MaintenanceRequest>;
  begin(operation: MaintenanceOperation): (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => void;
  measured?(completion: MaintenanceCompletion, response: ModelResponse | null): void;
  apply(result: Result<Boundary>): void;
}

type Capture<B> = () => MaintenanceContext<B>;
/** The activity already carries the failure and its diagnostics. Stop without reporting a second incident. */
export class MaintenanceFailure extends Error {}

function compactionPrompt(native: boolean) {
  return native ? null : summaryPrompt;
}

function oversized<B>(context: MaintenanceContext<B>, prompt: string | null) {
  return context.window != null && context.tokensBefore + Math.ceil((prompt?.length ?? 0) / 4) >= context.window;
}

export async function relieveContextPressure<B>(services: MaintenanceServices, signal: AbortSignal, capture: Capture<B>): Promise<void> {
  signal.throwIfAborted();
  let context = capture();
  if (!underContextPressure(context.tokensBefore, context.window)) return;
  if (!context.reviewed && context.hasResults()) {
    if (oversized(context, shakePrompt)) {
      await compactSegments(services, capture, context, signal);
      return;
    }
    if (!await perform(services, signal, context, null)) return;
    signal.throwIfAborted();
    context = capture();
    if (!underContextPressure(context.tokensBefore, context.window)) return;
  }
  await planCompaction(services, capture, context)?.(signal);
}

/** Manual entry checks eligibility synchronously. An oversized projection stays in the segment loop until healthy. */
export function planCompaction<B>(services: MaintenanceServices, capture: Capture<B>, initial = capture()) {
  if (oversized(initial, compactionPrompt(initial.native)))
    return (signal: AbortSignal) => compactSegments(services, capture, initial, signal);
  const plan = initial.planCompression();
  return plan && ((signal: AbortSignal) => perform(services, signal, initial, plan));
}

async function compactSegments<B>(services: MaintenanceServices, capture: Capture<B>, context: MaintenanceContext<B>, signal: AbortSignal) {
  do {
    signal.throwIfAborted();
    const capacity = context.window! - compressionReserve(context.window) - context.fixedTokens;
    const plan = context.planCompression(capacity);
    if (!plan) throw new Error("Context maintenance cannot fit a complete conversation group and advance the checkpoint within the model window.");
    await perform(services, signal, context, plan, true);
    signal.throwIfAborted();
    context = capture();
  } while (underContextPressure(context.tokensBefore, context.window));
  return true;
}

async function perform<B>(services: MaintenanceServices, signal: AbortSignal, context: MaintenanceContext<B>,
  plan: CompressionPlan<B> | null, segmented = false): Promise<boolean> {
  const end = context.begin(plan ? "compression" : "shake");
  let completed = false, failure: ErrorDetails | undefined;
  try {
    signal.throwIfAborted();
    const targets = plan ? undefined : new Set<string>();
    const read = plan && context.native ? plan.replace : plan?.read;
    const generated = await generateMaintenance(services, signal, () => context.prepare(signal, targets, read),
      plan ? compactionPrompt(context.native) : shakePrompt);
    if (!generated.ok) {
      failure = generated.error;
      if (segmented || (context.native && plan) || failure.code === "native_compaction_failed")
        throw new MaintenanceFailure(failure.message);
      return false;
    }
    const { text, native, model, completion, response } = generated.value;
    context.measured?.(completion, response);
    const metadata = { tokensBefore: context.tokensBefore, model, completion };
    if (!plan) {
      let reasons: Record<string, string>;
      try { reasons = parseShake(text, targets!); }
      catch (error) { failure = describeError(error); return false; }
      context.apply({ ...metadata, type: "shake", reasons });
    } else {
      context.apply({ ...metadata, type: "compression", keptFrom: plan.keptFrom, content: native ?? { kind: "summary", text } });
    }
    completed = true;
    return true;
  } finally {
    end(completed ? "completed" : signal.aborted ? "cancelled" : "failed", failure);
  }
}
