import { nanoid } from "nanoid";
import {
  availableThinkingLevels, formatModelExpression, type LanguageModelTarget, type ModelResponse, type ModelRunEvent, type ModelRunResult,
  type ModelRunObserver, type ResourceRef, type ResourceSnapshot, type SystemPrompt, type Usage,
} from "@asterism-app/sdk/contracts";
import type {
  ContentReader, ExecutionServices, LanguageModelProviderUsage, LanguageModelServices, RequestExecution, RetainedContentScope,
} from "@asterism-app/sdk/runtime";
import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import type { AgentIdentity, captureAgentContextTransforms } from "@asterism-app/builtin-api/runtime";
import { runAgentLoop, type AgentLoopPort } from "./loop.ts";
import { agentRequestRetries } from "./retry.ts";
import { createContextMaintenance, type MaintenanceContext, type MaintenanceMode } from "./context-maintenance.ts";
import { contextThrough, maintenanceBudget } from "./compaction.ts";
import { estimateSystemTokens } from "./context-budget.ts";
import { nativeCheckpoint } from "./context-projection.ts";
import { projectWork } from "./work-projection.ts";
import { responseRecorder, type AgentTimeline } from "./timeline.ts";
import { agentRequestContext, inputMeasurement } from "./request-context.ts";
import { contextPhantoms } from "./response-messages.ts";
import { agentTurnUsage } from "./usage.ts";
import { skillCatalogUsage } from "../skills/usage.ts";
import type { AgentRequests } from "./request-scope.ts";
import type { MaintenancePlan } from "./maintenance-generation.ts";
import type { createRequestAssembly } from "./preparation.ts";
import { describeAttachments, type createAttachmentProjection } from "./attachments.ts";
import { collectPrediction, predictionPrompt } from "./prediction.ts";

export interface AgentRuntime {
  requests: AgentRequests;
  projectAttachments: ReturnType<typeof createAttachmentProjection>;
  models: Pick<LanguageModelServices, "list">;
  execution: ExecutionServices;
  prepareRequest: ReturnType<typeof createRequestAssembly>;
  transforms?(): ReturnType<typeof captureAgentContextTransforms>;
  userAgent: string;
  usage: Pick<LanguageModelProviderUsage, "consume">;
}

interface Selection { agent: AgentConfiguration; target: LanguageModelTarget; interactive: boolean }
interface AgentEnvironment {
  timelineId: string;
  identity: AgentIdentity;
  access: ResourceRef;
  purpose: string;
  select(): Selection;
  observeLinks?(linked: readonly ResourceSnapshot[]): void;
  capture(): {
    timeline: AgentTimeline;
    content: ContentReader;
    output?: RetainedContentScope;
  };
  beginMaintenance(kind: Parameters<MaintenanceContext["begin"]>[0], tokensBefore: number, model: string): ReturnType<MaintenanceContext["begin"]>;
  maintained?: MaintenanceContext["apply"];
  measured?(usage: Usage | null): void;
  requestStarted?(index: number, target: LanguageModelTarget, system: SystemPrompt): void;
  event(event: ModelRunEvent): void;
  failed?(result: Extract<ModelRunResult, { reason: "failed" }>): void;
  publishProgress?: boolean;
  progressGroup?: string;
}

interface AgentTurns extends Pick<AgentLoopPort, "consume" | "nextTurn" | "requestLimit"> {
  turnId(): string | null;
  retry: Omit<NonNullable<AgentLoopPort["retry"]>, "maxRetries">;
  /** A terminal conversation can finish immediately instead of preparing for the next input. */
  finish?(): void;
}

