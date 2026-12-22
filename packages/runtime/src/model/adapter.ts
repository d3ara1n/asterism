import { describeError, errorMessage, type ModelCredential, type StreamPart } from "@asterism-app/sdk/contracts";
import type { ModelSettings } from "../shared/model.ts";
import { ModelFailure, type ModelAdapter, type ModelEvent, type ModelInput, type ModelMeasurement, type ModelValidationInput, type PreparedModel } from "./contract.ts";
import { encodeRequest, validateRequest, type EncodedRequest } from "./provider.ts";
import { rejectedRequest } from "./provider-failure.ts";
import { languageModelProtocol } from "./protocols/index.ts";
import type { Finish, StreamSink } from "./protocols/contract.ts";
import { ResponsesSockets } from "./protocols/responses-websocket.ts";
import { invalidResponse } from "./protocols/stream.ts";
import type { Body } from "./request-encoding.ts";
import { RequestTimer } from "./request-timing.ts";
import { post, readEvents, type Receipt } from "./transport.ts";

/** One invocation owns its receiver. Measure on arrival, independently of progress publication. */
async function receive(encoded: EncodedRequest, transport: typeof fetch, sockets: ResponsesSockets,
  signal: AbortSignal, measurement: ModelMeasurement, publish: (event: ModelEvent) => void) {
  const { request, protocol, url, headers, body } = encoded;
  const timing = new RequestTimer();
  const receipt: Receipt = { response: null, prefix: "" };
  const active = new Map<string, StreamPart["kind"]>();
  let completion: Finish | undefined;
  let invalidTool: string | undefined;
  const sink: StreamSink = {
    usage: null,
    invalidTool(message) { invalidTool ??= message; },
    sample: (kind, text) => timing.output(kind, text),
    emit(event) {
      if (completion) invalidResponse("Received content after the terminal event.");
      receipt.prefix = undefined;
      if (event.type === "part.start") active.set(event.part.id, event.part.kind);
      if (event.type === "part.end") active.delete(event.partId);
      if (event.type === "part.delta") {
        const kind = active.get(event.partId);
        if (kind && kind !== "toolcall") timing.output(kind, event.delta);
      }
      if (!request.compact) publish(event);
    },
    finish(reason, rawFinishReason) {
      if (completion) invalidResponse("Received multiple terminal events.");
      completion = { type: "finish", reason, rawFinishReason, responseId: sink.responseId, usage: sink.usage,
        response: receipt.response, timing: timing.end(reason === "error" || reason === "interrupted" ? "failed" : "completed") };
    },
  };
  try {
    signal.throwIfAborted();
    const decoder = protocol.decoder(request, sink);
    const accept = (event: Body, eventName?: string) => {
      if (eventName === "error" || event.type === "error" || event.error != null)
        throw rejectedRequest(encoded, event, { rawEvent: JSON.stringify(event) });
      decoder.accept(event);
    };
    const websocket = protocol.id === "openai-responses" && request.settings.provider.transport === "websocket-preferred"
      ? sockets.stream(request, url, headers, body, signal, timing) : undefined;
    if (websocket) {
      for await (const event of websocket) accept(event);
    } else {
      const response = await post(encoded, transport, signal, receipt);
      await readEvents(response, receipt, accept);
    }
    signal.throwIfAborted();
    decoder.end?.();
    const finish: Finish = completion ?? { type: "finish", reason: "interrupted", responseId: sink.responseId,
      response: receipt.response, timing: timing.end("failed"), usage: sink.usage };
    finish.usage = sink.usage;
    if (invalidTool && (finish.reason === "stop" || finish.reason === "tool-calls"))
      throw new ModelFailure("invalid_tool_input", invalidTool, undefined, "model");
    if (request.compact) {
      if (!decoder.checkpoint) throw new ModelFailure("protocol", "No decoder for native compaction.");
      publish({ type: "compaction", checkpoint: decoder.checkpoint(finish) });
    }
    publish(finish);
  } catch (error) {
    // Already received generation facts survive later read failures, checkpoint rejection and cancellation.
    if (completion && !invalidTool) publish({ ...completion, usage: sink.usage });
    const failure = error instanceof ModelFailure ? error : new ModelFailure("processing_error",
      errorMessage(error, "Model processing failed."), describeError(error));
    failure.details ??= describeError(error);
    if (receipt.prefix) failure.details.rawResponse = receipt.prefix;
    if (receipt.response) {
      failure.details.httpStatus = receipt.response.status;
      failure.details.responseHeaders = receipt.response.headers;
    }
    failure.response = receipt.response;
    failure.usage = sink.usage;
    failure.providerResponseId = sink.responseId;
    failure.timing = timing.end(signal.aborted ? "cancelled" : "failed");
    throw failure;
  } finally {
    measurement.usage = sink.usage;
    measurement.timing = timing.end(signal.aborted ? "cancelled" : "failed");
  }
}

/** Close the queue before surfacing an error: erroring a ReadableStream discards already received blocks. */
async function* stream(request: EncodedRequest, transport: typeof fetch, sockets: ResponsesSockets, signal: AbortSignal, measurement: ModelMeasurement = {}) {
  const owner = new AbortController();
  const combined = AbortSignal.any([signal, owner.signal]);
  let failure: unknown;
  let receiving: Promise<void>;
  const queue = new ReadableStream<ModelEvent>({
    start(controller) {
      receiving = receive(request, transport, sockets, combined, measurement, event => {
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
    return { stream: (signal, measurement) => stream(request, this.transport, this.sockets, signal, measurement) };
  }
}
