import { describeError, type ErrorDetails } from "@asterism-app/sdk/contracts";
import { createHash } from "node:crypto";
import { getGlobalDispatcher, WebSocket } from "undici";
import { ModelFailure, type ModelInput } from "../contract.ts";
import type { RequestTimer } from "../request-timing.ts";
import { requestObject } from "../request-encoding.ts";
import { responsesCreate, type ResponsesPrefix } from "./responses-continuation.ts";

const idleMs = 60_000;
const cooldownMs = 5 * 60_000;
const connectMs = 10_000;
const encoder = new TextEncoder();

interface Idle {
  socket: WebSocket;
  prefix?: ResponsesPrefix;
  timer: NodeJS.Timeout;
}

/** Undici's WebSocket error event does not expose rejected upgrades. Observe the
 * HTTP status at the application's dispatcher to distinguish auth/quota from a broken route. */
function connect(url: URL, headers: Headers, rejected: (details: ErrorDetails) => void) {
  const dispatcher = getGlobalDispatcher().compose(dispatch => (options, handler) => {
    const start = handler.onResponseStart;
    handler.onResponseStart = (...args) => {
      if (args[1] >= 200) rejected(describeError({ message: `Handshake returned HTTP ${args[1]}.`,
        httpStatus: args[1], responseHeaders: args[2] }));
      start?.apply(handler, args);
    };
    return dispatch(options, handler);
  });
  return new WebSocket(url, { dispatcher, headers: Object.fromEntries(headers) });
}

/** One runtime owns these disposable connections. Only idle sockets are available for checkout. */
export class ResponsesSockets {
  private readonly idle = new Map<string, Idle>();
  private readonly active = new Set<WebSocket>();
  private readonly cooldown = new Map<string, number>();

  close() {
    for (const { socket, timer } of this.idle.values()) { clearTimeout(timer); socket.close(); }
    this.idle.clear();
    for (const socket of this.active) socket.close();
    this.cooldown.clear();
  }

  private take(key: string) {
    const entry = this.idle.get(key);
    if (!entry) return;
    this.idle.delete(key);
    clearTimeout(entry.timer);
    entry.socket.onclose = entry.socket.onerror = null;
    if (entry.socket.readyState === WebSocket.OPEN) return entry;
  }

  private release(key: string, socket: WebSocket, prefix?: ResponsesPrefix) {
    this.take(key)?.socket.close();
    const forget = () => {
      if (this.idle.get(key)?.socket === socket) {
        this.take(key);
        socket.close();
      }
    };
    socket.onclose = socket.onerror = forget;
    const timer = setTimeout(forget, idleMs).unref();
    this.idle.set(key, { socket, prefix, timer });
  }

  /** The SDK fetch hook sees the final request, including all compatibility and identity fields.
   * Reframe JSON messages as SSE for its existing decoder; this is not an HTTP response from the provider. */
  stream(input: ModelInput, target: Parameters<typeof fetch>[0], init: RequestInit | undefined, signal: AbortSignal,
    timing: RequestTimer): ReadableStream<Uint8Array> | undefined {
    signal.throwIfAborted();
    const { provider, model } = input.settings;
    const url = new URL(target instanceof Request ? target.url : target);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const headers = new Headers(init?.headers);
    headers.delete("content-type");
    headers.delete("content-length");
    const route = JSON.stringify([provider.id, url.href, provider.auth, provider.oauthProvider,
      createHash("sha256").update(headers.get("authorization") ?? "").digest("hex")]);
    const until = this.cooldown.get(route);
    if (until !== undefined && performance.now() < until) {
      timing.transport = "http-fallback";
      return;
    }
    this.cooldown.delete(route);
    if (typeof init?.body !== "string") throw new ModelFailure("protocol_encoding", "Responses requires a JSON request body.");
    const body = requestObject(JSON.parse(init.body));
    const key = input.conversationId && JSON.stringify([route, model.modelId, input.conversationId,
      createHash("sha256").update(JSON.stringify([...headers])).digest("hex")]);
    const idle = key ? this.take(key) : undefined;
    let plan;
    try { plan = responsesCreate(body, idle?.prefix); }
    catch (error) { idle?.socket.close(); throw error; }
    timing.transport = "previous_response_id" in plan.event ? "websocket-incremental" : "websocket";
    const payload = JSON.stringify(plan.event);
    let handshake: ErrorDetails | undefined;
    const socket = idle?.socket ?? connect(url, headers, details => { handshake = details; });
    this.active.add(socket);
    let timeout: NodeJS.Timeout | undefined;
    let cancel: () => void;
    return new ReadableStream({
      start: controller => {
        const finish = (error?: unknown, completed?: unknown) => {
          if (!this.active.delete(socket)) return;
          clearTimeout(timeout);
          signal.removeEventListener("abort", abort);
          socket.onmessage = socket.onopen = socket.onerror = socket.onclose = null;
          if (!error && completed && key && socket.readyState === WebSocket.OPEN)
            this.release(key, socket, plan.prefix(completed));
          else socket.close();
          if (error) controller.error(error);
          else controller.close();
        };
        const abort = () => finish(signal.reason);
        cancel = () => finish(new Error("Responses stream cancelled."));
        const failed = (message: string) => {
          if (!this.active.has(socket)) return;
          if (signal.aborted) return abort();
          const status = handshake?.httpStatus;
          const rejected = status === 401 || status === 403 || status === 429;
          if (!rejected) this.cooldown.set(route, performance.now() + cooldownMs);
          const reason = handshake?.message ?? message;
          finish(new ModelFailure(rejected ? "provider_error" : "websocket_transport",
            `Responses WebSocket: ${reason}${rejected ? "" : " Using HTTP for subsequent requests for five minutes."}`,
            handshake, "model"));
        };
        const send = () => {
          clearTimeout(timeout);
          try { socket.send(payload); }
          catch (error) { failed(String(error)); }
        };
        socket.onerror = event => failed(event.message || "Connection failed.");
        socket.onclose = event => failed(`Connection closed before completion (${event.code}).`);
        socket.onmessage = event => {
          let value;
          try { value = requestObject(JSON.parse(String(event.data))); }
          catch { finish(new ModelFailure("response_parsing", "Invalid Responses WebSocket event.", undefined, "model")); return; }
          // A WS message can be pretty-printed. SSE requires each JSON event on one data line.
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(value)}\n\n`));
          if (value.type === "response.completed") finish(undefined, value.response);
          else if (value.type === "error" || value.type === "response.failed" || value.type === "response.incomplete") finish();
        };
        if (signal.aborted) return abort();
        signal.addEventListener("abort", abort, { once: true });
        if (idle) send();
        else {
          socket.onopen = send;
          timeout = setTimeout(() => failed("Connection timed out."), connectMs).unref();
        }
      },
      cancel: () => cancel(),
    });
  }
}
