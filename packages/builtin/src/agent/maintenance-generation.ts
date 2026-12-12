import { describeError, formatModelExpression, type ErrorDetails, type ModelEvent, type ModelResponse,
  type RequestTiming, type Usage } from "@asterism-app/sdk/contracts";
import type { ContentReader, ExecutionServices, LanguageModelServices, ResourceModelRequest } from "@asterism-app/sdk/runtime";

export type MaintenanceRequest = Pick<ResourceModelRequest, "access" | "agent" | "interactive" | "resources" | "tools" | "target" |
  "system" | "messages" | "userAgent" | "conversationId" | "usage"> & { content: ContentReader };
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
interface MaintenanceText {
  text: string;
  model: string;
  completion: MaintenanceCompletion;
  response: ModelResponse | null;
}
type MaintenanceOutcome =
  | { ok: true; value: MaintenanceText }
  | { ok: false; error: ErrorDetails };

export async function generateMaintenanceText(
  { models, execution }: MaintenanceServices,
  signal: AbortSignal,
  prepare: () => MaintenanceRequest | Promise<MaintenanceRequest>,
  prompt: string,
): Promise<MaintenanceOutcome> {
  let model: string;
  let text = "";
  const parts = new Map<string, { kind: "text" | "thinking"; ended: boolean }>();
  let finish: Extract<ModelEvent, { type: "finish" }> | undefined;
  try {
    const request = await prepare();
    signal.throwIfAborted();
    model = formatModelExpression(request.target);
    for await (const event of models.stream({
      target: request.target, system: request.system, tools: execution.toolDeclarations(request),
      messages: [...request.messages, { kind: "input", parts: [{ kind: "text", text: prompt }] }],
      userAgent: request.userAgent, sessionId: request.access.sessionId, conversationId: request.conversationId,
      purpose: "compression", usage: request.usage, signal,
    }, { content: request.content })) {
      signal.throwIfAborted();
      if (finish) throw new Error("The context maintenance stream continued after completion.");
      if (event.type === "part.start") {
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
    if (!finish || finish.reason !== "stop" || !text.trim() || [...parts.values()].some(part => !part.ended))
      throw new Error("Context maintenance did not produce a complete non-empty response.");
  } catch (error) {
    signal.throwIfAborted();
    return { ok: false, error: describeError(error) };
  }
  return {
    ok: true,
    value: {
      text: text.trim(),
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
