import { PluginApiError, type ObjectExecutor, type ObjectReader, type PluginTasks } from "@asterism-app/sdk/runtime";
import { ResourceNoticeRaised, describeError, errorMessage, type ResourceRef, type ResourceNotice } from "@asterism-app/sdk/contracts";
import { AgentTurnEnded, type AgentTurnEndReason } from "@asterism-app/builtin-api/contracts";
import { createAgentEngine, type AgentRuntime } from "./agent.ts";
import { sessionTimeline } from "./timeline.ts";
import { agentRequestRetries } from "./retry.ts";
import { feedbackOrigin, type RecentTool } from "./feedback.ts";
import type { createAgentFeedback } from "./feedback-state.ts";
import { selectionOf, type AgentSelectionService } from "./selection.ts";
import { MaintenanceFailure } from "./context-maintenance.ts";
import { deliverDrafts } from "./drafts.ts";
import { turnStartRead } from "./input-message.ts";
import { readRecords } from "../shared/record-reading.ts";
import { createInputPredictions } from "./prediction.ts";
import { createIslandSummaries } from "./island-summary.ts";

interface AgentControllerDependencies extends AgentRuntime {
  selection: AgentSelectionService;
  tasks: PluginTasks;
  requestObject(ref: ResourceRef): ObjectReader;
  feedback: ReturnType<typeof createAgentFeedback>;
}

/** Bind the Agent loop to resource scheduling, timeline records, persistent drafts, and workbench feedback. */
export function createAgentController(deps: AgentControllerDependencies) {
  const predictions = createInputPredictions(deps.tasks);
  const islandSummaries = createIslandSummaries();
  // One owned task accepts inputs at a time; task cleanup remains tracked by the host lifecycle.
  const active = new Map<string, {
    key: string; startedAt: number; entered: boolean; recentTool?: RecentTool;
    end(reason: AgentTurnEndReason): void;
  }>();
  const waiters = new Map<string, Set<() => void>>();
  // Conversation and compaction exits both release callers waiting for this Agent to settle.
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
    const code = error instanceof PluginApiError ? error.code : "execution_failed";
    islandSummaries.failed(object.ref, code);
    deps.feedback.report(object, { form: "incident", origin: feedbackOrigin(error),
      code, message: errorMessage(error, "Agent execution failed."), details });
  };
  // Task registration is synchronous; callers check their domain conditions before handing off owned work.
  const startTask = (object: ObjectExecutor, operation: "conversation" | "compaction",
    work: (signal: AbortSignal) => Promise<AgentTurnEndReason>,
    ended: (reason: AgentTurnEndReason, entered: boolean) => () => void) => {
    const run = {
      key: `agent:${object.ref.id}:${++execution}`, startedAt: Date.now(), entered: false,
      end(reason: AgentTurnEndReason) {
        const notify = ended(reason, run.entered);
        islandSummaries.end(object, { operation, reason });
        deps.feedback.ended(object, { operation, reason });
        finish(object.ref.id);
        object.invalidate();
        notify();
      },
    };
    predictions.clear(object.ref.id);
    islandSummaries.clear(object.ref);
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
  // A fast call may begin and finish between two progress deliveries. The recorder has
  // committed the result before this signal; no live progress or history replay is required.
  function recentTool(object: ObjectExecutor, tool?: RecentTool) {
    const run = active.get(object.ref.id);
    if (!run || (!tool && !run.recentTool)) return;
    run.recentTool = tool;
    object.invalidate();
  }
  const conversation = (object: ObjectExecutor, interactive: () => boolean) => createAgentEngine(deps, {
    identity: { kind: "agent" }, timelineId: object.ref.id, access: object.ref, purpose: "conversation", publishProgress: true,
    select() {
      const selection = selectionOf(object).selection;
      return { agent: deps.selection.agent(selection), target: deps.selection.target(selection), interactive: interactive() };
    },
    capture() {
      // A turn can append inputs after the task's object handle captured its content path.
      const reader = deps.requestObject(object.ref), session = reader.session.snapshot();
      return { timeline: sessionTimeline(object, session), content: reader.content };
    },
    beginMaintenance: kind => deps.feedback.beginMaintenance(object, kind),
    event(event) {
      islandSummaries.observe(object.ref, event);
      if (event.type === "tool.complete") {
        const { responseId, ordinal, name, invocation, outcome } = event.block;
        recentTool(object, { responseId, ordinal, name, implementation: outcome?.implementation?.id ?? invocation?.implementation?.id ?? null });
      } else if (event.type === "block" && event.block.kind !== "toolcall") recentTool(object);
      if (event.type !== "diagnostic") return;
      deps.feedback.report(object, event.level === "error"
        ? { form: "incident", origin: event.origin, code: event.code, message: event.message,
            ...(event.details ? { details: event.details } : {}),
            ...(event.responseId ? { responseId: event.responseId } : {}) }
        : { form: "occurrence", code: event.code, message: event.message,
            ...(event.omittedFiles ? { omittedFiles: [...event.omittedFiles] } : {}) });
    },
    failed(result) {
      islandSummaries.failed(object.ref, result.code);
      if (result.code === "event_delivery") deps.feedback.report(object, {
        form: "incident", origin: "software", code: result.code,
        message: "The model response could not be saved to the timeline. Execution stopped.",
        ...(result.details ? { details: result.details } : {}),
      });
    },
  });
  return {
    running,
    islandSummaries,
    prediction: predictions.view,
    clearPrediction: predictions.clear,
    predict(object: ObjectExecutor, replyId: string) {
      predictions.start(object, replyId, conversation(object, () => true).predict);
    },
    recentTool: (object: ObjectReader) => active.get(object.ref.id)?.recentTool ?? null,
    startedAt: (object: ObjectReader) => running(object) ? active.get(object.ref.id)!.startedAt : null,
    /** Waits for the current conversation or compaction task to exit. Later input may start another task. */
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
      const runCompaction = conversation(object, () => true).planCompaction();
      if (!runCompaction) return false;
      startTask(object, "compaction", async signal => {
        const through = await runCompaction(signal);
        deps.feedback.compacted(object, through);
        return "completed";
      }, (reason, entered) => {
        if (!entered) deps.feedback.beginMaintenance(object, "compaction")(reason === "cancelled" ? "cancelled" : "failed");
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
      const agent = conversation(object, () => turnInteractive);
      startTask(object, "conversation", signal => agent.run(signal, {
        turnId: () => boundary().inputId,
        retry: {
          requesting: attempt => deps.feedback.activity(object, attempt ? { attempt, max: agentRequestRetries, resumeAt: null } : null),
          waiting: (attempt, resumeAt) => deps.feedback.activity(object, { attempt, max: agentRequestRetries, resumeAt }),
        },
        consume: () => deliverDrafts(object, "request"),
        nextTurn(reason) {
          const ended = boundary();
          if (!deliverDrafts(object, "turn")) return false;
          // A follow-up draft starts a new turn governed by the current host capability.
          turnInteractive = true;
          recentTool(object);
          islandSummaries.clear(object.ref);
          object.events.publish(AgentTurnEnded, { ...ended, reason, settled: false });
          return true;
        },
      }), reason => {
        deps.feedback.activity(object, null);
        const ended = boundary();
        if (reason === "completed" && turnInteractive && ended.inputId) predictions.offer(object, ended.inputId);
        return () => {
          publishResult(object, reason);
          object.events.publish(AgentTurnEnded, { ...ended, reason, settled: true });
        };
      });
    },
  };
}
