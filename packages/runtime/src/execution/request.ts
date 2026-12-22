import { randomUUID } from "node:crypto";
import {
  presentationSchema, type ModelRunRequest, type ModelRunResult, type ModelRunEvent, type ModelSource,
  type ModelCompletion, type SystemPrompt, type ModelRequestIdentity, type Presentation, type ModelTermination,
  describeError, errorMessage, type ErrorDetails, type ModelTools,
} from "@asterism-app/sdk/contracts";
import type { ToolOutcome } from "../shared/model.ts";
import { ModelFailure, modelCompletion, type ResolvedModelItem } from "../model/contract.ts";
import { modelSource, prepareInvocation, type ResolvedTarget, type ModelInvocation } from "../model/exchange.ts";
import { finishToolResult } from "../tools/result.ts";
import { ResponseBuffer } from "./response.ts";
import { synchronous } from "../plugins/synchronous.ts";

export interface ModelExecutionEnvironment extends ModelRequestIdentity, ResolvedTarget {
  checkpoint?: ModelRunRequest["checkpoint"];
  tools?: ModelTools;
  system: SystemPrompt;
  messages: ResolvedModelItem[];
}
const unavailableTools: ModelTools = {
  declarations: [],
  async execute(calls, _signal, settle) {
    for (const call of calls) settle(call, finishToolResult({
      kind: "rejected", error: { code: "operation_unavailable", message: "This operation is unavailable." },
    }));
  },
};
/** One completion and its entire tool batch. Buffers exist only for this call; outputs go to consumers without touching the timeline. */
export async function runModelRequest(request: Pick<ModelRunRequest, "signal" | "observer" | "requestParentId" | "completionExtensions" | "contextPhantoms">,
  environment: Promise<ModelExecutionEnvironment>): Promise<ModelRunResult> {
  const controller = new AbortController();
  const signal = AbortSignal.any([request.signal, controller.signal]);
  let deliveryFailed = false;
  let deliveryError: ErrorDetails | undefined;
  const emit = (event: ModelRunEvent) => {
    if (deliveryFailed) return;
    try { synchronous(() => request.observer.event(structuredClone(event))); }
    catch (error) {
      deliveryFailed = true;
      deliveryError = describeError(error);
      console.error("Model event delivery failed.", { type: event.type,
        ...(event.type === "block" ? { kind: event.block.kind, responseId: event.block.responseId, ordinal: event.block.ordinal } : {}),
        details: deliveryError });
      controller.abort();
    }
  };
  let source: ModelSource | null = null;
  let responseId: string | null = null;
  let completion: ModelCompletion | null = null;
  let invocation: ModelInvocation | undefined;
  let extensions: Presentation[] = [];
  let response: ResponseBuffer | undefined;
  let generationCompleted = false;
  let generation: ModelTermination = { reason: "completed" };
  let failureDiagnostic: Extract<ModelRunEvent, { type: "diagnostic" }> | undefined;
  const outcomes = new Map<string, ToolOutcome>();
  let callIds: string[] = [];
  let termination: { reason: "completed" } | { reason: "cancelled" } | { reason: "failed"; code: string; details?: ErrorDetails; retryable?: boolean } = { reason: "completed" };
  try {
    // Consume preparation Promise rejections even after cancellation to avoid unhandled exceptions.
    const resolved = await environment;
    const { settings, system, messages, checkpoint, userAgent, sessionId, conversationId, tools: suppliedTools } = resolved;
    const execution = settings.model.capabilities.tools ? suppliedTools ?? unavailableTools : unavailableTools;
    signal.throwIfAborted();
    source = modelSource(resolved);
    responseId = randomUUID();
    const tools = [...execution.declarations];
    invocation = await prepareInvocation(resolved, { system, messages, checkpoint, userAgent, sessionId, conversationId, tools }, signal);
    const extendCompletion = request.completionExtensions;
    extensions = presentationSchema.array().parse(extendCompletion
      ? synchronous(() => extendCompletion(structuredClone({ system, tools }))) : []);
    // The platform delivers only fully prepared blocks, saving terminal state with the highest-index block; the executor owns grouping and projection.
    const buffer = response = new ResponseBuffer({ responseId, requestParentId: request.requestParentId, source }, (block, type) => {
      if (type !== "block" && block.kind === "toolcall") emit({ type, block });
      else emit({ type: "block", block });
    }, request.contextPhantoms);
    const progress = () => emit({ type: "progress", blocks: buffer.live() });
    // Materialize progress once per display batch; terminal events flush before finalization.
    let progressTimer: ReturnType<typeof setTimeout> | undefined;
    let pendingProgress = Promise.resolve();
    const flushProgress = () => {
      clearTimeout(progressTimer);
      progressTimer = undefined;
      pendingProgress = pendingProgress.then(async () => {
        await buffer.preview((name, args) => execution.preview?.(name, args) ?? {});
        progress();
      });
      return pendingProgress;
    };
    try {
      for await (const event of invocation.events) {
        if (event.type === "finish" || event.type === "compaction") continue;
        buffer.accept(event);
        if (event.type === "part.delta") {
          progressTimer ??= setTimeout(() => {
            void flushProgress().catch(error => controller.abort(error));
          }, 32);
        } else await flushProgress();
      }
      signal.throwIfAborted();
      const incomplete = invocation.incomplete;
      if (incomplete) throw incomplete;
      if (buffer.empty) throw new ModelFailure("empty_response", "The model response ended without any content blocks.", undefined, "model");
      await flushProgress();
      // Cancellation before publication leaves no tool input that looks submitted for execution.
      signal.throwIfAborted();
      generationCompleted = true;
      completion = modelCompletion(invocation.received, generation, extensions);
      buffer.seal(completion);
      // A failed tool.begin write aborts through the delivery controller; never execute an input that was not saved.
      signal.throwIfAborted();
      const calls = buffer.calls();
      callIds = calls.map(call => call.part.callId);
      const byCall = new Map(calls.map(call => [call.part.callId, call]));
      await execution.execute(calls.map(call => {
        if (!call.input) throw new ModelFailure("protocol", "An incomplete tool call cannot execute.");
        return { callId: call.part.callId, name: call.part.name, input: call.input };
      }),
        signal, (call, outcome) => {
          outcomes.set(call.callId, outcome);
          buffer.settle(byCall.get(call.callId)!, outcome); progress();
        }, {
          prepared(call, info) { buffer.prepare(byCall.get(call.callId)!, info); progress(); },
          started(call, info) { buffer.start(byCall.get(call.callId)!, info); progress(); },
          noticed(call) { buffer.notice(byCall.get(call.callId)!); progress(); },
          published(call, data) { buffer.publish(byCall.get(call.callId)!, data); progress(); },
        });
      // Deliver tool outcomes as feedback for the next request; the outer cancellation signal and controller manage the agent lifetime.
      signal.throwIfAborted();
    } finally {
      await flushProgress();
    }
  } catch (error) {
    if (deliveryFailed) {
      termination = { reason: "failed", code: "event_delivery" };
      if (!generationCompleted) generation = { ...termination, origin: "software", message: "Model event delivery failed.", retryable: false, details: deliveryError };
    } else if (request.signal.aborted) {
      // Cancellation does not report an incident or change an already sealed generation.
      termination = { reason: "cancelled" };
      if (!generationCompleted) generation = { reason: "cancelled" };
    } else {
      const code = error instanceof ModelFailure ? error.code : "execution_failed";
      const details = describeError(error);
      const origin = error instanceof ModelFailure ? error.origin : "software";
      const message = errorMessage(error, "Model execution failed.");
      const retryable = !generationCompleted && error instanceof ModelFailure && error.retryable;
      failureDiagnostic = { type: "diagnostic", origin, code, message, level: "error", details };
      termination = { reason: "failed", code, details, retryable };
      if (!generationCompleted) generation = { reason: "failed", origin, code, message, details, retryable };
    }
  } finally {
    if (response && invocation) {
      completion ??= modelCompletion(invocation.received, generation, extensions);
      response.close(completion);
    }
    if (failureDiagnostic) emit({ ...failureDiagnostic, ...(responseId ? { responseId } : {}) });
    emit({ type: "progress", blocks: [] });
  }
  if (deliveryFailed) termination = { reason: "failed", code: "event_delivery", details: deliveryError };
  return { ...termination, responseId, source, completion, timing: invocation?.received.timing ?? null, response: invocation?.received.response ?? null,
    tools: callIds.flatMap(id => outcomes.has(id) ? [structuredClone(outcomes.get(id)!)] : []) };
}
