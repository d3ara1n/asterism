import { PluginApiError, type ObjectExecutor, type ObjectReader, type PluginTasks, type LanguageModelServices, type ExecutionServices, type LanguageModelProviderUsage } from "@asterism-app/sdk/runtime";
import { ResourceNoticeRaised, describeError, errorMessage, formatModelExpression, type ResourceRef, type ResourceNotice, type ModelRunObserver, type ModelRunResult } from "@asterism-app/sdk/contracts";
import { ContextShake, ContextCheckpoint, Execution, ToolExecution, AgentTurnEnded, type AgentTurnEndReason } from "@asterism-app/builtin-api/contracts";
import { runAgentLoop } from "./loop.ts";
import { agentRequestRetries } from "./retry.ts";
import { agentRequestExtensions } from "./request-context.ts";
import { contextPhantoms } from "./response-messages.ts";
import { feedbackOrigin } from "./feedback.ts";
import type { createAgentFeedback } from "./feedback-state.ts";
import { selectionOf, type AgentSelectionService } from "./selection.ts";
import type { createAttachmentProjection } from "./attachments.ts";
import type { createRequestAssembly } from "./preparation.ts";
import { projectAgentContext } from "./projection.ts";
import { nativeCheckpoint, reviewedSinceCheckpoint } from "./context-projection.ts";
import { createWorkProjection, type WorkMessages } from "./work-projection.ts";
import { checkpointTokens, estimateContext, planCompression } from "./compression.ts";
import { estimateSystemTokens } from "./context-budget.ts";
import { MaintenanceFailure, planCompaction, createContextMaintenance, type MaintenanceContext } from "./context-maintenance.ts";
import { estimateShakeMarkers } from "./context-shake.ts";
import type { MaintenancePlan } from "./maintenance-generation.ts";
import { deliverDrafts } from "./drafts.ts";
import { turnStartRead } from "./input-message.ts";
import { agentTurnUsage } from "./usage.ts";
import { skillCatalogUsage } from "../skills/usage.ts";
import { readRecords } from "../shared/record-reading.ts";
import type { AgentRequestState } from "./self-state/contract.ts";

interface AgentControllerDependencies {
  selection: AgentSelectionService;
  tasks: PluginTasks;
  models: LanguageModelServices;
  execution: ExecutionServices;
  requestObject(ref: ResourceRef): ObjectReader;
  prepareRequest: ReturnType<typeof createRequestAssembly>;
  projectMessages?: WorkMessages;
  projectAttachments?: ReturnType<typeof createAttachmentProjection>;
  userAgent: string;
  usage?: Pick<LanguageModelProviderUsage, "consume">;
  feedback: ReturnType<typeof createAgentFeedback>;
}

