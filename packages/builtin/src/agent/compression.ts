import {
  thinkingLevels, describeError, formatModelExpression, type ErrorDetails, type ModelItem,
  type ModelEvent, type ModelResponse, type RequestTiming, type SystemPrompt, type Usage,
} from "@asterism-app/sdk/contracts";
import type { ContentReader, ExecutionServices, LanguageModelServices, ObjectExecutor, ResourceModelRequest } from "@asterism-app/sdk/runtime";
import { decodeExecution, ContextSummary } from "@asterism-app/builtin-api/contracts";
import { summaryPrompt } from "./compression-prompt.ts";
import { contextMessages, type AgentContext } from "./projection.ts";

import { COMPRESSION_KEEP_RECENT, compressionReserve } from "./context-budget.ts";

export { COMPRESSION_KEEP_RECENT, compressionReserve } from "./context-budget.ts";

/** Character-based estimates are used only for selection and triggering; they are not persisted as provider-reported measurements. */
export function estimateItems(items: readonly ModelItem[]): number {
  return items.reduce((sum, item) => {
    const content = item.kind === "result" ? item.outcome.model : item.parts;
    return sum + 4 + Math.ceil(JSON.stringify(content).length / 4);
  }, 0);
}
export function estimateSystemTokens(system: SystemPrompt): number {
  return Math.ceil(system.blocks.reduce((size, block) => size + block.text.length, 0) / 4);
}
/** Reported input already includes cached tokens; add only output, results, and new messages after that request's starting point, without counting cacheRead again. */
export function estimateContext(context: AgentContext, agentId: string, model: string, systemTokens: number): number {
  const positions = new Map(context.path.map((record, index) => [record.id, index]));
  const summaryPosition = context.summary ? positions.get(context.summary.record.id)! : -1;
  for (let index = context.path.length - 1; index >= 0; index--) {
    const record = context.path[index]!;
    if (record.source?.resource?.id !== agentId) continue;
    const decoded = decodeExecution(record);
    if (decoded?.status !== "known") continue;
    const block = decoded.data.block, input = block.completion?.usage?.input;
    if (input == null || !(block.source.model === model || thinkingLevels.some(level => block.source.model === `${model}:${level}`))) continue;
    const origin = block.requestParentId === null ? -1 : positions.get(block.requestParentId);
    if (origin === undefined || origin < summaryPosition) continue;
    return input + estimateItems(context.groups.filter(group => group.last > origin).flatMap(group => group.items));
  }
  return systemTokens + estimateItems(contextMessages(context));
}
/** Projection can move a response before intervening events; a cut is valid only when the two resulting parts also do not interleave on the timeline. */
export function planCompression(context: AgentContext): { keptFrom: string } | null {
  const { groups, path } = context;
  if (groups.length < 2) return null;
  let tokens = 0, desired = groups.length - 1;
  for (; desired >= 0; desired--) {
    tokens += estimateItems(groups[desired]!.items);
    if (tokens >= COMPRESSION_KEEP_RECENT) break;
  }
  if (desired <= 0) return null;
  const prefixLast: number[] = [], suffixFirst: number[] = [];
  for (let i = 0; i < groups.length; i++) prefixLast[i] = Math.max(prefixLast[i - 1] ?? -1, groups[i]!.last);
  for (let i = groups.length - 1; i >= 0; i--) suffixFirst[i] = Math.min(suffixFirst[i + 1] ?? Infinity, groups[i]!.first);
  for (let cut = desired; cut > 0; cut--) {
    if (prefixLast[cut - 1]! >= suffixFirst[cut]!) continue;
    if (!groups[cut]!.items.some(item => item.kind === "input" || item.kind === "output")) continue;
    return { keptFrom: path[suffixFirst[cut]!]!.id };
  }
  return null;
}
/** Automatic triggering is separate from the compression operation; an unknown window never triggers automatically. */
export function compressionDue(tokens: number, window: number | null | undefined): boolean {
  return window != null && tokens > window - compressionReserve(window);
}

type SummaryRequest = Pick<ResourceModelRequest, "access" | "agent" | "interactive" | "resources" | "tools" | "target" |
  "system" | "messages" | "userAgent" | "conversationId" | "usage"> & { content: ContentReader };
interface SummaryServices {
  models: Pick<LanguageModelServices, "stream">;
  execution: Pick<ExecutionServices, "toolDeclarations">;
}

/** Runs in the caller's task and cancellation scope. The caller chooses when to compress and whether to continue afterward. */
export async function compressContext(
  object: ObjectExecutor, input: { keptFrom: string; tokensBefore: number },
  services: SummaryServices, signal: AbortSignal, prepare: () => Promise<SummaryRequest>,
  onStart?: () => (status: "completed" | "failed" | "cancelled", details?: ErrorDetails) => void,
): Promise<boolean> {
  const end = onStart?.();
  let completed = false, failure: ErrorDetails | undefined;
  try {
    signal.throwIfAborted();
    const generated = await generateContextSummary(services, signal, prepare);
    if (!generated.ok) { failure = generated.error; return false; }
    // Persistence errors stop the loop; only generation failures can leave it running.
    const { summary, model, completion } = generated.value;
    object.commit(writer => { writer.append(ContextSummary, { ...input, summary, model, completion }); });
    completed = true;
    return true;
  } finally {
    end?.(completed ? "completed" : signal.aborted ? "cancelled" : "failed", failure);
  }
}

export interface ContextSummaryCompletion {
  usage: Usage | null;
  finishReason: string;
  rawFinishReason: string | null;
  providerResponseId: string | null;
  timing?: RequestTiming;
}
export interface GeneratedContextSummary {
  summary: string;
  model: string;
  completion: ContextSummaryCompletion;
  response: ModelResponse | null;
}
export type ContextSummaryOutcome =
  | { ok: true; value: GeneratedContextSummary }
  | { ok: false; error: ErrorDetails };

/** Stream a structured context summary independently of timeline persistence; abort errors propagate to the caller. */
export async function generateContextSummary(
  { models, execution }: SummaryServices,
  signal: AbortSignal,
  prepare: () => SummaryRequest | Promise<SummaryRequest>,
): Promise<ContextSummaryOutcome> {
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
      messages: [...request.messages, { kind: "input", parts: [{ kind: "text", text: summaryPrompt }] }],
      userAgent: request.userAgent, sessionId: request.access.sessionId, conversationId: request.conversationId,
      purpose: "compression", usage: request.usage, signal,
    }, { content: request.content })) {
      signal.throwIfAborted();
      if (finish) throw new Error("The summary stream continued after completion.");
      if (event.type === "part.start") {
        if (event.part.kind === "toolcall") throw new Error("Context summarization attempted to call a tool.");
        parts.set(event.part.id, { kind: event.part.kind, ended: false });
      } else if (event.type === "part.delta") {
        const part = parts.get(event.partId);
        if (!part || part.ended) throw new Error("The summary stream updated an inactive part.");
        if (part.kind === "text") text += event.delta;
      } else if (event.type === "part.end") {
        const part = parts.get(event.partId);
        if (!part || part.ended) throw new Error("The summary stream ended an inactive part.");
        part.ended = true;
      } else finish = event;
    }
    signal.throwIfAborted();
    if (!finish || finish.reason !== "stop" || !text.trim() || [...parts.values()].some(part => !part.ended))
      throw new Error("Context summarization did not produce a complete non-empty summary.");
  } catch (error) {
    signal.throwIfAborted();
    return { ok: false, error: describeError(error) };
  }
  return {
    ok: true,
    value: {
      summary: text.trim(),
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
