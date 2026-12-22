import { randomUUID } from "node:crypto";
import type { ConfigurationService } from "../configuration/service.ts";
import { ResponsesSockets } from "../model/protocols/responses-websocket.ts";
import { ProtocolAdapter } from "../model/adapter.ts";
import { ModelFailure, type ModelAdapter, type ModelMeasurement, type ModelEvent } from "../model/contract.ts";
import { runModelRequest } from "../execution/request.ts";
import { formatModelExpression, languageModelInfoSchema, type ModelRunRequest, type ModelRunResult, type LanguageModelTarget, type StreamRequest, type SystemPrompt } from "@asterism-app/sdk/contracts";
import { catalogLanguageModels, modelReference, parseModelExpression, resolveLanguageModel, type ConfigurationSnapshot, type ThinkingLevel } from "../shared/configuration.ts";
import { modelExpression, modelScope, type ModelSettings } from "../shared/model.ts";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { exchangeAdapter } from "../model/exchange.ts";
import type { LanguageModelServices, ModelExchangeTransformer } from "@asterism-app/sdk/runtime";
import { inputReferences, resolveInput, type ModelContent } from "../model/input.ts";
import type { ModelItem, RequestTiming, Usage } from "@asterism-app/sdk/contracts";
import type { ModelUsageRecord, ToolUsageRecord, UsageSubjectRecord } from "../telemetry/types.ts";

/** Model targets identify concrete provider/model pairs; paradigms resolve their own configuration. */
export type { LanguageModelTarget, StreamRequest } from "@asterism-app/sdk/contracts";
export type ModelTargetError = "model_unavailable" | "credential_unavailable";
export class ModelTargetFailure extends PluginApiError {
  constructor(readonly reason: ModelTargetError, message: string) { super("unavailable", message); }
}

interface ResolvedTarget { settings: ModelSettings; adapter: ModelAdapter }
/** Usage attribution of one model call; execution requests collect their settled tool calls into `tools`. */
export interface ModelCallTelemetry { pluginId: string; purposeId: string | null; subjects?: readonly UsageSubjectRecord[]; tools?: readonly ToolUsageRecord[] }
export type RecordModelUsage = (record: ModelUsageRecord) => void;
/** Cost estimates price only text quantities, so requests carrying files keep an incomplete estimate. */
function hasFileParts(messages: readonly ModelItem[]): boolean {
  return messages.some(item => {
    if (item.kind === "input" || item.kind === "context") return item.parts.some(part => part.kind === "file");
    if (item.kind === "result") return item.outcome.model.some(part => part.kind === "file");
    return false;
  });
}
interface SettledCall {
  id: string | null; timing: RequestTiming | null; usage: Usage | null;
  outcome: ModelUsageRecord["outcome"]; errorOrigin: string | null; errorCode: string | null;
}
function usageRecord(telemetry: ModelCallTelemetry, settings: ModelSettings, sessionId: string | undefined, startedAt: number,
  hasFiles: boolean, settled: SettledCall): ModelUsageRecord {
  const timing = settled.timing;
  return {
    id: settled.id ?? randomUUID(), startedAt: timing ? Date.parse(timing.startedAt) : startedAt,
    modelKind: "language",
    durationMs: timing?.durationMs ?? Date.now() - startedAt, firstOutputMs: timing?.firstOutputMs ?? null,
    pluginId: telemetry.pluginId, purposeId: telemetry.purposeId, sessionId: sessionId ?? null,
    providerId: settings.provider.id, providerName: settings.provider.name, modelId: settings.model.modelId, thinking: settings.thinking,
    usage: settled.usage, cost: settings.model.cost, hasFiles,
    outcome: settled.outcome, errorOrigin: settled.errorOrigin, errorCode: settled.errorCode, tools: telemetry.tools ?? [], subjects: telemetry.subjects ?? [],
  };
}
type ResolveModel = (signal?: AbortSignal) => Promise<ResolvedTarget>;
export interface RunRequest extends ModelRunRequest {
  resolveModel?: ResolveModel;
  content?: HostInputOptions["content"];
  telemetry?: ModelCallTelemetry;
}
interface HostInputOptions {
  resolveModel?: ResolveModel;
  content?: (messages: readonly ModelItem[]) => ModelContent | undefined;
  telemetry?: ModelCallTelemetry;
}
export interface HostLanguageModels {
  capture(target: LanguageModelTarget): ResolveModel;
  stream(request: StreamRequest, options?: HostInputOptions): AsyncIterable<ModelEvent>;
  run(request: RunRequest): Promise<ModelRunResult>;
  validate(request: Parameters<LanguageModelServices["validate"]>[0], options?: HostInputOptions): Promise<void>;
  list: LanguageModelServices["list"];
}