/** One execution pipeline for every conversation. Storage, resource access and task lifetime belong to the container. */
export function createAgentEngine(runtime: AgentRuntime, env: AgentEnvironment) {
  const { access, identity, timelineId } = env;
  const measured = (usage: Usage | null, response: ModelResponse | null) => {
    env.measured?.(usage);
    if (response) runtime.usage.consume(response);
  };
  async function prepare(scope: RequestExecution, agent: AgentConfiguration, through?: string) {
    const { model: info, linked, signal } = scope;
    env.observeLinks?.(linked);
    const { timeline, content, output } = env.capture();
    const { context: current, parentId, initialTurn } = timeline.snapshot(info);
    const context = through === undefined ? current : contextThrough(current, through);
    const transforms = runtime.transforms?.();
    const prepared = await runtime.prepareRequest.forRequest(agent, linked, signal);
    const base = { system: prepared.system, userAgent: runtime.userAgent, conversationId: `${access.sessionId}:${timelineId}`,
      checkpoint: nativeCheckpoint(context) };
    const messagesFor = async (plan: MaintenancePlan | { kind: "work" | "prediction" }) => {
      const compacting = plan.kind === "summary" || plan.kind === "native";
      const segment = compacting ? { ...context, groups: context.groups.slice(0, plan.read) } : context;
      const projected = projectWork(segment, access.sessionId, timelineId, transforms ? initialTurn() : 0,
        transforms, plan.kind === "pruning" ? plan.targets : undefined);
      if (compacting) return { messages: describeAttachments(projected.map(({ item }) => item)), removed: new Map() };
      // Generation-only streams share the declarations but never dispatch a tool batch.
      const canRecall = plan.kind === "work" && scope.declarations.some(tool => tool.name === "context_recall");
      return runtime.projectAttachments(projected, access.sessionId, content, info?.capabilities.inputModalities ?? [], canRecall, signal);
    };
    return { timeline, content, output, context, parentId, prepared, base, messagesFor };
  }
  function withRequest<T>(signal: AbortSignal, { agent, target, interactive }: Selection,
    work: (scope: RequestExecution, requestId: string) => Promise<T>) {
    const requestId = nanoid();
    return runtime.execution.withRequest({ access, interactive, target, agent: agent.id, signal, executionId: requestId,
      resources: { allow: agent.resources ?? undefined, exclude: agent.excludeResources ?? undefined },
    }, scope => work(scope, requestId));
  }
  function next(signal: AbortSignal, turn: string | null, maintain: ReturnType<typeof createContextMaintenance>,
    mode: MaintenanceMode | "work", index?: number) {
    const selection = env.select();
    const { agent, target } = selection;
    return withRequest(signal, selection, async (scope, requestId) => {
      const { model: info, signal } = scope;
      const model = formatModelExpression(target);
      const workUnit = agentTurnUsage(agent.id, access.id, turn);
      const { timeline, content, output, context, parentId, prepared, base, messagesFor } =
        await prepare(scope, agent, typeof mode === "object" ? mode.through : undefined);
      if (mode !== "work") {
        const budget = maintenanceBudget(context, info, model, estimateSystemTokens(prepared.system, scope.declarations),
          typeof mode === "object" ? 0 : undefined);
        const step = await maintain({ ...budget, stream: scope.stream, measured,
          prepare: async plan => ({ ...base, target, content, messages: (await messagesFor(plan)).messages,
            usage: turn === null ? undefined : [workUnit] }),
          begin: kind => env.beginMaintenance(kind, budget.tokensBefore, model),
          apply(result) { timeline.maintain(result); env.maintained?.(result); },
        }, signal, mode);
        if (step !== "ready") return step;
      }
      if (index === undefined) return "ready" as const;
      const { messages, removed } = await messagesFor({ kind: "work" });
      const record = responseRecorder(timeline);
      const state = { role: agent.id, model, thinking: target.thinking ?? null };
      const contextUsage: { max: number | null; used: number | null } = { max: info?.contextWindow ?? null, used: null };
      env.requestStarted?.(index, target, prepared.system);
      return runtime.requests.run(requestId, { identity, timelineId, state, timeline: context, messages, removed, contextUsage }, () => {
        const submit = (progress?: ModelRunObserver) => scope.run({
          ...base, messages, requestParentId: parentId, purpose: env.purpose, contextPhantoms,
          completionExtensions: input => [
            agentRequestContext(prepared.blocks, input, context.checkpoint?.record.id ?? null), inputMeasurement(messages),
          ],
          usage: [workUnit, ...skillCatalogUsage(prepared.catalogBlock)],
          observer: { event(event) {
            progress?.event(event);
            record(event);
            if ("block" in event && event.block.completion) contextUsage.used = event.block.completion.usage?.input ?? null;
            env.event(event);
          } },
        }, { content, output });
        return env.publishProgress ? runtime.execution.withProgress(access, submit, env.progressGroup) : submit();
      });
    });
  }

  async function advance(signal: AbortSignal, turn: string | null, maintain: ReturnType<typeof createContextMaintenance>, index?: number) {
    let mode: MaintenanceMode | "work" = "auto";
    for (;;) {
      const result = await next(signal, turn, maintain, mode, index);
      if (typeof result !== "string") return result;
      if (result === "ready" || (result === "compacted" && index === undefined)) return;
      mode = result === "compacted" ? "work" : result;
    }
  }

  return {
    predict(signal: AbortSignal, turn: string) {
      const { agent, target, interactive } = env.select();
      const model = formatModelExpression(target);
      const info = runtime.models.list().find(entry => entry.model === model);
      const thinking = info && availableThinkingLevels(info)[0];
      const predictionTarget = thinking ? { ...target, thinking } : target;
      return withRequest(signal, { agent, interactive, target: predictionTarget }, async scope => {
        const { base, messagesFor, content } = await prepare(scope, agent);
        const { messages } = await messagesFor({ kind: "prediction" });
        return collectPrediction(scope.stream({
          ...base, purpose: "composer-prediction", usage: [agentTurnUsage(agent.id, access.id, turn)],
          messages: [...messages, { kind: "input", parts: [{ kind: "text", text: predictionPrompt }] }],
        }, { content }), measured);
      });
    },
    planCompaction() {
      // Synchronous admission only. Actual segment sizes use the complete prepared prompt.
      const { target } = env.select();
      const model = formatModelExpression(target);
      const info = runtime.models.list().find(entry => entry.model === model);
      const { context } = env.capture().timeline.snapshot(info);
      if (!context.groups.length) return null;
      const command = { through: context.path.at(-1)!.id };
      return async (signal: AbortSignal) => {
        const maintain = createContextMaintenance();
        let step;
        do { step = await next(signal, null, maintain, command); } while (step === "segment");
        return command.through;
      };
    },
    run(signal: AbortSignal, turns: AgentTurns) {
      const maintain = createContextMaintenance();
      let turn: string | null = null;
      return runAgentLoop({
        retry: { maxRetries: agentRequestRetries, ...turns.retry },
        requestLimit: turns.requestLimit, consume: turns.consume, nextTurn: turns.nextTurn,
        async completed() {
          if (turns.finish) turns.finish();
          else await advance(signal, turn, maintain);
        },
        async request(index) {
          if (!index) turn = turns.turnId();
          const result = (await advance(signal, turn, maintain, index))!;
          measured(result.completion?.usage ?? null, result.response);
          if (result.reason === "failed") {
            return { reason: result.reason, hasTools: false, details: result.details, retryable: result.retryable,
              onFailure: () => env.failed?.(result),
              halt: result.code === "event_delivery" || result.code === "native_compaction_failed" };
          }
          return { reason: result.reason, hasTools: result.tools.length > 0 };
        },
      }, signal);
    },
  };
}
