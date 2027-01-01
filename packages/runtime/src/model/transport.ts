import { createParser } from "eventsource-parser";
import { describeError, type ModelResponse } from "@asterism-app/sdk/contracts";
import type { EncodedRequest } from "./provider.ts";
import { ModelFailure } from "./contract.ts";
import { rejectedRequest, transportFailure } from "./provider-failure.ts";
import { invalidResponse, record } from "./protocols/stream.ts";
import type { Body } from "./request-encoding.ts";

export interface StreamDiagnostics {
  /** Only retained until the first model block for diagnostics on early failure. */
  prefix?: string;
}

export function parseObject(data: string): Body {
  try { return record(JSON.parse(data)); }
  catch (error) {
    if (error instanceof SyntaxError) invalidResponse(error.message);
    throw error;
  }
}

export async function post(request: EncodedRequest, transport: typeof fetch, signal: AbortSignal, receipt: { response?: ModelResponse | null }) {
  const { url, headers, body, request: { settings: { provider, model } } } = request;
  const options = { method: "POST", headers, body: JSON.stringify(body), signal, redirect: "error" } as const;
  let response: Response;
  try { response = await transport(url, options); }
  catch (error) { throw transportFailure(error); }
  const responseHeaders = request.diagnostics.headers(
    describeError({ message: "", responseHeaders: Object.fromEntries(response.headers) }).responseHeaders!);
  receipt.response = {
    connection: { id: provider.id }, endpoint: provider.baseUrl, model: model.modelId,
    status: response.status, receivedAt: Date.now(), headers: responseHeaders,
  };
  if (!response.ok) {
    const responseBody = await response.text().catch(error => { throw transportFailure(error); });
    let payload: unknown;
    try { payload = JSON.parse(responseBody); } catch { /* Keep non-JSON bodies out of the failure summary. */ }
    throw rejectedRequest(request, payload, { statusCode: response.status, httpStatus: response.status, responseHeaders, responseBody });
  }
  return response;
}

export async function readJson(response: Response, diagnostics: StreamDiagnostics): Promise<Body> {
  diagnostics.prefix = await response.text().catch(error => { throw transportFailure(error); });
  const body = parseObject(diagnostics.prefix);
  diagnostics.prefix = undefined;
  return body;
}

/** Both streaming transports deliver complete JSON events directly to the invocation's decoder. */
export function acceptEvent(data: string, accept: (value: Body) => void): Body {
  try {
    const event = parseObject(data);
    accept(event);
    return event;
  } catch (error) {
    if (error instanceof ModelFailure) {
      error.details ??= { message: error.message };
      error.details.rawEvent = data;
    }
    throw error;
  }
}

/** Frame SSE without requiring event names. The protocol, not [DONE] or EOF, determines success. */
export async function readEvents(response: Response, receipt: StreamDiagnostics, accept: (value: Body, eventName?: string) => void) {
  if (!response.body) invalidResponse("The provider returned no event stream.");
  let done = false, received = false;
  const parser = createParser({
    onEvent({ event, data }) {
      if (done || event === "ping" || !data) return;
      if (data === "[DONE]") { done = true; return; }
      received = true;
      acceptEvent(data, value => accept(value, event));
    },
  });
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  try {
    while (!done) {
      const chunk = await reader.read().catch(error => { throw transportFailure(new Error("Provider stream read failed.", { cause: error })); });
      const text = decoder.decode(chunk.value, { stream: !chunk.done });
      if (receipt.prefix !== undefined) receipt.prefix += text;
      parser.feed(text);
      if (chunk.done) break;
    }
    if (!received && receipt.prefix?.trim()) invalidResponse("Expected server-sent events.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
