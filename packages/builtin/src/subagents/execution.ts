import {
  formatModelExpression, parseModelExpression, type ModelBlock, type ModelLiveBlock,
  type ModelRunEvent, type LanguageModelTarget, type ResourceRef, type Usage,
} from "@asterism-app/sdk/contracts";
import { PluginApiError, type ContentServices, type ExecutionServices, type LanguageModelProviderUsage, type LanguageModelServices } from "@asterism-app/sdk/runtime";
import { agentResponseBlockSchema, type AgentConfiguration, type AgentResponseBlock, type ModelRole } from "@asterism-app/builtin-api/contracts";
import { resolveRoleTarget } from "../configuration/runtime.ts";
import type { createRequestAssembly } from "../agent/preparation.ts";
import { runAgentLoop, type AgentLoopStatus } from "../agent/loop.ts";
import { contextPhantoms } from "../agent/response-messages.ts";
import { agentRequestRetries } from "../agent/retry.ts";
import { estimateItems, estimateNativeTokens, estimateSystemTokens } from "../agent/context-budget.ts";
import { createContextMaintenance } from "../agent/context-maintenance.ts";
import { estimateShakeMarkers } from "../agent/context-shake.ts";
import { ended, type DelegationInput, type FinishedStatus, type TaskCompletion, type TaskSnapshot, type ProcessBlock } from "./contract.ts";
import type { AuditLog } from "./audit.ts";
import { activityOf, toolCall, type DeliveredSteer, type RecordedMaintenance } from "./activity.ts";
import { activeSubagentMessages, appendSubagentResponse, estimateSubagentContext, planSubagentCompression,
  shakeSubagentContext, type SubagentContextState } from "./compression.ts";
import { agentTurnUsage } from "../agent/usage.ts";
import { skillCatalogUsage } from "../skills/usage.ts";

/** Session-level resource topology/identity tools and Agent-only state tools excluded from pool-hosted subagents. */
export const subagentExcludedTools = [
  "creation_list",
  "creation_inspect",
  "resource_create",
  "resource_link",
  "resource_rename",
  "resource_remove",
  "session_name",
  "session_rename",
  "get_agent_state",
] as const;

export interface ActiveRun {
  snapshot: TaskSnapshot;
  queue: string[];
  /** Delivered steering with its position among finalized blocks, for the activity log. */
  steers: DeliveredSteer[];
  /** Context maintenance with their position among finalized blocks, for the activity log. */
  maintenance: RecordedMaintenance[];
  accepting: boolean;
  startedAt: number | null;
  blocks: ProcessBlock[];
  live: ModelLiveBlock[];
  audit: AuditLog;
}
export interface ExecutionDependencies {
  access: ResourceRef;
  configuration(): { agents: readonly AgentConfiguration[]; roles: readonly ModelRole[] };
  prepare: ReturnType<typeof createRequestAssembly>;
  models: Pick<LanguageModelServices, "stream" | "list">;
  execution: ExecutionServices;
  content: ContentServices;
  usage: Pick<LanguageModelProviderUsage, "consume">;
  userAgent: string;
  changed(): void;
  auditFailed(runId: string, error: unknown): void;
}

function resolveAgent(configuration: ReturnType<ExecutionDependencies["configuration"]>, role: string): AgentConfiguration {
  const agent = configuration.agents.find(agent => agent.id === role && agent.enabled);
  if (!agent) throw new PluginApiError("unavailable", `Agent role ${role} is unavailable.`);
  return agent;
}

/** An explicit task selection replaces both the role's model and thinking level. */
export function resolveTask(configuration: ReturnType<ExecutionDependencies["configuration"]>, input: Pick<DelegationInput, "role" | "model">): {
  agent: AgentConfiguration; target: LanguageModelTarget;
} {
  const agent = resolveAgent(configuration, input.role);
  if (input.model) {
    const target = parseModelExpression(input.model.model)!;
    return { agent, target: { ...target, ...(input.model.thinking === null ? {} : { thinking: input.model.thinking }) } };
  }
  return { agent, target: resolveRoleTarget(configuration.roles, agent.modelRole ?? "default") };
}

