import { describeError, errorMessage, type ErrorDetails, type ModelCredential } from "@asterism-app/sdk/contracts";
import { ModelFailure } from "./contract.ts";
import { compactionFailure } from "./compaction.ts";
import type { EncodedRequest } from "./provider.ts";

export function rejectedRequest({ protocol, request }: EncodedRequest, payload: unknown, details?: Omit<ErrorDetails, "message">) {
  const error = payload && typeof payload === "object" && "error" in payload ? payload.error : payload;
  const message = errorMessage(error, errorMessage(payload, "Provider request failed."));
  const evidence: ErrorDetails = { ...details, message };
  if (error && typeof error === "object") {
    if ("code" in error && (typeof error.code === "string" || typeof error.code === "number")) evidence.code = error.code;
    if (!details && "type" in error && typeof error.type === "string") {
      const statusCode = protocol.streamErrorStatus?.(error.type);
      if (statusCode !== undefined) evidence.statusCode = statusCode;
    }
  }
  if (request.checkpoint && protocol.compaction?.rejectsCheckpoint?.(payload))
    return compactionFailure("The provider rejected the native checkpoint.", evidence);
  return new ModelFailure("provider_error", message, evidence, "model");
}

export function transportFailure(error: unknown) {
  if (error instanceof ModelFailure) return error;
  return new ModelFailure("provider_error", errorMessage(error, "Provider request failed."), describeError(error), "model");
}

/** Only the credential actually used by this request is known at this boundary.
 * Raw provider diagnostics can contain the JSON string representation of the same value. */
export function providerDiagnostics(credential: ModelCredential) {
  const secret = credential.kind === "none" ? "" : credential.kind === "oauth" ? credential.accessToken : credential.key;
  const text = (value: string) => secret ? value.replaceAll(secret, "****") : value;
  // Match decoded JSON strings, not their quotes or separators. Leave unrelated wire text byte-for-byte intact.
  const payload = (raw: string): string => {
    if (!secret || (!raw.includes("\\") && !secret.includes('"'))) return text(raw);
    // Plain messages and incomplete wire fragments may contain quotes that are not JSON delimiters.
    try { JSON.parse(raw); }
    catch { return text(raw); }
    return raw.replace(/"(?:[^"\\]|\\.)*"/gu, token => {
      const value: string = JSON.parse(token);
      return value.includes(secret) ? JSON.stringify(text(value)) : token;
    });
  };
  const stream = (value: string) => /^data:/mu.test(value)
    ? value.replace(/^(data: ?)?(.*)$/gmu, (_, prefix = "", body: string) => prefix + payload(body))
    : payload(value);
  const headers = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([name, value]) => [text(name), text(value)]));
  function details(source: ErrorDetails): ErrorDetails {
    const clean = { ...source };
    for (const [key, value] of Object.entries(source)) {
      if (typeof value !== "string") continue;
      const mask = key === "rawResponse" ? stream : payload;
      Object.assign(clean, { [key]: mask(value) });
    }
    if (source.responseHeaders) clean.responseHeaders = headers(source.responseHeaders);
    if (source.causes) clean.causes = source.causes.map(details);
    return clean;
  }
  return {
    text, headers,
    failure(error: ModelFailure, evidence: ErrorDetails) {
      // Do not carry the original exception, its stack or any unprocessed causes across the boundary.
      return new ModelFailure(error.code, payload(error.message), details(evidence), error.origin, error.retryable);
    },
  };
}
