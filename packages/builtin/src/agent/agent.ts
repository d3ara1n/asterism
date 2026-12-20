import {
  formatModelExpression, type LanguageModelTarget, type ModelResponse, type ModelRunEvent, type ModelRunResult,
  type ModelRunObserver, type ResourceRef, type ResourceSnapshot, type SystemPrompt, type Usage,
} from "@asterism-app/sdk/contracts";
import type {
  ContentReader, ExecutionServices, LanguageModelProviderUsage, LanguageModelServices, ResourceModelRequest, RetainedContentScope,
} from "@asterism-app/sdk/runtime";
import type { AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import type { captureAgentContextTransforms } from "@asterism-app/builtin-api/runtime";
import { runAgentLoop, type AgentLoopPort } from "./loop.ts";
import { agentRequestRetries } from "./retry.ts";
import { createContextMaintenance, planCompaction, type MaintenanceContext } from "./context-maintenance.ts";
import { maintenanceBudget } from "./compression.ts";
import { estimateSystemTokens } from "./context-budget.ts";
import { nativeCheckpoint } from "./context-projection.ts";
import { projectWork } from "./work-projection.ts";
import { responseRecorder, type AgentTimeline } from "./timeline.ts";
import { agentRequestExtensions } from "./request-context.ts";
import { contextPhantoms } from "./response-messages.ts";
import { agentTurnUsage } from "./usage.ts";
import { skillCatalogUsage } from "../skills/usage.ts";
import type { AgentRequests } from "./request-scope.ts";
import type { MaintenancePlan } from "./maintenance-generation.ts";
import type { createRequestAssembly } from "./preparation.ts";
import type { createAttachmentProjection } from "./attachments.ts";

export interface AgentRuntime {
  requests: AgentRequests;
  models: Pick<LanguageModelServices, "list" | "stream">;
  execution: ExecutionServices;
  prepareRequest: ReturnType<typeof createRequestAssembly>;
  transforms?(): ReturnType<typeof captureAgentContextTransforms>;
  userAgent: string;
  usage: Pick<LanguageModelProviderUsage, "consume">;
}

type Prepared = Awaited<ReturnType<AgentRuntime["prepareRequest"]["forRequest"]>>;
interface Selection { agent: AgentConfiguration; target: LanguageModelTarget; interactive: boolean }
interface AgentEnvironment {
  id: string;
  access: ResourceRef;
  purpose: string;
  tools?: ResourceModelRequest["tools"];
  select(): Selection;
  capture(): {
    timeline: AgentTimeline;
    content: ContentReader;
    output?: RetainedContentScope;
    linked: readonly ResourceSnapshot[];
  };
  /** A prepared prompt includes resource files; a synchronous estimate keeps manual admission free of I/O. */
  budgetPrompt: "estimate" | "prepared";
  projectAttachments?: ReturnType<typeof createAttachmentProjection>;
  beginMaintenance(kind: Parameters<MaintenanceContext["begin"]>[0], tokensBefore: number, model: string): ReturnType<MaintenanceContext["begin"]>;
  maintained?: MaintenanceContext["apply"];
  measured?(usage: Usage | null): void;
  requestStarted?(index: number, target: LanguageModelTarget, system: SystemPrompt): void;
  event(event: ModelRunEvent): void;
  failed?(result: Extract<ModelRunResult, { reason: "failed" }>): void;
  error?(error: unknown, signal: AbortSignal): void;
  publishProgress?: boolean;
}

interface AgentTurns extends Pick<AgentLoopPort, "consume" | "nextTurn" | "requestLimit"> {
  turnId(): string | null;
  retry: Omit<NonNullable<AgentLoopPort["retry"]>, "maxRetries">;
  /** A terminal conversation can finish immediately instead of preparing for the next input. */
  finish?(): void;
}

/** One execution pipeline for every conversation. Storage, resource access and task lifetime belong to the container. */
export function createAgent(runtime: AgentRuntime, env: AgentEnvironment) {
  const { access, id } = env;
  const measured = (usage: Usage | null, response: ModelResponse | null) => {
    env.measured?.(usage);
    if (response) runtime.usage.consume(response);
  };
  function capture(turn: string | null, selection = env.select(), source = env.capture(), prompt?: Prepared) {
    const { agent, target, interactive } = selection;
    const model = formatModelExpression(target);
    const info = runtime.models.list().find(entry => entry.model === model);
    const { timeline, content, output, linked } = source;
    const { context, parentId, initialTurn } = timeline.snapshot(info);
    const base = {
      access, interactive, target, agent: agent.id, tools: env.tools,
      resources: { allow: agent.resources ?? undefined, exclude: agent.excludeResources ?? undefined },
      userAgent: runtime.userAgent, conversationId: `${access.sessionId}:${id}`, checkpoint: nativeCheckpoint(context),
    };
    const workUnit = agentTurnUsage(agent.id, access.id, turn);
    async function prepare(signal: AbortSignal, plan?: MaintenancePlan) {
      const prepared = prompt ?? await runtime.prepareRequest.forRequest(agent, linked, signal);
      const segment = plan && plan.kind !== "shake" ? { ...context, groups: context.groups.slice(0, plan.read) } : context;
      const transforms = runtime.transforms?.();
      const projected = projectWork(segment, access.sessionId, id, transforms ? initialTurn() : 0,
        transforms, plan?.kind === "shake" ? plan.targets : undefined);
      const messages = env.projectAttachments
        ? await env.projectAttachments(projected, access.sessionId, content, info?.capabilities.inputModalities ?? [], signal)
        : projected;
      return { prepared, request: { ...base, system: prepared.system, messages } };
    }
    function maintenance(): MaintenanceContext {
      const system = prompt?.system ?? runtime.prepareRequest.estimate(agent).system;
      const budget = maintenanceBudget(context, info, model, estimateSystemTokens(system, runtime.execution.toolDeclarations(base)));
      return {
        ...budget,
        prepare: async (signal, plan) => ({
          ...(await prepare(signal, plan)).request, content, usage: turn === null ? undefined : [workUnit],
        }),
        measured: (completion, response) => measured(completion.usage, response),
        begin: kind => env.beginMaintenance(kind, budget.tokensBefore, model),
        apply(result) {
          timeline.maintain(result);
          env.maintained?.(result);
        },
      };
    }
    async function execute(index: number, signal: AbortSignal) {
      const { prepared, request } = await prepare(signal);
      const record = responseRecorder(timeline);
      const state = { role: agent.id, model, thinking: target.thinking ?? null };
      env.requestStarted?.(index, target, prepared.system);
      return runtime.requests.run({ agentId: id, state, timeline: context, messages: request.messages }, executionId => {
        const submit = (progress?: ModelRunObserver) => runtime.execution.run({
          ...request, executionId, requestParentId: parentId, purpose: env.purpose, contextPhantoms, signal,
          completionExtensions: input => agentRequestExtensions(prepared.blocks, input, context.checkpoint?.record.id ?? null),
          usage: [workUnit, ...skillCatalogUsage(prepared.catalogBlock)],
          observer: { event(event) {
            progress?.event(event);
            record(event);
            env.event(event);
          } },
        }, { content, output });
        return env.publishProgress ? runtime.execution.withProgress(access, submit) : submit();
      });
    }
    return { maintenance, execute };
  }

  return {
    planCompaction: () => planCompaction(runtime, () => capture(null).maintenance()),
    run(signal: AbortSignal, turns: AgentTurns) {
      const maintain = createContextMaintenance(runtime, signal);
      let turn: string | null = null;
      return runAgentLoop({
        retry: { maxRetries: agentRequestRetries, ...turns.retry },
        requestLimit: turns.requestLimit, consume: turns.consume, nextTurn: turns.nextTurn,
        async completed() {
          if (turns.finish) turns.finish();
          else await maintain(() => capture(turn).maintenance());
        },
        async request(index) {
          if (!index) turn = turns.turnId();
          const selection = env.select(), source = env.capture();
          const prompt = env.budgetPrompt === "prepared"
            ? await runtime.prepareRequest.forRequest(selection.agent, source.linked, signal) : undefined;
          const recapture = () => prompt ? capture(turn, selection, env.capture(), prompt) : capture(turn);
          let frame = capture(turn, selection, source, prompt);
          const pending = maintain(() => recapture().maintenance(), frame.maintenance());
          if (pending) {
            await pending;
            frame = recapture();
          }
          let result: ModelRunResult;
          try { result = await frame.execute(index, signal); }
          catch (error) {
            if (!env.error) throw error;
            env.error(error, signal);
            return { reason: signal.aborted ? "cancelled" : "failed", hasTools: false };
          }
          measured(result.completion?.usage ?? null, result.response);
          if (result.reason === "failed") {
            env.failed?.(result);
            return { reason: result.reason, hasTools: false, details: result.details, retryable: result.retryable,
              halt: result.code === "event_delivery" || result.code === "native_compaction_failed" };
          }
          return { reason: result.reason, hasTools: result.tools.length > 0 };
        },
      }, signal);
    },
  };
}
