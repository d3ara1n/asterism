import { describe, expect, it } from "vitest";
import { conversationMessages } from "../messages/conversation.ts";
import { errorView, incidentMessage, upstreamError } from "./error-presentation.ts";

describe("conversation incidents", () => {
  it("uses an in-stream failure status even on HTTP success and preserves the provider's explanation", () => {
    const message = "Limit reached for {account}.";
    const result = incidentMessage({ code: "provider_error", message, details: { message, httpStatus: 200, statusCode: 429 } });
    expect(result).toMatchObject({ id: conversationMessages.requestLimited.id, values: { message } });
  });

  it("does not infer a status from diagnostic text or an arbitrary upstream code", () => {
    const message = "HTTP 401: authentication failed";
    expect(incidentMessage({ code: "provider_error", message, details: { message, code: 401 } })).toBe(message);
  });

  it("uses the handshake status for a provider rejection but keeps transport-specific recovery for a failed connection", () => {
    const message = "Handshake failed";
    const rejection = incidentMessage({ code: "provider_error", message, details: { message, httpStatus: 403 } });
    expect(rejection).toMatchObject({ id: conversationMessages.requestForbidden.id, values: { message } });
    const failure = incidentMessage({ code: "websocket_transport", message, details: { message, httpStatus: 503 } });
    expect(failure).toEqual(conversationMessages.websocketFailed);
  });
});

describe("upstream error extraction", () => {
  it("reads the explanation from common payload shapes", () => {
    expect(upstreamError({ error: { message: "Invalid key", type: "invalid_request_error" } }))
      .toEqual({ message: "Invalid key", code: "invalid_request_error" });
    expect(upstreamError({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }))
      .toEqual({ message: "Overloaded", code: "overloaded_error" });
    expect(upstreamError({ type: "error", code: "server_error", message: "Overloaded" }))
      .toEqual({ message: "Overloaded", code: "server_error" });
    expect(upstreamError({ error: "model not found", code: 404 })).toEqual({ message: "model not found", code: "404" });
    expect(upstreamError({ detail: "Not authenticated" })).toEqual({ message: "Not authenticated" });
    expect(upstreamError([{ error: { code: 429, message: "Quota exceeded", status: "RESOURCE_EXHAUSTED" } }]))
      .toEqual({ message: "Quota exceeded", code: "429" });
    expect(upstreamError({ errors: [{ msg: "bad field" }] })).toEqual({ message: "bad field" });
  });

  it("yields nothing for payloads without a textual explanation", () => {
    expect(upstreamError({ error: { code: 500 } })).toBeUndefined();
    expect(upstreamError({ choices: [] })).toBeUndefined();
    expect(upstreamError("plain")).toBeUndefined();
  });
});

describe("error view", () => {
  it("leads with the upstream message and keeps a differing own message as a fact", () => {
    const view = errorView({ message: "Bad Request", httpStatus: 400, statusCode: 400,
      responseBody: '{"error":{"message":"max_tokens too large","type":"invalid_request_error"}}' });
    expect(view.summary).toBe("max_tokens too large");
    expect(view.message).toBe("Bad Request");
    expect(view.statusCode).toBeUndefined();
    expect(view.texts).toEqual([{ kind: "body", language: "json",
      text: JSON.stringify({ error: { message: "max_tokens too large", type: "invalid_request_error" } }, null, 2) }]);
  });

  it("does not repeat an own message that already equals the upstream message", () => {
    const view = errorView({ message: "Overloaded", responseBody: '{"error":{"message":"Overloaded"}}' });
    expect(view.summary).toBe("Overloaded");
    expect(view.message).toBeUndefined();
  });

  it("finds the explanation in server-sent event text and keeps non-JSON text verbatim", () => {
    const raw = 'event: error\ndata: {"type":"error","error":{"message":"stream broke"}}\n\n';
    const view = errorView({ message: "", rawResponse: raw, statusCode: 529, httpStatus: 200 });
    expect(view.summary).toBe("stream broke");
    expect(view.texts).toEqual([{ kind: "stream", text: raw, language: "text" }]);
    expect(view.statusCode).toBe(529);
  });

  it("moves a serialized JSON message into a formatted block instead of the summary", () => {
    const view = errorView({ message: '{"code":"E1"}' });
    expect(view.summary).toBeUndefined();
    expect(view.texts[0]).toMatchObject({ kind: "message", language: "json" });
  });
});