const tokenFields = ["input", "output", "total", "reasoning", "cacheRead", "cacheWrite"] as const;
export function accumulateUsage(previous: Usage, next: Usage | null, first: boolean): Usage {
  const usage = { ...previous };
  for (const field of tokenFields) {
    const value = next?.[field] ?? null;
    usage[field] = first ? value : previous[field] === null || value === null ? null : previous[field] + value;
  }
  return usage;
}

/** How a run's execution ended: the loop result or a thrown error, and an interruption observed on its signals. */
export type RunEnding =
  | { kind: "loop"; status: AgentLoopStatus; failure: { code: string; message: string } | null }
  | { kind: "error"; error: unknown };
export type RunInterruption = { kind: "time" } | { kind: "cancelled"; reason: unknown } | null;

/** Single outcome decision: an interruption outranks an error, which outranks the loop result. */
export function classify(ending: RunEnding, interruption: RunInterruption): FinishedStatus {
  if (interruption?.kind === "time") return ended("partial", "budget_exceeded", "The task reached its time budget.");
  if (interruption?.kind === "cancelled")
    return ended("cancelled", "cancelled", interruption.reason instanceof Error ? interruption.reason.message : "The task was cancelled.");
  if (ending.kind === "error") {
    const { error } = ending;
    return ended("failed", error instanceof PluginApiError ? error.reason ?? error.code : "execution_failed",
      error instanceof Error ? error.message : String(error));
  }
  switch (ending.status) {
    case "completed": return ended("succeeded");
    case "limited": return ended("partial", "budget_exceeded", "The task reached its request budget.");
    case "cancelled": return ended("cancelled", "cancelled", "The task was cancelled.");
    case "failed": return ended("failed", ending.failure?.code ?? "execution_failed", ending.failure?.message ?? "The task failed.");
  }
}

