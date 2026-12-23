import { withValues, type ErrorDetails, type UiText } from "@asterism-app/sdk/contracts";
import { conversationMessages as messages } from "../messages/conversation.ts";

const providerExplanations = new Map([
  [401, messages.authenticationFailed],
  [403, messages.requestForbidden],
  [413, messages.requestTooLarge],
  [429, messages.requestLimited],
  [503, messages.serviceUnavailable],
]);

/** Live and recorded incidents share the same failure codes. Provider text is evidence, not a classifier. */
export function incidentMessage({ code, message, details }: { code: string; message: string; details?: ErrorDetails }): UiText {
  switch (code) {
    case "websocket_transport": return messages.websocketFailed;
    case "native_compaction_failed": return messages.nativeCompactionFailed;
    case "model_unavailable": return messages.modelUnavailable;
    case "credential_unavailable":
    case "missing_credential": return messages.credentialUnavailable;
    case "content_unavailable": return messages.contentUnavailable;
    case "response_parsing": return messages.responseParsingFailed;
    case "unsupported_content": return messages.unsupportedResponse;
    case "interrupted": return messages.responseInterrupted;
    case "incomplete": return messages.responseIncomplete;
    case "empty_response": return messages.emptyResponse;
    case "invalid_tool_input": return messages.invalidToolInput;
    case "event_delivery": return messages.deliveryFailed;
    case "provider_error": {
      // A protocol can report a failure inside a successful HTTP stream.
      const status = details?.statusCode ?? details?.httpStatus;
      const explanation = status !== undefined && providerExplanations.get(status);
      return explanation ? withValues(explanation, { message }) : message;
    }
    default: return message;
  }
}

/** Source field of a text block shown in the error details view. */
export type ErrorTextKind = "message" | "body" | "stream" | "event" | "data" | "stack";
export interface ErrorText {
  kind: ErrorTextKind;
  /** Display text: JSON is re-indented, anything else stays verbatim. */
  text: string;
  language: "json" | "text";
}
/** The service's own explanation found in a received JSON payload. */
export interface UpstreamError {
  message: string;
  code?: string;
}
export interface ErrorView {
  name?: string;
  /** The most direct explanation: the upstream message when one was found, otherwise the error's own plain message. */
  summary?: string;
  /** The error's own message when the summary shows a different upstream message. */
  message?: string;
  upstream?: UpstreamError;
  code?: string;
  /** Kept only when it differs from the received HTTP status shown in the dialog header. */
  statusCode?: number;
  texts: ErrorText[];
  headers: [string, string][];
  causes: ErrorView[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function parseJson(text: string): object | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined;
  try {
    const value: unknown = JSON.parse(trimmed);
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Server-sent event text carries JSON after each data field; the first parsable payload stands for the stream. */
function parseEventData(text: string): object | undefined {
  for (const line of text.split(/\r?\n/u)) {
    const match = /^data:\s?(.*)$/u.exec(line);
    const value = match ? parseJson(match[1]!) : undefined;
    if (value) return value;
  }
  return undefined;
}

function formatText(kind: ErrorTextKind, raw: string): ErrorText {
  const value = parseJson(raw);
  return value ? { kind, text: JSON.stringify(value, null, 2), language: "json" } : { kind, text: raw, language: "text" };
}

/** Keys that carry a human-readable explanation in common API error payloads, in order of preference. */
const messageKeys = ["message", "error_message", "errorMessage", "msg", "detail", "error_description", "description"] as const;
const codeKeys = ["code", "type", "status"] as const;

function nonBlank(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function codeOf(record: Record<string, unknown>): string | undefined {
  for (const key of codeKeys) {
    const value = record[key];
    if (typeof value === "number") return String(value);
    const text = nonBlank(value);
    if (text) return text;
  }
  return undefined;
}
function withCode(message: string, code: string | undefined): UpstreamError {
  return code === undefined ? { message } : { message, code };
}

/**
 * Find the explanation an API placed in its error payload. Most services nest it under an error field (an object or a string)
 * or put a message at the top level; arrays and errors lists contribute their first entry. Unrecognized shapes yield nothing.
 */
export function upstreamError(value: unknown, depth = 0): UpstreamError | undefined {
  if (depth > 4) return undefined;
  if (Array.isArray(value)) return upstreamError(value[0], depth + 1);
  if (!isRecord(value)) return undefined;
  const direct = nonBlank(value.error);
  if (direct) return withCode(direct, codeOf(value));
  const inner = upstreamError(value.error, depth + 1);
  if (inner) return inner;
  for (const key of messageKeys) {
    const message = nonBlank(value[key]);
    if (message) return withCode(message, codeOf(value));
  }
  return Array.isArray(value.errors) ? upstreamError(value.errors, depth + 1) : undefined;
}

/** Organize recorded error fields for reading. Copying still uses the recorded details unchanged. */
export function errorView(details: ErrorDetails): ErrorView {
  const own = nonBlank(details.message);
  const ownPayload = own === undefined ? undefined : parseJson(own);
  const texts: ErrorText[] = [];
  if (ownPayload) texts.push(formatText("message", details.message));
  if (details.responseBody !== undefined) texts.push(formatText("body", details.responseBody));
  if (details.rawEvent !== undefined) texts.push(formatText("event", details.rawEvent));
  if (details.rawResponse !== undefined) texts.push(formatText("stream", details.rawResponse));
  if (details.data !== undefined) texts.push(formatText("data", details.data));
  if (details.stack !== undefined) texts.push({ kind: "stack", text: details.stack, language: "text" });

  const payloads = [details.responseBody, details.rawEvent, details.rawResponse]
    .map(text => text === undefined ? undefined : parseJson(text) ?? parseEventData(text));
  const upstream = [...payloads, ownPayload]
    .reduce<UpstreamError | undefined>((found, payload) => found ?? upstreamError(payload), undefined);

  const view: ErrorView = {
    texts,
    headers: Object.entries(details.responseHeaders ?? {}),
    causes: (details.causes ?? []).map(errorView),
  };
  const plain = ownPayload ? undefined : own;
  if (upstream) view.upstream = upstream;
  if (upstream && upstream.message !== plain) {
    view.summary = upstream.message;
    if (plain) view.message = plain;
  } else if (plain) view.summary = plain;
  if (details.name !== undefined) view.name = details.name;
  if (details.code !== undefined) view.code = String(details.code);
  if (details.statusCode !== undefined && details.statusCode !== details.httpStatus) view.statusCode = details.statusCode;
  return view;
}