/** Resolve the requested provider/model pair; adapters interpret reasoning-level encoding and request filtering. */
export function resolveLanguageModelTarget(snapshot: Pick<ConfigurationSnapshot, "languageModelProviders" | "languageModels">, target: LanguageModelTarget):
  { ok: true; model: string; thinking: ThinkingLevel | null } | { ok: false; reason: ModelTargetError } {
  const model = formatModelExpression(target), thinking = target.thinking ?? null;
  const parsed = parseModelExpression(model);
  if (!parsed || parsed.provider !== target.provider || parsed.model !== target.model)
    return { ok: false, reason: "model_unavailable" };
  const resolved = resolveLanguageModel(snapshot, model);
  if (!resolved) return { ok: false, reason: "model_unavailable" };
  const { provider } = resolved;
  if (provider.auth === "api_key" && !provider.apiKey) return { ok: false, reason: "credential_unavailable" };
  return { ok: true, model, thinking };
}

export function createLanguageModelServices(configuration: ConfigurationService, adapterFactory?: (settings: ModelSettings) => ModelAdapter,
  recordUsage: RecordModelUsage = () => {}, transformers: () => readonly ModelExchangeTransformer[] = () => []): HostLanguageModels & { close(): void } {
  const sockets = new ResponsesSockets();
  // Capture current connection settings before requests; catalog reads remain synchronous.
  const current = () => configuration.languageModelCatalog();
  const captureTarget = (target: LanguageModelTarget, execute = true): ResolveModel => {
    const config = current();
    const result = resolveLanguageModelTarget(config, target);
    if (!result.ok) return async () => { throw new ModelTargetFailure(result.reason, `The model target ${target.provider}/${target.model} is unavailable (${result.reason}).`); };
    const { model, provider } = resolveLanguageModel(config, result.model)!;
    const { apiKey: _apiKey, ...connection } = provider;
    const settings: ModelSettings = { provider: connection, model, thinking: result.thinking };
    const credential = adapterFactory || !execute ? null : configuration.captureCredential(connection.id);
    const stages = execute ? transformers() : [];
    return async signal => {
      const value = await credential?.(signal).catch(error => {
        signal?.throwIfAborted();
        throw new ModelTargetFailure("credential_unavailable", (error as Error).message);
      });
      const adapter = adapterFactory?.(settings) ?? new ProtocolAdapter(value ?? null, fetch, sockets);
      return { settings, adapter: execute ? exchangeAdapter(adapter, stages, target) : adapter };
    };
  };
  const resolve = async (target: LanguageModelTarget, execute: boolean, signal?: AbortSignal) => {
    await configuration.execute({ type: "read" });
    return captureTarget(target, execute)(signal);
  };
  const catalog = {
    languageModels: () => {
      return catalogLanguageModels(current(), "enabled").map(model =>
        languageModelInfoSchema.parse({ ...model, model: modelReference(model), provider: model.providerId }));
    },
  };
  const capture = (messages: readonly ModelItem[], source?: HostInputOptions["content"]) => {
    if (!inputReferences(messages).length) return undefined;
    if (!source) throw new ModelFailure("content_scope", "The model input requires an authorized content reader.");
    try { return source(messages); }
    catch (error) {
      if (error instanceof ModelFailure) throw error;
      throw new ModelFailure(error instanceof PluginApiError && error.code === "foreign_resource" ? "content_scope" : "content_unavailable",
        error instanceof Error ? error.message : "The model input content is unavailable.");
    }
  };
  return {
    close: () => sockets.close(),
    list: catalog.languageModels, capture: captureTarget,
    async validate(request, options) {
      request.signal.throwIfAborted();
      const { target, system, messages, checkpoint, compact, userAgent, sessionId, conversationId } = structuredClone({
        target: request.target, system: request.system, messages: request.messages, checkpoint: request.checkpoint, compact: request.compact,
        userAgent: request.userAgent, sessionId: request.sessionId, conversationId: request.conversationId,
      });
      let content: ModelContent | undefined;
      try {
        content = capture(messages, options?.content);
        const { settings, adapter } = await resolve(target, false);
        request.signal.throwIfAborted();
        adapter.validate({ settings, system, messages, checkpoint, compact, userAgent, sessionId, conversationId,
          tools: [] });
      } catch (error) {
        if (error instanceof PluginApiError) throw error;
        if (request.signal.aborted) throw error;
        throw new PluginApiError("invalid_argument", error instanceof ModelFailure ? error.message : "The model request could not be prepared.",
          error instanceof ModelFailure ? error.code : undefined);
      } finally { await content?.close(); }
    },
    async *stream(request, options) {
      request.signal.throwIfAborted();
      const { target, system, messages, checkpoint, compact, tools, maxOutputTokens, userAgent, sessionId, conversationId } = structuredClone({
        target: request.target, system: request.system, messages: request.messages, checkpoint: request.checkpoint, compact: request.compact,
        tools: request.tools, maxOutputTokens: request.maxOutputTokens,
        userAgent: request.userAgent, sessionId: request.sessionId, conversationId: request.conversationId,
      });
      const startedAt = Date.now();
      const content = capture(messages, options?.content);
      let settings: ModelSettings | null = null;
      const measurement: ModelMeasurement = {};
      let finish: Extract<ModelEvent, { type: "finish" }> | null = null;
      let failure: unknown, failed = false, completed = false;
      try {
        const resolved = await (options?.resolveModel?.(request.signal) ?? resolve(target, true, request.signal));
        settings = resolved.settings;
        const resolvedMessages = await resolveInput(messages, content, request.signal);
        const source = { model: modelExpression(resolved.settings), adapter: resolved.adapter.format(resolved.settings), scope: modelScope(resolved.settings) };
        for await (const event of resolved.adapter.prepare({
          settings: resolved.settings, system, messages: resolvedMessages, checkpoint, compact, maxOutputTokens, userAgent, sessionId, conversationId,
          tools: resolved.settings.model.capabilities.tools ? tools ?? [] : [],
        }).stream(request.signal, measurement)) {
          request.signal.throwIfAborted();
          if (event.type === "finish") finish = event;
          yield event.type === "finish" ? { ...event, source } : event;
        }
        completed = true;
      } catch (error) {
        failure = error; failed = true;
        throw error;
      } finally {
        await content?.close();
        // A consumer that stops iterating early ends the request without completion or failure.
        if (settings && options?.telemetry) {
          const model = failure instanceof ModelFailure ? failure : null;
          const outcome = completed ? "completed" : failed && !request.signal.aborted ? "failed" : "cancelled";
          recordUsage(usageRecord(options.telemetry, settings, sessionId, startedAt, hasFileParts(messages), {
            id: null, timing: finish?.timing ?? model?.timing ?? measurement.timing ?? null, usage: finish?.usage ?? model?.usage ?? measurement.usage ?? null, outcome,
            errorOrigin: outcome === "failed" ? model?.origin ?? "software" : null, errorCode: outcome === "failed" ? model?.code ?? "stream_failed" : null,
          }));
        }
      }
    },
    run(request) {
      const system = structuredClone(request.system);
      const { messages, checkpoint, target, userAgent, sessionId, conversationId } = structuredClone({
        messages: request.messages, checkpoint: request.checkpoint, target: request.target,
        userAgent: request.userAgent, sessionId: request.sessionId, conversationId: request.conversationId,
      });
      const startedAt = Date.now();
      let settings: ModelSettings | null = null;
      let content: ModelContent | undefined;
      let captured: Promise<void>;
      try { request.signal.throwIfAborted(); content = capture(messages, request.content); captured = Promise.resolve(); }
      catch (error) { captured = Promise.reject(error); }
      const preparation = [(request.resolveModel?.(request.signal) ?? resolve(target, true, request.signal)).then(resolved => { settings = resolved.settings; return resolved; }), Promise.resolve(system), captured] as const;
      const environment = Promise.all(preparation).then(async ([resolved, preparedSystem]) => ({
        ...resolved, checkpoint, userAgent, sessionId, conversationId, tools: request.tools,
        messages: await resolveInput(messages, content, request.signal),
        system: structuredClone(preparedSystem),
      })).catch(error => {
        if (error instanceof ModelTargetFailure) throw new ModelFailure(error.reason, error.message);
        throw error;
      });
      return runModelRequest(request, environment).then(result => {
        // Requests whose target never resolved reached no provider and are not usage.
        const resolved = settings as ModelSettings | null;
        if (resolved && request.telemetry) {
          const termination = result.completion?.termination;
          const generationFailure = termination?.reason === "failed" ? termination : null;
          recordUsage(usageRecord(request.telemetry, resolved, sessionId, startedAt, hasFileParts(messages), {
            id: result.responseId, timing: result.timing, usage: result.completion?.usage ?? null, outcome: result.reason,
            errorOrigin: result.reason === "failed" ? generationFailure?.origin ?? "software" : null,
            errorCode: result.reason === "failed" ? result.code : null,
          }));
        }
        return result;
      }).finally(async () => {
        await Promise.allSettled(preparation);
        await content?.close();
      });
    },
  };
}
