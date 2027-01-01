import { describeError, errorMessage, type ModelCredential } from "@asterism-app/sdk/contracts";
import type { ModelSettings } from "../shared/model.ts";
import { ModelFailure, normalFinish, type ModelAdapter, type ModelEvent, type ModelInput, type ModelReceipt, type Finish, type ModelValidationInput, type PreparedModel } from "./contract.ts";
import { encodeRequest, validateRequest, type EncodedRequest } from "./provider.ts";
import { rejectedRequest } from "./provider-failure.ts";
import { languageModelProtocol } from "./protocols/index.ts";
import type { StreamSink } from "./protocols/contract.ts";
import { ResponsesSockets } from "./protocols/responses-websocket.ts";
import { invalidResponse } from "./protocols/stream.ts";
import type { Body } from "./request-encoding.ts";
import { RequestTimer } from "./request-timing.ts";
import { post, readEvents, readJson, type StreamDiagnostics } from "./transport.ts";

/** One invocation owns its receiver. Measure on arrival, independently of progress publication. */
async function receive(encoded: EncodedRequest, transport: typeof fetch, sockets: ResponsesSockets,
  signal: AbortSignal, received: ModelReceipt, publish: (event: ModelEvent) => void) {
  const { request, protocol, url, headers, body } = encoded;
  const timing = new RequestTimer();
  const diagnostics: StreamDiagnostics = { prefix: "" };
  const finishEvent = (): Finish => ({ ...received, type: "finish", reason: received.reason ?? "interrupted" });
  let invalidTool: string | undefined;
  const sink: StreamSink = {
    received,
    identify(id) { received.responseId = encoded.diagnostics.text(id); },
    invalidTool(message) { invalidTool ??= message; },
    sample: (kind, text) => timing.output(kind, text),
    emit(event) {
      if (received.reason !== undefined) invalidResponse("Received content after the terminal event.");
      diagnostics.prefix = undefined;
      if (!request.compact) publish(event);
    },
    finish(reason, rawFinishReason) {
      if (received.reason !== undefined) invalidResponse("Received multiple terminal events.");
      received.reason = reason;
      received.rawFinishReason = rawFinishReason === undefined ? undefined : encoded.diagnostics.text(rawFinishReason);
      received.timing = timing.end(reason === "error" || reason === "interrupted" ? "failed" : "completed");
    },
  };
  try {
    signal.throwIfAborted();
    const decoder = protocol.decoder(request, sink);
    const accept = (event: Body, eventName?: string) => {
      if (eventName === "error" || event.type === "error" || event.error != null)
        throw rejectedRequest(encoded, event);
      decoder.accept(event);
    };
    const websocket = request.stream && protocol.id === "openai-responses" && request.settings.provider.transport === "websocket-preferred"
      ? sockets.stream(request, url, headers, body, signal, timing, accept) : undefined;
    if (websocket) {
      await websocket;
    } else {
      const response = await post(encoded, transport, signal, received);
      if (request.stream) await readEvents(response, diagnostics, accept);
      else accept(await readJson(response, diagnostics));
    }
    signal.throwIfAborted();
    received.timing ??= timing.end("failed");
    const finish = finishEvent();
    if (invalidTool && normalFinish(finish.reason))
      throw new ModelFailure("invalid_tool_input", invalidTool, undefined, "model");
    if (request.compact) {
      if (!decoder.checkpoint) throw new ModelFailure("protocol", "No decoder for native compaction.");
      publish({ type: "compaction", checkpoint: decoder.checkpoint(finish) });
    }
    publish(finish);
  } catch (error) {
    // Already received generation facts survive later read failures, checkpoint rejection and cancellation.
    received.timing ??= timing.end(signal.aborted ? "cancelled" : "failed");
    if (received.reason !== undefined && !invalidTool) publish(finishEvent());
    const failure = error instanceof ModelFailure ? error : new ModelFailure("processing_error",
      errorMessage(error, "Model processing failed."), describeError(error));
    const details = failure.details ?? describeError(error);
    if (diagnostics.prefix) details.rawResponse = diagnostics.prefix;
    if (received.response) {
      details.httpStatus = received.response.status;
      details.responseHeaders = received.response.headers;
    }
    throw encoded.diagnostics.failure(failure, details);
  }
}

/** Close the queue before surfacing an error: erroring a ReadableStream discards already received blocks. */
async function* stream(request: EncodedRequest, transport: typeof fetch, sockets: ResponsesSockets, signal: AbortSignal, received: ModelReceipt) {
  const owner = new AbortController();
  const combined = AbortSignal.any([signal, owner.signal]);
  let failure: unknown;
  let receiving: Promise<void>;
  const queue = new ReadableStream<ModelEvent>({
    start(controller) {
      receiving = receive(request, transport, sockets, combined, received, event => {
        if (!owner.signal.aborted) controller.enqueue(event);
      }).catch(error => { failure = error; }).finally(() => {
        if (!owner.signal.aborted) controller.close();
      });
    },
    cancel() { owner.abort(); return receiving; },
  });
  try {
    yield* queue;
    if (failure) throw failure;
  } finally { owner.abort(); }
}

export class ProtocolAdapter implements ModelAdapter {
  constructor(private readonly credential: ModelCredential | null,
    private readonly transport: typeof fetch = fetch, private readonly sockets = new ResponsesSockets()) {}

  format(settings: ModelSettings): string {
    return languageModelProtocol(settings.provider.protocol).continuationFormat;
  }
  validate(input: ModelValidationInput): void { validateRequest(input); }
  prepare(input: ModelInput): PreparedModel {
    const request = encodeRequest(input, this.credential, "execution");
    const received: ModelReceipt = { response: null, usage: null };
    return { received, stream: signal => stream(request, this.transport, this.sockets, signal, received) };
  }
}
