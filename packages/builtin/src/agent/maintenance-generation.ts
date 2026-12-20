import { formatModelExpression, type ModelEvent, type ModelResponse, type NativeCheckpoint,
  type RequestTiming, type Usage } from "@asterism-app/sdk/contracts";
import type { ContentReader, ExecutionServices, LanguageModelServices, ResourceModelRequest } from "@asterism-app/sdk/runtime";
import { shakePrompt, summaryPrompt } from "./compression-prompt.ts";
import { parseShake } from "./context-shake.ts";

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
export type MaintenancePlan =
  | { kind: "shake"; targets: Map<string, string> }
  | { kind: "summary" | "native"; keptFrom: string; read: number };

export const maintenancePrompts = { shake: shakePrompt, summary: summaryPrompt, native: "" };

/** A completed generation can still fail the operation's output contract. */
export class InvalidMaintenanceOutput extends Error {
  constructor(message: string, readonly retryable = true) { super(message); }
}

export async function generateMaintenance(
  { models, execution }: MaintenanceServices,
  signal: AbortSignal,
  request: MaintenanceRequest,
  plan: MaintenancePlan,
  measured?: (completion: MaintenanceCompletion, response: ModelResponse | null) => void,
) {
  const prompt = maintenancePrompts[plan.kind];
  let text = "";
  let native: NativeCheckpoint | undefined;
  const parts = new Map<string, { kind: "text" | "thinking"; ended: boolean }>();
  let finish: Extract<ModelEvent, { type: "finish" }> | undefined;
  signal.throwIfAborted();
  for await (const event of models.stream({
    target: request.target, system: request.system, tools: execution.toolDeclarations(request),
    checkpoint: request.checkpoint,
    ...(plan.kind === "native" ? { compact: true, messages: request.messages } : {
      messages: [...request.messages, { kind: "input" as const, parts: [{ kind: "text" as const, text: prompt }] }],
    }),
    userAgent: request.userAgent, sessionId: request.access.sessionId, conversationId: request.conversationId,
    purpose: "compression", usage: request.usage, signal,
  }, { content: request.content })) {
    signal.throwIfAborted();
    if (finish) throw new InvalidMaintenanceOutput("The context maintenance stream continued after completion.");
    if (event.type === "compaction") {
      if (plan.kind !== "native" || native) throw new InvalidMaintenanceOutput("Unexpected native checkpoint.");
      native = event.checkpoint;
    } else if (event.type === "part.start") {
      if (event.part.kind === "toolcall") throw new InvalidMaintenanceOutput("Context maintenance attempted to call a tool.");
      parts.set(event.part.id, { kind: event.part.kind, ended: false });
    } else if (event.type === "part.delta") {
      const part = parts.get(event.partId);
      if (!part || part.ended) throw new InvalidMaintenanceOutput("The context maintenance stream updated an inactive part.");
      if (part.kind === "text") text += event.delta;
    } else if (event.type === "part.end") {
      const part = parts.get(event.partId);
      if (!part || part.ended) throw new InvalidMaintenanceOutput("The context maintenance stream ended an inactive part.");
      part.ended = true;
    } else finish = event;
  }
  signal.throwIfAborted();
  if (!finish) throw new InvalidMaintenanceOutput("The context maintenance stream ended without completion.");
  const completion: MaintenanceCompletion = {
    usage: finish.usage, finishReason: finish.reason, rawFinishReason: finish.rawFinishReason ?? null,
    providerResponseId: finish.responseId ?? null, ...(finish.timing ? { timing: finish.timing } : {}),
  };
  measured?.(completion, finish.response ?? null);
  const metadata = { model: finish.source?.model ?? formatModelExpression(request.target), completion };
  if (plan.kind === "native") {
    if (!native || parts.size) throw new InvalidMaintenanceOutput("Expected one native checkpoint.");
    return { ...metadata, type: "compression" as const, keptFrom: plan.keptFrom, content: native };
  }
  if (finish.reason !== "stop" || !text.trim() || [...parts.values()].some(part => !part.ended))
    throw new InvalidMaintenanceOutput(`Incomplete context maintenance output (${finish.reason}).`,
      finish.reason !== "length" && finish.reason !== "content-filter");
  if (plan.kind === "shake") {
    try { return { ...metadata, type: "shake" as const, reasons: parseShake(text, plan.targets) }; }
    catch (error) { throw new InvalidMaintenanceOutput((error as Error).message); }
  }
  return { ...metadata, type: "compression" as const, keptFrom: plan.keptFrom, content: { kind: "summary" as const, text: text.trim() } };
}
