import { describeError, type ErrorDetails, type ModelResponse } from "@asterism-app/sdk/contracts";
import { underContextPressure } from "./context-budget.ts";
import { parseShake } from "./context-shake.ts";
import { shakePrompt, summaryPrompt } from "./compression-prompt.ts";
import { generateMaintenanceText, type MaintenanceCompletion, type MaintenanceRequest, type MaintenanceServices } from "./maintenance-generation.ts";

import type { MaintenanceOperation } from "./feedback.ts";
type Result<Boundary> = { tokensBefore: number; model: string; completion: MaintenanceCompletion } & (
  | { type: "shake"; reasons: Record<string, string> }
  | { type: "compression"; keptFrom: Boundary; summary: string }
);

/** One captured request environment. The container owns identities, legal retention boundaries and storage. */
export interface MaintenanceContext<Boundary> {
  tokensBefore: number;
  window: number | null | undefined;
  reviewed: boolean;
  hasResults(): boolean;
  planCompression(): { keptFrom: Boundary } | null;
  prepare(signal: AbortSignal, targets?: Set<string>): MaintenanceRequest | Promise<MaintenanceRequest>;
  begin(operation: MaintenanceOperation): (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => void;
  measured?(completion: MaintenanceCompletion, response: ModelResponse | null): void;
  apply(result: Result<Boundary>): void;
}

export async function relieveContextPressure<B>(services: MaintenanceServices, signal: AbortSignal,
  capture: () => MaintenanceContext<B>): Promise<void> {
  signal.throwIfAborted();
  let context = capture();
  if (!underContextPressure(context.tokensBefore, context.window)) return;
  if (!context.reviewed && context.hasResults()) {
    if (!await perform(services, signal, context, { type: "shake" })) return;
    signal.throwIfAborted();
    context = capture();
    if (!underContextPressure(context.tokensBefore, context.window)) return;
  }
  await planCompaction(services, context)?.(signal);
}

/** Manual entry checks eligibility synchronously, without starting a task for an empty prefix. */
export function planCompaction<B>(services: MaintenanceServices, context: MaintenanceContext<B>) {
  const plan = context.planCompression();
  return plan && ((signal: AbortSignal) => perform(services, signal, context, { type: "compression", ...plan }));
}

async function perform<B>(services: MaintenanceServices, signal: AbortSignal, context: MaintenanceContext<B>,
  plan: { type: "shake" } | { type: "compression"; keptFrom: B }): Promise<boolean> {
  const end = context.begin(plan.type);
  let completed = false, failure: ErrorDetails | undefined;
  try {
    signal.throwIfAborted();
    const targets = plan.type === "shake" ? new Set<string>() : undefined;
    const generated = await generateMaintenanceText(services, signal, () => context.prepare(signal, targets),
      targets ? shakePrompt : summaryPrompt);
    if (!generated.ok) { failure = generated.error; return false; }
    const { text, model, completion, response } = generated.value;
    context.measured?.(completion, response);
    const metadata = { tokensBefore: context.tokensBefore, model, completion };
    // Generation or selection errors leave the input intact. Storage errors propagate to the owner.
    if (plan.type === "shake") {
      let reasons: Record<string, string>;
      try { reasons = parseShake(text, targets!); }
      catch (error) { failure = describeError(error); return false; }
      context.apply({ ...metadata, type: "shake", reasons });
    } else {
      context.apply({ ...metadata, ...plan, summary: text });
    }
    completed = true;
    return true;
  } finally {
    end(completed ? "completed" : signal.aborted ? "cancelled" : "failed", failure);
  }
}
