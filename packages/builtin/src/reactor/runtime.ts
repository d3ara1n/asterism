import { nanoid } from "nanoid";
import { defineModule, implementAction, implementCreation, implementResource, PluginApiError,
  type ObjectExecutor, type ObjectReader } from "@asterism-app/sdk/runtime";
import { AgentInputMessage, CancelRun, ConfigureReactor, ContextCheckpoint, ContextPruning,
  CreateReactor, Execution, Reactor, SubmitReactorInput, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { agentCard } from "../shared/card-appearance.ts";
import type { AgentRuntime } from "../agent/agent.ts";
import { generateAgentName } from "../agent/name.ts";
import { createSelection } from "../agent/selection.ts";
import { createReactorSendTool } from "../agent/send/runtime.ts";
import { duplicateSubmission, rememberSubmission } from "../agent/submissions.ts";
import { TimelineLinks } from "../agent/timeline-links.ts";
import { builtinConfiguration } from "../configuration/runtime.ts";
import { ReactorSettings, ReactorView, RunEnded, type RunEnd } from "./contract.ts";
import { createRun } from "./execution.ts";
import { reactorMessages } from "../messages/reactor.ts";
import { RunQueue } from "./queue.ts";

export function createReactorModule(agents: AgentRuntime) {
  return defineModule(plugin => {
    const selection = createSelection({
      agents: () => builtinConfiguration(plugin).agents, roles: () => builtinConfiguration(plugin).roles,
    });
    function controller(object: ObjectExecutor) {
      const queue = new RunQueue();
      const active = new Map<string, ReturnType<typeof createRun>>();
      function end(id: string, result: RunEnd) {
        object.commit(writer => { writer.append(RunEnded, result, { group: id }); });
      }
      function schedule() {
        const limit = object.get(ReactorSettings)!.concurrency;
        for (let slot = queue.take(limit); slot; slot = queue.take(limit)) {
          const { id, signal } = slot;
          const run = createRun(id, object, plugin, agents, selection);
          active.set(id, run);
          void object.withBusy(async lifetime => {
            try {
              const result = await run.execute(AbortSignal.any([lifetime, signal]));
              end(id, lifetime.aborted && !signal.aborted ? { reason: "interrupted", error: null } : result);
            } finally {
              active.delete(id);
              queue.release(id);
              if (!lifetime.aborted) schedule();
            }
          }).catch(error => plugin.log.error("Reactor run could not be finalized.", error));
        }
        object.invalidate();
      }
      return {
        ref: object.ref,
        enqueue(id: string) { queue.enqueue(id); schedule(); },
        cancel(id: string) {
          const status = queue.cancel(id);
          if (status === "missing") throw new PluginApiError("not_found", "The run is no longer active or queued.");
          if (status === "queued") end(id, { reason: "cancelled", error: null });
          object.invalidate();
        },
        schedule,
        counts: () => ({ running: queue.running, queued: queue.queued.size }),
        live: () => [
          ...Array.from(active.values(), run => run.view()),
          ...Array.from(queue.queued, id => ({ id, startedAt: null, feedback: [], maintenance: [], activity: null })),
        ],
      };
    }
    const controllers = new Map<string, ReturnType<typeof controller>>();
    const runs = (object: ObjectReader) => {
      const value = controllers.get(object.ref.id);
      if (!value) throw new PluginApiError("unavailable", "The Reactor is not active.");
      return value;
    };
    return {
      tools: [createReactorSendTool()],
      resources: [implementResource(Reactor, ReactorView, {
        guidelines: [
          "Each Agent message or resource event starts an independent, noninteractive run. Runs share this Reactor's linked resources, not each other's conversation.",
          "The concurrency setting limits active runs. Additional inputs wait in arrival order. A run's final output stays in its local history; messages to other recipients are explicit sends.",
        ],
        card: agentCard, links: { receive: true },
        template: { current: [ReactorSettings], createTitle: generateAgentName },
        records: [AgentInputMessage, Execution, ToolExecution, ContextCheckpoint, ContextPruning, TimelineLinks, RunEnded],
        creation: implementCreation(CreateReactor, {
          prepare(input) { selection.validate(input.selection); return { action: "accept" }; },
          create({ selection, concurrency, title }, object) {
            object.commit(writer => { writer.set(ReactorSettings, { selection, concurrency }); });
            return { title: title ?? generateAgentName(), data: {} };
          },
        }),
        attach(_data, { ref }, lifetime) {
          controllers.set(ref.id, controller(plugin.object(ref.sessionId, Reactor, ref.id)));
          lifetime.defer(() => { controllers.delete(ref.id); });
        },
        disposalWarnings: () => [...controllers.values()].flatMap(runner => {
          const { running, queued } = runner.counts();
          return running || queued ? [{ resource: runner.ref, warning: reactorMessages.interrupted }] : [];
        }),
        project: (_data, object) => ({ settings: object.get(ReactorSettings)!, live: runs(object).live() }),
        async inspect(_data, object) {
          const { selection: current, concurrency } = object.get(ReactorSettings)!;
          return { role: current.agent, concurrency, ...runs(object).counts() };
        },
        actions: [
          implementAction(SubmitReactorInput, {
            async execute(input, object) {
              const runner = runs(object);
              if (duplicateSubmission(object, input)) return;
              const id = nanoid();
              object.commit(writer => {
                writer.append(AgentInputMessage, { parts: input.parts, sender: input.sender, startsTurn: true }, { group: id });
                rememberSubmission(object, writer, input);
              });
              runner.enqueue(id);
            },
          }),
          implementAction(ConfigureReactor, {
            async execute(input, object) {
              selection.validate(input.selection, object.get(ReactorSettings)!.selection);
              object.commit(writer => { writer.set(ReactorSettings, input); });
              runs(object).schedule();
            },
          }),
          implementAction(CancelRun, { async execute({ runId }, object) { runs(object).cancel(runId); } }),
        ],
      })],
    };
  });
}
