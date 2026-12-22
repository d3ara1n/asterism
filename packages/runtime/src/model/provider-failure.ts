import { describeError, errorMessage, type ErrorDetails } from "@asterism-app/sdk/contracts";
import { ModelFailure } from "./contract.ts";
import { compactionFailure } from "./compaction.ts";
import type { EncodedRequest } from "./provider.ts";

export function rejectedRequest({ protocol, request }: EncodedRequest, payload: unknown, details: Omit<ErrorDetails, "message">) {
  const error = payload && typeof payload === "object" && "error" in payload ? payload.error : payload;
  const message = errorMessage(error, errorMessage(payload, "Provider request failed."));
  const evidence: ErrorDetails = { ...details, message };
  if (error && typeof error === "object") {
    if ("code" in error && (typeof error.code === "string" || typeof error.code === "number")) evidence.code = error.code;
    if (details.rawEvent && "type" in error && typeof error.type === "string")
      evidence.statusCode = protocol.streamErrorStatus?.(error.type);
  }
  if (request.checkpoint && protocol.compaction?.rejectsCheckpoint?.(payload))
    return compactionFailure("The provider rejected the native checkpoint.", evidence);
  return new ModelFailure("provider_error", message, evidence, "model");
}

export function transportFailure(error: unknown) {
  if (error instanceof ModelFailure) return error;
  return new ModelFailure("provider_error", errorMessage(error, "Provider request failed."), describeError(error), "model");
}
