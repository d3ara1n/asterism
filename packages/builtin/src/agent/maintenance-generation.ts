import { present, formatModelExpression, type ModelEvent, type ModelResponse, type NativeCheckpoint,
  type ModelCompletion, type Usage } from "@asterism-app/sdk/contracts";
import type { ContentReader, RequestExecution, ResourceModelRequest } from "@asterism-app/sdk/runtime";
import { pruningPrompt, summaryPrompt } from "./maintenance-prompts.ts";
import { MaintenanceSource } from "./model-identity.ts";
import { parsePruning } from "./context-pruning.ts";
import type { MaintenanceOperation } from "./feedback.ts";

export type MaintenanceRequest = Pick<ResourceModelRequest, "target" |
  "system" | "messages" | "checkpoint" | "userAgent" | "conversationId" | "usage"> & { content: ContentReader };

export type MaintenanceCompletion = ModelCompletion & { finishReason: string };
export type MaintenancePlan =
  | { kind: "pruning"; targets: Map<string, string> }
  | { kind: "summary" | "native"; keptFrom: string; read: number };

/** Activity and usage identify the operation, independently of the checkpoint method. */
export function maintenanceOperation(plan: MaintenancePlan): MaintenanceOperation {
  return plan.kind === "pruning" ? "pruning" : "compaction";
}

export const maintenancePrompts = { pruning: pruningPrompt, summary: summaryPrompt, native: "" };

/** A completed generation can still fail the operation's output contract. */
export class InvalidMaintenanceOutput extends Error {
  constructor(message: string, readonly retryable = true) { super(message); }
}

export async function generateMaintenance(
  stream: RequestExecution["stream"],
  signal: AbortSignal,
  request: MaintenanceRequest,
  plan: MaintenancePlan,
  measured?: (usage: Usage | null, response: ModelResponse | null) => void,
) {
  const prompt = maintenancePrompts[plan.kind];
  let text = "";
  let native: NativeCheckpoint | undefined;
  const parts = new Map<string, { kind: "text" | "thinking"; ended: boolean }>();
  let finish: Extract<ModelEvent, { type: "finish" }> | undefined;
  signal.throwIfAborted();
  for await (const event of stream({
    system: request.system,
    checkpoint: request.checkpoint,
    ...(plan.kind === "native" ? { compact: true, messages: request.messages } : {
      messages: [...request.messages, { kind: "input" as const, parts: [{ kind: "text" as const, text: prompt }] }],
    }),
    userAgent: request.userAgent, conversationId: request.conversationId,
    purpose: maintenanceOperation(plan), usage: request.usage,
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
    } else {
      finish = event;
      measured?.(event.usage, event.response ?? null);
    }
  }
  signal.throwIfAborted();
  if (!finish) throw new InvalidMaintenanceOutput("The context maintenance stream ended without completion.");
  const completion: MaintenanceCompletion = {
    ...(finish.source && { extensions: [present(MaintenanceSource, { scope: finish.source.scope })] }),
    usage: finish.usage, finishReason: finish.reason, rawFinishReason: finish.rawFinishReason ?? null,
    providerResponseId: finish.responseId ?? null, ...(finish.timing ? { timing: finish.timing } : {}),
  };
  const metadata = { model: finish.source?.model ?? formatModelExpression(request.target), completion };
  if (plan.kind === "native") {
    if (!native || parts.size) throw new InvalidMaintenanceOutput("Expected one native checkpoint.");
    return { ...metadata, type: "compaction" as const, keptFrom: plan.keptFrom, content: native };
  }
  if (finish.reason !== "stop" || !text.trim() || [...parts.values()].some(part => !part.ended))
    throw new InvalidMaintenanceOutput(`Incomplete context maintenance output (${finish.reason}).`,
      finish.reason !== "length" && finish.reason !== "content-filter");
  if (plan.kind === "pruning") {
    try { return { ...metadata, type: "pruning" as const, reasons: parsePruning(text, plan.targets) }; }
    catch (error) { throw new InvalidMaintenanceOutput((error as Error).message); }
  }
  return { ...metadata, type: "compaction" as const, keptFrom: plan.keptFrom, content: { kind: "summary" as const, text: text.trim() } };
}
