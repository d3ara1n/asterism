import { MessagingError, PluginApiError, type CallResult } from "@asterism-app/sdk/runtime";
import type { Json, MessagingMessage } from "@asterism-app/sdk/contracts";
import { ImageEncodingError } from "../shared/image-encoding.ts";

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/** A multi-message delivery stopped after the platform confirmed at least one message. */
export class PartialMessageDelivery extends Error {
  constructor(readonly first: MessagingMessage, message: string, cause: unknown) {
    super(message, { cause });
  }
}

/** Renderer calls and actions expose expected messaging failures through the plugin error transport. */
export async function messagingUiCall<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  try { return await work(); }
  catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof MessagingError)) throw error;
    const failure = new PluginApiError(error.code === "invalid_input" || error.code === "invalid_cursor" ? "invalid_argument" : "unavailable",
      error.message, error.code);
    failure.cause = error;
    throw failure;
  }
}

/** Preparation has not contacted the platform's message-delivery endpoint. Keep its original error classification. */
class UnsentMessageError extends MessagingError {
  constructor(cause: unknown) {
    super(cause instanceof MessagingError ? cause.code : "request_failed", message(cause), {
      cause, ...(cause instanceof MessagingError && cause.retryAfterMs !== undefined ? { retryAfterMs: cause.retryAfterMs } : {}),
    });
  }
}

export async function prepareSend<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  try { return await work(); }
  catch (error) {
    signal.throwIfAborted();
    throw definitelyNotSent(error) ? error : new UnsentMessageError(error);
  }
}

/**
 * Preparation failures are explicitly unsent. Other MessagingErrors describe refusals except request_failed without a
 * retry delay, which may have occurred after delivery. Rate-limit delays accompany refused requests.
 */
export function definitelyNotSent(error: unknown): boolean {
  return error instanceof UnsentMessageError ||
    error instanceof MessagingError && (error.code !== "request_failed" || error.retryAfterMs !== undefined);
}

/**
 * Report a messaging failure with its code and cause instead of the host's generic tool failure.
 * Reads fail; writes fail only when nothing was sent, and otherwise report an unknown outcome with the cause.
 */
export function messagingFailure(error: unknown, effect: "read" | "write", aborted: boolean): Extract<CallResult<never>, { kind: "cancelled" | "unknown" | "failed" }> {
  if (aborted) return { kind: "cancelled", message: "The messaging operation was cancelled." };
  if (effect === "write" && !definitelyNotSent(error))
    return { kind: "unknown", message: `The message may have been sent: ${message(error)}` };
  const code = error instanceof MessagingError || error instanceof ImageEncodingError ? error.code : "request_failed";
  return { kind: "failed", error: { code, message: message(error) } };
}

export async function messagingOutcome<T extends Json>(effect: "read" | "write", signal: AbortSignal, work: () => Promise<T>): Promise<CallResult<T>> {
  try {
    signal.throwIfAborted();
    return { kind: "succeeded", data: await work() };
  } catch (error) { return messagingFailure(error, effect, signal.aborted); }
}
