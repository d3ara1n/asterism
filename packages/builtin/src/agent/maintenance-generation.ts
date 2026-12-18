import { describeError, errorMessage, formatModelExpression, type ErrorDetails, type ModelEvent, type ModelResponse, type NativeCheckpoint,
  type RequestTiming, type Usage } from "@asterism-app/sdk/contracts";
import type { ContentReader, ExecutionServices, LanguageModelServices, ResourceModelRequest } from "@asterism-app/sdk/runtime";

export type MaintenanceRequest = Pick<ResourceModelRequest, "access" | "agent" | "interactive" | "resources" | "tools" | "target" |
  "system" | "messages" | "checkpoint" | "userAgent" | "conversationId" | "usage"> & { content: ContentReader };
export interface MaintenanceServices {
  models: Pick<LanguageModelServices, "stream">;
  execution: Pick<ExecutionServices, "toolDeclarations">;
}

export interface MaintenanceCompletion {
  usage: Usage | null;
  finishReason: string;
  rawFinishReason: string | null;
  providerResponseId: string | null;
  timing?: RequestTiming;
}
interface MaintenanceOutput {
  text: string;
  native?: NativeCheckpoint;
  model: string;
  completion: MaintenanceCompletion;
  response: ModelResponse | null;
}
type MaintenanceOutcome =
  | { ok: true; value: MaintenanceOutput }
  | { ok: false; error: ErrorDetails };

export async function generateMaintenance(
  { models, execution }: MaintenanceServices,
  signal: AbortSignal,
  prepare: () => MaintenanceRequest | Promise<MaintenanceRequest>,
  prompt: string | null,
): Promise<MaintenanceOutcome> {
  let model: string;
  let text = "";
  let native: NativeCheckpoint | undefined;
  const parts = new Map<string, { kind: "text" | "thinking"; ended: boolean }>();
  let finish: Extract<ModelEvent, { type: "finish" }> | undefined;
  try {
    const request = await prepare();
    signal.throwIfAborted();
    model = formatModelExpression(request.target);
    for await (const event of models.stream({
      target: request.target, system: request.system, tools: execution.toolDeclarations(request),
      checkpoint: request.checkpoint,
      ...(prompt === null ? { compact: true, messages: request.messages } : {
        messages: [...request.messages, { kind: "input" as const, parts: [{ kind: "text" as const, text: prompt }] }],
      }),
      userAgent: request.userAgent, sessionId: request.access.sessionId, conversationId: request.conversationId,
      purpose: "compression", usage: request.usage, signal,
    }, { content: request.content })) {
      signal.throwIfAborted();
      if (finish) throw new Error("The context maintenance stream continued after completion.");
      if (event.type === "compaction") {
        if (prompt !== null || native) throw new Error("Unexpected native checkpoint.");
        native = event.checkpoint;
      } else if (event.type === "part.start") {
        if (event.part.kind === "toolcall") throw new Error("Context maintenance attempted to call a tool.");
        parts.set(event.part.id, { kind: event.part.kind, ended: false });
      } else if (event.type === "part.delta") {
        const part = parts.get(event.partId);
        if (!part || part.ended) throw new Error("The context maintenance stream updated an inactive part.");
        if (part.kind === "text") text += event.delta;
      } else if (event.type === "part.end") {
        const part = parts.get(event.partId);
        if (!part || part.ended) throw new Error("The context maintenance stream ended an inactive part.");
        part.ended = true;
      } else finish = event;
    }
    signal.throwIfAborted();
    // The protocol decoder validates the native completion before emitting the checkpoint.
    if (!finish || (prompt === null ? !native || parts.size : finish.reason !== "stop" || !text.trim()) || [...parts.values()].some(part => !part.ended))
      throw new Error("Context maintenance did not produce a complete non-empty response.");
  } catch (error) {
    signal.throwIfAborted();
    const details = describeError(error);
    // A model error's attached details describe the upstream failure. Preserve both that evidence and the adapter's diagnosis.
    if (error && typeof error === "object" && "code" in error && error.code === "native_compaction_failed"
      && details.code !== error.code) {
      return { ok: false, error: { code: error.code, message: errorMessage(error, "Native compaction failed."), causes: [details] } };
    }
    return { ok: false, error: details };
  }
  return {
    ok: true,
    value: {
      text: text.trim(), native,
      model: finish.source?.model ?? model,
      completion: {
        usage: finish.usage,
        finishReason: finish.reason,
        rawFinishReason: finish.rawFinishReason ?? null,
        providerResponseId: finish.responseId ?? null,
        ...(finish.timing ? { timing: finish.timing } : {}),
      },
      response: finish.response ?? null,
    },
  };
}
