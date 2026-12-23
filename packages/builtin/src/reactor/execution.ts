import type { ObjectExecutor, PluginContext } from "@asterism-app/sdk/runtime";
import { errorMessage } from "@asterism-app/sdk/contracts";
import { Reactor } from "@asterism-app/builtin-api/contracts";
import { createAgentEngine, type AgentRuntime } from "../agent/agent.ts";
import { createAgentFeedback } from "../agent/feedback-state.ts";
import { observeTimelineLinks } from "../agent/link-observation.ts";
import { TimelineLinks } from "../agent/timeline-links.ts";
import { sessionTimeline } from "../agent/timeline.ts";
import { agentRequestRetries } from "../agent/retry.ts";
import type { AgentSelectionService } from "../agent/selection.ts";
import { ReactorSettings, type RunEnd } from "./contract.ts";

export function createRun(id: string, object: ObjectExecutor, plugin: PluginContext, runtime: AgentRuntime, selection: AgentSelectionService) {
  const feedback = createAgentFeedback(id);
  const startedAt = Date.now();
  const observe = observeTimelineLinks();
  const ref = object.ref;
  let failure: string | null = null;
  const engine = createAgentEngine(runtime, {
    timelineId: id, identity: { kind: "reactor" }, access: ref, purpose: "reactor",
    publishProgress: true, progressGroup: id,
    select() {
      const current = object.get(ReactorSettings)!.selection;
      const role = selection.agent(current);
      const systemPrompt = [role.systemPrompt,
        "This Reactor run handles one input independently. Later inputs start separate runs. The final output is a short local account of the work; sending a reply to the source is a separate tool action.",
      ].filter(Boolean).join("\n\n");
      return { agent: { ...role, systemPrompt }, target: selection.target(current), interactive: false };
    },
    observeLinks(linked) {
      const changes = observe(linked);
      if (changes.length) object.commit(writer => {
        writer.append(TimelineLinks, { text: changes.join("\n") }, { group: id });
      });
    },
    capture() {
      const reader = plugin.object(ref.sessionId, Reactor, ref.id);
      return { timeline: sessionTimeline(object, reader.session.snapshot(), id), content: reader.content };
    },
    beginMaintenance: kind => feedback.beginMaintenance(object, kind),
    event(event) {
      if (event.type !== "diagnostic") return;
      feedback.report(object, event.level === "error"
        ? { form: "incident", origin: event.origin, code: event.code, message: event.message, details: event.details, responseId: event.responseId }
        : { form: "occurrence", code: event.code, message: event.message, omittedFiles: event.omittedFiles ? [...event.omittedFiles] : undefined });
    },
    failed(result) { failure = result.details?.message ?? result.code; },
  });
  return {
    view() {
      const transient = feedback.get(object);
      return { id, startedAt, feedback: [...transient.inline], maintenance: [...transient.maintenance], activity: transient.activity };
    },
    async execute(signal: AbortSignal): Promise<RunEnd> {
      try {
        const result = await runtime.execution.withActivity(ref, context => engine.run(context.signal, {
          turnId: () => id,
          retry: {
            requesting: attempt => feedback.activity(object, attempt ? { attempt, max: agentRequestRetries, resumeAt: null } : null),
            waiting: (attempt, resumeAt) => feedback.activity(object, { attempt, max: agentRequestRetries, resumeAt }),
          },
          consume: () => false,
          nextTurn: () => false,
          finish() {},
        }), { signal });
        if (result === "completed" || result === "cancelled") return { reason: result, error: null };
        return { reason: "failed", error: failure };
      } catch (error) {
        return signal.aborted ? { reason: "cancelled", error: null } : { reason: "failed", error: errorMessage(error, "Reactor execution failed.") };
      }
    },
  };
}