/** The runtime owns this conversation; the pool and its records receive only projections and its final report. */
export async function executeSubagent(run: ActiveRun, signal: AbortSignal, deps: ExecutionDependencies): Promise<TaskCompletion> {
  const snapshot = run.snapshot, started = performance.now();
  run.startedAt = started;
  const budget = new AbortController();
  let exhausted = false;
  const current = AbortSignal.any([signal, budget.signal]);
  return deps.content.withScope(async content => {
    run.audit.start(content);
    const context: SubagentContextState = {
      groups: [],
      checkpoint: null, nativeTokens: 0,
      anchor: null,
    };
    if (snapshot.input.context) context.groups.push({ items: [{ kind: "context", parts: [{ kind: "text", text: snapshot.input.context }] }] });
    const addInput = (text: string) => context.groups.push({ items: [{ kind: "input", parts: [{ kind: "text", text }] }] });
    addInput(snapshot.input.task);
    run.audit.append({ type: "input", messages: activeSubagentMessages(context) });
    const consume = () => {
      const inputs = run.queue.splice(0);
      for (const text of inputs) addInput(text);
      for (const text of inputs) run.steers.push({ at: run.blocks.length, text });
      if (inputs.length) run.audit.append({ type: "steering-delivered", messages: inputs });
      return inputs.length > 0;
    };
    let hasUsage = false;
    const recordUsage = (next: Usage | null) => {
      Object.assign(snapshot.output.usage, accumulateUsage(snapshot.output.usage, next, !hasUsage));
      hasUsage = true;
    };
    let ending: RunEnding;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      current.throwIfAborted();
      const { agent, target } = resolveTask(deps.configuration(), snapshot.input);
      const modelExpression = formatModelExpression(target);
      snapshot.output.usage.model = modelExpression;
      snapshot.status = { phase: "running", activity: "starting" };
      timer = setTimeout(() => { if (!current.aborted) { exhausted = true; budget.abort(); } }, agent.subagent.budget.maxDurationSeconds * 1000);
      consume(); deps.changed();
      let parent: string | null = null;
      const maintain = createContextMaintenance<number>(deps, current);
      let failure: { code: string; message: string } | null = null;
      const status = await runAgentLoop({
        retry: {
          maxRetries: agentRequestRetries,
          requesting: () => { if (snapshot.status.phase === "running") snapshot.status.activity = "starting"; deps.changed(); },
          waiting: () => { if (snapshot.status.phase === "running") snapshot.status.activity = "retrying"; deps.changed(); },
        },
        requestLimit: () => agent.subagent.budget.maxRequests,
        completed: async () => { run.accepting = false; },
        consume,
        nextTurn: () => false,
        async request(index) {
          const blocks: AgentResponseBlock[] = [];
          const submitted = new Set<string>();
          const currentAgent = resolveAgent(deps.configuration(), snapshot.input.role);
          const prepared = await deps.prepare.forRequest({ ...currentAgent, systemPrompt: [
            currentAgent.systemPrompt,
            currentAgent.subagent.instructions,
          ].filter(text => text.trim()).join("\n\n") }, deps.access, current);
          const request = {
            access: deps.access, interactive: false, target, agent: currentAgent.id,
            resources: { allow: currentAgent.resources ?? undefined, exclude: currentAgent.excludeResources ?? undefined },
            userAgent: deps.userAgent, conversationId: `${deps.access.sessionId}:${snapshot.input.runId}`,
            tools: { exclude: [...subagentExcludedTools] }, system: prepared.system,
          };
          const turnUsage = agentTurnUsage(currentAgent.id, deps.access.id, snapshot.input.runId);
          const info = deps.models.list().find(entry => entry.model === modelExpression);
          const systemTokens = estimateSystemTokens(prepared.system, deps.execution.toolDeclarations(request));
          await maintain(() => {
            const tokensBefore = estimateSubagentContext(context, systemTokens);
            return {
              tokensBefore, window: info?.contextWindow, native: info?.compaction === "native",
              fixedTokens: systemTokens + context.nativeTokens + estimateItems(activeSubagentMessages({ ...context, groups: [] })),
              reviewed: run.maintenance.findLast(entry => entry.state === "done")?.kind === "shake",
              shakeMarkers: () => estimateShakeMarkers(context.groups.flatMap(group => group.results ? [...group.results.values()] : [])),
              planCompression: capacity => planSubagentCompression(context, capacity),
              prepare: (_, plan) => ({ ...request, content, usage: [turnUsage],
                checkpoint: context.checkpoint?.kind === "native" ? context.checkpoint : undefined,
                messages: plan.kind === "shake" ? activeSubagentMessages(context, plan.targets)
                  : activeSubagentMessages({ ...context, groups: context.groups.slice(0, plan.read) }) }),
              measured(completion, response) {
                recordUsage(completion.usage);
                if (response) deps.usage.consume(response);
              },
              begin(kind) {
                const marker: RecordedMaintenance = { kind, at: run.blocks.length, state: "running" };
                run.maintenance.push(marker);
                if (snapshot.status.phase === "running") snapshot.status.activity = kind === "shake" ? "shaking" : "compressing";
                snapshot.output.usage.elapsedMs = Math.round(performance.now() - started);
                deps.changed();
                return (status, error) => {
                  marker.state = status === "completed" ? "done" : status;
                  if (error) run.audit.append({ type: kind, status: "failed", tokensBefore, model: modelExpression, error });
                  if (snapshot.status.phase === "running") snapshot.status.activity = "starting";
                  snapshot.output.usage.elapsedMs = Math.round(performance.now() - started);
                  deps.changed();
                };
              },
              apply(result) {
                if (result.type === "shake") {
                  shakeSubagentContext(context, result.reasons);
                  run.audit.append({ ...result, status: "completed" });
                } else {
                  const { keptFrom, ...checkpoint } = result;
                  context.checkpoint = checkpoint.content;
                  context.nativeTokens = checkpoint.content.kind === "native"
                    ? estimateNativeTokens(checkpoint.content, checkpoint.completion.usage?.output) : 0;
                  context.groups = context.groups.slice(keptFrom);
                  context.anchor = null;
                  run.audit.append({ ...checkpoint, status: "completed" });
                }
              },
            };
          });
          const groupsBefore = context.groups.length;
          const messages = activeSubagentMessages(context);
          snapshot.output.usage.requests++;
          const event = (event: ModelRunEvent): undefined => {
            if (event.type === "progress") {
              run.live = [...event.blocks];
              const last = event.blocks.at(-1);
              if (snapshot.status.phase === "running" && last) {
                snapshot.status.activity = last.kind === "toolcall" ? `tool:${toolCall(last.name, last.input, last.draft).name}` : last.kind;
              }
            } else {
              run.audit.append({ type: "execution", event });
              if (event.type === "block" || event.type === "tool.begin" || event.type === "tool.complete") {
                const block = agentResponseBlockSchema.parse(event.block);
                const replace = (items: ModelBlock[]) => {
                  const at = items.findIndex(block => block.responseId === event.block.responseId && block.ordinal === event.block.ordinal);
                  if (at < 0) items.push(block); else items[at] = block;
                };
                replace(blocks); replace(run.blocks);
                if (event.type === "tool.begin") submitted.add(event.block.callId);
              }
              if (event.type === "diagnostic" && event.level === "error") failure = { code: event.code, message: event.message };
            }
            snapshot.output.usage.elapsedMs = Math.round(performance.now() - started);
            deps.changed();
          };
          run.audit.append({ type: "request", index, target, system: prepared.system });
          const response = await deps.execution.run({
            ...request, checkpoint: context.checkpoint?.kind === "native" ? context.checkpoint : undefined,
            signal: current, requestParentId: parent, purpose: "subagent", messages, contextPhantoms, observer: { event },
            usage: [turnUsage, ...skillCatalogUsage(prepared.catalogBlock)],
          }, { content, output: content });
          parent = response.responseId;
          const reportedInput = response.completion?.usage?.input;
          if (reportedInput != null) context.anchor = { input: reportedInput, afterGroupCount: groupsBefore };
          appendSubagentResponse(context, blocks, submitted);
          const last = [...blocks].sort((a, b) => a.ordinal - b.ordinal).findLast(block => block.kind === "text");
          if (last?.kind === "text") snapshot.output.result = last.text;
          recordUsage(response.completion?.usage ?? null);
          if (response.response) deps.usage.consume(response.response);
          if (response.reason === "failed" && !failure)
            failure = { code: response.code, message: response.details?.message ?? "The model request failed." };
          return { reason: response.reason, hasTools: response.tools.length > 0,
            ...(response.reason === "failed" ? { retryable: response.retryable, details: response.details } : {}) };
        },
      }, current);
      ending = { kind: "loop", status, failure };
    } catch (error) {
      ending = { kind: "error", error };
    } finally {
      clearTimeout(timer);
      run.accepting = false;
      run.live = [];
      snapshot.output.usage.elapsedMs = Math.round(performance.now() - started);
      if (snapshot.status.phase === "running") snapshot.status.activity = "finalizing";
      deps.changed();
    }
    const interruption: RunInterruption = exhausted ? { kind: "time" } : signal.aborted ? { kind: "cancelled", reason: signal.reason } : null;
    snapshot.output.undelivered = run.queue.splice(0);
    snapshot.output.activity = activityOf(run.blocks, [], run.steers, run.maintenance);
    const completion: TaskCompletion = { status: classify(ending, interruption), output: snapshot.output, finishedAt: new Date().toISOString() };
    run.audit.append({ type: "finished", completion });
    try { await run.audit.close(); }
    catch (error) { deps.auditFailed(snapshot.input.runId, error); }
    return completion;
  });
}
