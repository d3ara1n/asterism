import { APICallError, StreamProviderError, JSONParseError, TypeValidationError, InvalidResponseDataError } from "ai";
import { describeError, errorMessage } from "@asterism-app/sdk/contracts";
import { ZodError } from "zod";
import { ModelFailure } from "./contract.ts";

interface FailureEvidence {
  upstream?: boolean;
  httpStatus?: number;
  readFailure?: { error: unknown };
}

function* causes(error: unknown): Iterable<unknown> {
  const seen = new Set<unknown>();
  while (!seen.has(error)) {
    seen.add(error);
    yield error;
    if (!error || typeof error !== "object" || !("cause" in error)) return;
    error = error.cause;
  }
}

/** Upstream transport, provider, and response parsing failures are retryable; local processing failures are not. */
export function providerFailure(error: unknown, { upstream, httpStatus, readFailure }: FailureEvidence = {}): ModelFailure {
  if (error instanceof ModelFailure) return error;
  const parsing = error instanceof SyntaxError || error instanceof ZodError
    || JSONParseError.isInstance(error) || TypeValidationError.isInstance(error) || InvalidResponseDataError.isInstance(error);
  const providerError = APICallError.isInstance(error) || StreamProviderError.isInstance(error);
  const httpRejected = httpStatus !== undefined && httpStatus >= 400;
  const fromRead = readFailure !== undefined && Array.from(causes(error)).includes(readFailure.error);
  const remote = upstream || providerError || httpRejected || fromRead || (httpStatus !== undefined && parsing);
  // SDK parsing/validation messages embed received values and issue trees; retain them only in details.
  const message = parsing ? "Model response parsing failed."
    : errorMessage(error, remote ? "Provider request failed." : "Model processing failed.");
  return new ModelFailure(parsing ? "response_parsing" : remote ? "provider_error" : "processing_error",
    message, describeError(error), remote ? "model" : "software", remote);
}
