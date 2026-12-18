import type { ErrorDetails, NativeCheckpoint } from "@asterism-app/sdk/contracts";
import type { AssistantModelMessage, TextStreamPart, ToolSet } from "ai";
import { ModelFailure, nonRetryableFinishReasons, type ModelEvent } from "./contract.ts";

export interface NativeCompaction {
  replay(checkpoint: NativeCheckpoint): AssistantModelMessage;
  rejectsCheckpoint?(error: unknown): boolean;
  decoder(): {
    observe(part: TextStreamPart<ToolSet>): void;
    finish(event: Extract<ModelEvent, { type: "finish" }>): NativeCheckpoint;
  };
}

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
