import type { ErrorDetails, NativeCheckpoint } from "@asterism-app/sdk/contracts";
import type { AssistantModelMessage, TextStreamPart, ToolSet } from "ai";
import { ModelFailure, type ModelEvent } from "./contract.ts";

export interface NativeCompaction {
  replay(checkpoint: NativeCheckpoint): AssistantModelMessage;
  decoder(): {
    observe(part: TextStreamPart<ToolSet>): void;
    finish(event: Extract<ModelEvent, { type: "finish" }>): NativeCheckpoint;
  };
}

export function compactionFailure(reason: string, details?: ErrorDetails): ModelFailure {
  return new ModelFailure("native_compaction_failed", `${reason} Switch context compaction to Summary and try again.`, details, "model", false);
}

/** A request may also carry ordinary reasoning, files and tools. Only attribute a rejection to the checkpoint with provider evidence. */
export function compactionRejected(details: ErrorDetails, checkpoint?: NativeCheckpoint): boolean {
  const evidence = [details.message, details.code, details.responseBody, details.rawEvent, details.data];
  if (evidence.some(value => typeof value === "string" && /\bcompaction\b|compaction_|_compaction|compact-2026-09-04/i.test(value))) return true;
  if (checkpoint?.protocol === "openai-responses" && evidence.some(value => typeof value === "string"
    && /invalid_encrypted_content|input\[0\]\.encrypted_content/i.test(value))) return true;
  if (checkpoint?.protocol === "anthropic" && evidence.some(value => typeof value === "string"
    && /messages(?:\.0|\[0\])\.content(?:\.0|\[0\])\.signature/i.test(value))) return true;
  return !!details.causes?.some(cause => compactionRejected(cause, checkpoint));
}