/** Bind the Agent loop to resource scheduling, timeline records, persistent drafts, and workbench feedback. */
export function createAgentController(deps: AgentControllerDependencies) {
  const projectMessages = deps.projectMessages ?? createWorkProjection();
  // One owned task accepts inputs at a time; task cleanup remains tracked by the host lifecycle.
  const active = new Map<string, { key: string; startedAt: number; entered: boolean; request: AgentRequestState | null; end(reason: AgentTurnEndReason): void }>();
  const waiters = new Map<string, Set<() => void>>();
  // Conversation and compression exits both release callers waiting for this Agent to settle.
  const finish = (id: string) => {
    active.delete(id);
    const pending = waiters.get(id);
    waiters.delete(id);
    for (const wake of pending ?? []) wake();
  };
  let execution = 0;
  const running = (object: ObjectReader) => {
    const run = active.get(object.ref.id);
    return !!run && deps.tasks.has(run.key);
  };
  const idle = (object: ObjectReader) => {
    if (running(object)) throw new PluginApiError("conflict", "This agent is running. Cancel or wait for it to finish.");
  };
  const noticeKinds = { completed: "success", failed: "error", limited: "attention" } as const satisfies Record<Exclude<AgentTurnEndReason, "cancelled">, ResourceNotice["kind"]>;
  const publishResult = (object: ObjectExecutor, reason: AgentTurnEndReason) => {
    if (reason !== "cancelled") object.events.publish(ResourceNoticeRaised, {
      title: object.snapshot()!.title, kind: noticeKinds[reason],
    });
  };
  const report = (object: ObjectExecutor, error: unknown, signal: AbortSignal) => {
    if (signal.aborted) return;
    const details = describeError(error);
    deps.feedback.report(object, { form: "incident", origin: feedbackOrigin(error),
      code: error instanceof PluginApiError ? error.code : "execution_failed",
      message: errorMessage(error, "Agent execution failed."), details });
  };
  // Task registration is synchronous; callers check their domain conditions before handing off owned work.
  const startTask = (object: ObjectExecutor,
    work: (signal: AbortSignal) => Promise<AgentTurnEndReason>,
    ended: (reason: AgentTurnEndReason, entered: boolean) => () => void) => {
    const run = {
      key: `agent:${object.ref.id}:${++execution}`, startedAt: Date.now(), entered: false, request: null as AgentRequestState | null,
      end(reason: AgentTurnEndReason) {
        const notify = ended(reason, run.entered);
        finish(object.ref.id);
        object.invalidate();
        notify();
      },
    };
    active.set(object.ref.id, run);
    let started: boolean;
    try { started = deps.tasks.start(run.key, async signal => {
      run.entered = true;
      let reason: AgentTurnEndReason = "failed";
      try {
        reason = await deps.execution.withActivity(object.ref, context => work(context.signal), { signal });
      } catch (error) {
        reason = signal.aborted ? "cancelled" : "failed";
        if (!(error instanceof MaintenanceFailure)) report(object, error, signal);
      } finally { run.end(reason); }
    }, { object: object.ref }); }
    catch (error) { run.end("failed"); throw error; }
    if (!started) {
      run.end("failed");
      throw new PluginApiError("unavailable", "The agent task could not be started.");
    }
    object.invalidate();
  };
  const captureRequest = (object: ObjectReader, interactive = true) => {
    const selection = selectionOf(object).selection;
    const agent = deps.selection.agent(selection);
    const target = deps.selection.target(selection);
    const model = formatModelExpression(target);
    // A turn can append inputs after the task's object handle captured its content path.
    const requestObject = deps.requestObject(object.ref);
    const snapshot = requestObject.session.snapshot(), content = requestObject.content;
    const info = deps.models.list().find(entry => entry.model === model);
    const context = projectAgentContext(snapshot, object.ref.id, info);
    const base = {
      access: object.ref, interactive, target, agent: agent.id,
      resources: { allow: agent.resources ?? undefined, exclude: agent.excludeResources ?? undefined },
      userAgent: deps.userAgent, conversationId: `${object.ref.sessionId}:${object.ref.id}`,
      checkpoint: nativeCheckpoint(context),
    };
    return { agent, model, target, snapshot, content, context, info, base, async prepare(signal: AbortSignal, plan?: MaintenancePlan<string>) {
      const prepared = await deps.prepareRequest.forRequest(agent, object.ref, signal, snapshot);
      const segment = plan && plan.kind !== "shake" ? { ...context, groups: context.groups.slice(0, plan.read) } : context;
      const projected = projectMessages(snapshot, object.ref.id, false, plan?.kind === "shake" ? plan.targets : undefined, segment);
      const modalities = info?.capabilities.inputModalities ?? [];
      const messages = deps.projectAttachments ? await deps.projectAttachments(projected, snapshot.id, content, modalities, signal) : projected;
      return { prepared, request: { ...base, system: prepared.system, messages } };
    } };
  };
  const maintenance = (object: ObjectExecutor, turn: string | null = null, captured = captureRequest(object)): MaintenanceContext<string> => {
    const { agent, model, context, info, base, content, prepare } = captured;
    const systemTokens = estimateSystemTokens(deps.prepareRequest.estimate(agent).system, deps.execution.toolDeclarations(base));
    return {
      tokensBefore: estimateContext(context, object.ref.id, model, systemTokens),
      fixedTokens: systemTokens + checkpointTokens(context),
      window: info?.contextWindow,
      native: info?.compaction === "native",
      reviewed: reviewedSinceCheckpoint(context, object.ref.id),
      shakeMarkers: () => estimateShakeMarkers(context.groups.flatMap(group =>
        group.resultRecords ? Array.from(group.resultRecords.values(), record => record.id) : [])),
      planCompression: capacity => planCompression(context, capacity),
      prepare: async (signal, plan) => ({
        ...(await prepare(signal, plan)).request, content,
        ...(turn !== null ? { usage: [agentTurnUsage(agent.id, object.ref.id, turn)] } : {}),
      }),
      measured(_completion, response) { if (response) deps.usage?.consume(response); },
      begin: operation => deps.feedback.beginMaintenance(object, operation),
      apply(result) {
        object.commit(writer => {
          const { model, completion, tokensBefore } = result;
          if (result.type === "shake") writer.append(ContextShake, { reasons: result.reasons, model, completion, tokensBefore });
          else writer.append(ContextCheckpoint, { keptFrom: result.keptFrom, content: result.content, model, completion, tokensBefore });
        });
      },
    };
  };
  return {
    running,
    startedAt: (object: ObjectReader) => running(object) ? active.get(object.ref.id)!.startedAt : null,
    currentRequest: (object: ObjectReader) => active.get(object.ref.id)?.request ?? null,
    /** Waits for the current conversation or compression task to exit. Later input may start another task. */
    settled(object: ObjectReader, signal: AbortSignal): Promise<void> {
      signal.throwIfAborted();
      if (!running(object)) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const set = waiters.get(object.ref.id) ?? new Set<() => void>();
        waiters.set(object.ref.id, set);
        const abort = () => { set.delete(wake); reject(signal.reason); };
        const wake = () => { signal.removeEventListener("abort", abort); resolve(); };
        set.add(wake);
        signal.addEventListener("abort", abort, { once: true });
      });
    },
    cancel(object: ObjectExecutor) {
      const run = active.get(object.ref.id);
      if (!run) return;
      deps.tasks.cancel(run.key);
      // A task cancelled before entry never reaches its body's finally.
      if (!run.entered) run.end("cancelled");
    },
    /** Starts a context-only interlude. No eligible prefix is a normal no-op, not a task or a turn. */
    compact(object: ObjectExecutor): boolean {
      idle(object);
      const compress = planCompaction(deps, () => maintenance(object));
      if (!compress) return false;
      startTask(object, async signal => {
        const completed = await compress(signal);
        return completed ? "completed" : "failed";
      }, (reason, entered) => {
        if (!entered) deps.feedback.beginMaintenance(object, "compression")(reason === "cancelled" ? "cancelled" : "failed");
        return () => publishResult(object, reason);
      });
      return true;
    },
    start(object: ObjectExecutor, options?: { readonly interactive?: boolean }) {
      let turnInteractive = options?.interactive ?? true;
      idle(object);
      const boundary = () => {
        const snapshot = object.session.snapshot();
        const input = readRecords(turnStartRead(object.ref.id), snapshot.records.all);
        return { inputId: input?.id ?? null, position: snapshot.position };
      };
      startTask(object, async signal => {
        let turn: string | null = null;
        const maintain = createContextMaintenance<string>(deps, signal);
        const capture = () => maintenance(object, turn, captureRequest(object, turnInteractive));
        return runAgentLoop({
          retry: {
            maxRetries: agentRequestRetries,
            requesting: attempt => deps.feedback.activity(object, attempt ? { attempt, max: agentRequestRetries, resumeAt: null } : null),
            waiting: (attempt, resumeAt) => deps.feedback.activity(object, { attempt, max: agentRequestRetries, resumeAt }),
          },
          consume: () => deliverDrafts(object, "request"),
          nextTurn(reason) {
            const ended = boundary();
            if (!deliverDrafts(object, "turn")) return false;
            // Follow-up drafts open a new turn governed by host capability rather than inheriting an earlier unattended flag.
            turnInteractive = true;
            object.events.publish(AgentTurnEnded, { ...ended, reason, settled: false });
            return true;
          },
          completed: async () => maintain(capture),
          async request(index, current) {
            if (index === 0) turn = readRecords(turnStartRead(object.ref.id), object.session.snapshot().records.all)?.id ?? null;
            // Preparation failures end execution before consuming another input.
            let captured = captureRequest(object, turnInteractive);
            const pending = maintain(capture, maintenance(object, turn, captured));
            if (pending) {
              await pending;
              captured = captureRequest(object, turnInteractive);
            }
            const toolRecords = new Map<string, string>();
            const observer: ModelRunObserver = {
              event(event) {
                if (event.type === "progress") return;
                if (event.type === "diagnostic") {
                  // A recorded level picks the form: a failure stays an incident, anything else merely happened.
                  deps.feedback.report(object, event.level === "error"
                    ? { form: "incident", origin: event.origin, code: event.code, message: event.message,
                        ...(event.details ? { details: event.details } : {}),
                        ...(event.responseId ? { responseId: event.responseId } : {}) }
                    : { form: "occurrence", code: event.code, message: event.message,
                        ...(event.omittedFiles ? { omittedFiles: [...event.omittedFiles] } : {}) });
                  return;
                }
                const { type, block } = event;
                const { phantom } = block;
                if (phantom === undefined) throw new Error("An Agent response must select its context before publication.");
                object.commit(writer => {
                  if (type === "tool.begin") toolRecords.set(block.callId, writer.begin(ToolExecution, { ...block, phantom }));
                  else if (type === "tool.complete") writer.complete(ToolExecution, toolRecords.get(block.callId)!, block.outcome!);
                  else writer.append(Execution, { type, block: { ...block, phantom } });
                });
              },
            };
            let result: ModelRunResult;
            const run = active.get(object.ref.id)!;
            try {
              const { agent, model, target, snapshot, content, context, prepare } = captured;
              run.request = { role: agent.id, model, thinking: target.thinking ?? null };
              const { prepared, request } = await prepare(current);
              result = await deps.execution.withProgress(object.ref, progress => deps.execution.run({
                ...request, requestParentId: snapshot.position.nodeId, purpose: "conversation", contextPhantoms,
                completionExtensions: input => agentRequestExtensions(prepared.blocks, input, context.checkpoint?.record.id ?? null),
                usage: [agentTurnUsage(agent.id, object.ref.id, turn), ...skillCatalogUsage(prepared.catalogBlock)],
                signal: current,
                observer: { event(event) { progress.event(event); return observer.event(event); } },
              }, { content }));
            } catch (error) {
              report(object, error, current);
              return { reason: current.aborted ? "cancelled" : "failed", hasTools: false };
            } finally { run.request = null; }
            if (result.response) deps.usage?.consume(result.response);
            if (result.reason === "failed" && result.code === "event_delivery") {
              deps.feedback.report(object, { form: "incident", origin: "software", code: "event_delivery",
                message: "The model response could not be saved to the timeline. Execution stopped.",
                ...(result.details ? { details: result.details } : {}) });
              return { reason: "failed", hasTools: false, halt: true };
            }
            return { reason: result.reason, hasTools: result.tools.length > 0,
              halt: result.reason === "failed" && result.code === "native_compaction_failed",
              ...(result.reason === "failed" ? { retryable: result.retryable, details: result.details } : {}) };
          },
        }, signal);
      }, reason => {
        deps.feedback.activity(object, null);
        const ended = boundary();
        return () => {
          publishResult(object, reason);
          object.events.publish(AgentTurnEnded, { ...ended, reason, settled: true });
        };
      });
    },
  };
}
