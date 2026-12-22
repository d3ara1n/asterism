import type { ErrorDetails } from "@asterism-app/sdk/contracts";
import { ModelFailure, nonRetryableFinishReasons, type ModelEvent } from "./contract.ts";

export function compactionFailure(reason: string, details?: ErrorDetails): ModelFailure {
  return new ModelFailure("native_compaction_failed", `${reason} Switch context compaction to Summary and try again.`, details, "model", false);
}

/** A generation limit or refusal is a terminal model outcome. It says nothing about checkpoint validity. */
export function invalidCompactionOutput(message: string, finish: Extract<ModelEvent, { type: "finish" }>): ModelFailure {
  const reason = finish.rawFinishReason ?? finish.reason;
  if (nonRetryableFinishReasons.has(finish.reason))
    return new ModelFailure("incomplete", `Native compaction ended with finish reason "${reason}".`, undefined, "model", false);
  return new ModelFailure("native_compaction_failed", `${message} Finish reason: ${reason}.`, undefined, "model");
}
