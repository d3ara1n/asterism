import { join } from "node:path";
import {
  defineModule, implementResource, implementCreation, implementTool, implementCall, implementChannel, PluginApiError,
  type CallResult, type ApplicationIdentity, type LanguageModelProviderUsage, type ResourceRef,
} from "@asterism-app/sdk/runtime";
import type { Json } from "@asterism-app/sdk/contracts";
import { builtin, type AgentConfiguration } from "@asterism-app/builtin-api/contracts";
import { assertModelSelectableAgent, builtinConfiguration } from "../configuration/runtime.ts";
import { createRequestAssembly } from "../agent/preparation.ts";
import type { SkillCatalog } from "../skills/catalog.ts";
import { subagentPoolCard } from "../shared/card-appearance.ts";
import { subagentMessages } from "../messages/subagents.ts";
import {
  SubagentPool, CreateSubagentPool, PoolView, PoolList, Delegation, Delegate, Wait, Check, Steer, Cancel,
  CancelSubagent, ListSubagentReferenceItems, ReadSubagentTask, SteerSubagent, PoolChannel, normalizeSubagentTaskId, subagentParallelism, type TaskOutput,
} from "./contract.ts";
import { SubagentPoolRuntime } from "./service.ts";
import { executeSubagent } from "./execution.ts";
import { AuditLog, subagentAuditFile } from "./audit.ts";
import { currentActivity } from "./activity.ts";

/** Measurements the delegating model can act on; detailed token fields remain in the saved record. */
function modelUsage(usage: TaskOutput["usage"]) {
  return { model: usage.model, requests: usage.requests, elapsedSeconds: Math.round(usage.elapsedMs / 1000), total: usage.total };
}

async function operation<T extends Json>(signal: AbortSignal, work: () => T | Promise<T>): Promise<CallResult<T>> {
  try { signal.throwIfAborted(); return { kind: "succeeded", data: await work() }; }
  catch (error) {
    if (signal.aborted) return { kind: "cancelled", message: "The pool operation was cancelled." };
    return { kind: error instanceof PluginApiError ? "rejected" : "failed",
      error: { code: error instanceof PluginApiError ? error.reason ?? error.code : "pool_operation_failed",
        message: error instanceof Error ? error.message : String(error) } };
  }
}

export function createSubagentPoolModule(application: ApplicationIdentity, usage: LanguageModelProviderUsage, skills: SkillCatalog) {
  return defineModule(plugin => {
    const pools = new Map<string, { ref: ResourceRef; runtime: SubagentPoolRuntime }>();
    const prepare = createRequestAssembly(plugin, skills);
    const auditRoot = join(plugin.tempDir, "subagent-audits");
    const pool = (ref: ResourceRef) => {
      if (ref.kind !== SubagentPool.kind) throw new PluginApiError("invalid_argument", "The target is not a Subagent Pool.");
      const runtime = pools.get(ref.id);
      if (!runtime) throw new PluginApiError("unavailable", "The subagent pool is unavailable.");
      return runtime.runtime;
    };
    const delegate = (captured?: readonly AgentConfiguration[]) => implementTool(Delegate, {
      call(_data, _target, args, { object, caller, signal }) {
        return operation(signal, () => {
          const agents = captured ?? builtinConfiguration(plugin).agents;
          if (caller.agent === undefined)
            throw new PluginApiError("invalid_argument", "Delegation requires a calling Agent role.");
          const source = agents.find(agent => agent.id === caller.agent && agent.enabled);
          if (!source) throw new PluginApiError("not_found", `Calling Agent role "${caller.agent}" is unavailable.`);
          assertModelSelectableAgent(agents, args.role);
          if (source.delegates !== null && !source.delegates.includes(args.role))
            throw new PluginApiError("unavailable", `Agent role "${source.id}" cannot delegate tasks to Agent role "${args.role}".`, "access_denied");
          return pool(object.ref).delegate(args, caller);
        });
      },
      toModel: ({ input: { id, name, role }, status }) => JSON.stringify({ id, name, role, status }),
    });
    return {
      resources: [implementResource(SubagentPool, PoolView, {
        guidelines: [
          "Each task runs in an isolated, one-shot conversation with no access to the delegating Agent's history or other tasks in this Pool. It receives only its role instructions, the supplied task and context, any later subagent_steer messages, and this Pool's incoming resource links.",
          "All tasks in this Pool share its incoming resource links (links.incoming), filtered by each task's role; tasks do not inherit the delegating Agent's links. To supply a resource, resource_link takes that resource as resource_id and this Pool as receiver_id; link changes apply to subsequent task requests.",
          "Tasks run asynchronously without direct user interaction or control over resource links. Task IDs are local to this Pool, and the task list is shared across Agents linked to it.",
        ],
        card: subagentPoolCard, links: { receive: true }, records: [Delegation], template: { current: [] },
        creation: implementCreation(CreateSubagentPool, { create: input => ({ title: input.title ?? "Subagent Pool", data: {} }) }),
        attach(_data, reader, lifetime) {
          const object = plugin.object(reader.ref.sessionId, SubagentPool, reader.ref.id);
          let timer: ReturnType<typeof setTimeout> | undefined;
          const runtime = new SubagentPoolRuntime({
            object, session: plugin.session(reader.ref.sessionId),
            execute: (run, signal) => executeSubagent(run, signal, {
              access: object.ref, configuration: () => builtinConfiguration(plugin), prepare, models: plugin.languageModels,
              execution: plugin.execution, content: plugin.content, usage, userAgent: application.userAgent,
              changed: () => runtime.changed(),
              auditFailed: (runId, error) => plugin.log.warn(`Could not write subagent audit for ${runId}: ${String(error)}`),
            }),
            audit: runId => new AuditLog(auditRoot, runId),
            changed() {
              if (!object.snapshot()) return;
              timer ??= setTimeout(() => { timer = undefined; if (object.snapshot()) object.invalidate(); }, 40);
            },
            failed: error => plugin.log.error("Subagent result could not be finalized.", error),
          });
          pools.set(object.ref.id, { ref: object.ref, runtime });
          runtime.restore();
          if (!plugin.tasks.start(`subagent-pool:${object.ref.id}`, signal => runtime.supervise(signal), { object: object.ref, affectsHistory: false }))
            throw new PluginApiError("unavailable", "The subagent pool could not start.");
          lifetime.defer(async () => {
            await runtime.close();
            clearTimeout(timer);
            pools.delete(object.ref.id);
          });
        },
        project: (_data, object) => ({ tasks: pool(object.ref).list() }),
        inspect: async (_data, object) => ({
          tasks: pool(object.ref).taskCount,
          parallelism: subagentParallelism,
          reference: "Task reference URLs use location tasks/<task_id>.",
          audit: {
            path: subagentAuditFile(auditRoot, "{runId}"),
            description: "Temporary diagnostic JSONL for an executed task. {runId} is the run ID returned by subagent_check. Copied attachments are in the adjacent attachments directory. Audit files may be missing or incomplete; this is normal and independent of the saved task result.",
          },
        }),
        disposalWarnings: () => [...pools.values()].flatMap(({ ref, runtime }) =>
          runtime.working ? [{ resource: ref, warning: subagentMessages.runningWarning }] : []),
      })],
      observers: [{ id: builtin.name("subagent-pool.cursor"), cursorChanged({ snapshot }) {
        for (const resource of snapshot.resources.all()) if (resource.ref.kind === SubagentPool.kind) pools.get(resource.ref.id)?.runtime.changed();
      } }],
      tools: [
        implementTool(PoolList, { call(_data, _target, _args, { object, signal }) {
          return operation(signal, () => ({ tasks: pool(object.ref).list(), truncated: false }));
        } }),
        { ...delegate(), capture: () => delegate(builtinConfiguration(plugin).agents) },
        implementTool(Check, { call(_data, target, _args, { object, signal }) {
          return operation(signal, () => pool(object.ref).check(normalizeSubagentTaskId(target.id)));
        }, toModel: task => {
          const current = currentActivity(task);
          const { id, name, role, runId } = task.input;
          return JSON.stringify({
            id, name, role, runId, status: task.status, usage: modelUsage(task.output.usage),
            ...(current ? { current } : {}),
            ...(task.status.phase === "finished" ? { result: task.output.result } : {}),
            ...(task.output.undelivered.length ? { undelivered: task.output.undelivered } : {}),
          });
        } }),
        implementTool(Wait, { call(_data, targets, _args, { object, signal, publish }) {
          return operation(signal, async () => ({ tasks: await pool(object.ref).wait(targets.ids.map(normalizeSubagentTaskId), signal, tasks => publish({ tasks })) }));
        }, toModel: ({ tasks }) => JSON.stringify({ tasks: tasks.map(task => ({
          id: task.id, name: task.name, role: task.role,
          status: task.status.phase === "running" ? { phase: task.status.phase } : task.status,
        })) }) }),
        implementTool(Steer, { call(_data, target, args, { object, signal }) {
          const id = normalizeSubagentTaskId(target.id);
          return operation(signal, () => { pool(object.ref).steer(id, args.message); return { id, accepted: true as const }; });
        } }),
        implementTool(Cancel, { call(_data, target, args, { object, signal }) {
          return operation(signal, () => pool(object.ref).cancel(normalizeSubagentTaskId(target.id), args.reason));
        } }),
      ],
      calls: [
        implementCall(CancelSubagent, async ({ id }, { object }) => { await pool(object.ref).cancel(id); return null; }),
        implementCall(SteerSubagent, async ({ id, message }, { object }) => { pool(object.ref).steer(id, message); return null; }),
        implementCall(ListSubagentReferenceItems, async (_input, { object }) => pool(object.ref).list()),
        implementCall(ReadSubagentTask, async ({ id }, { object }) => {
          try { return pool(object.ref).process(id); }
          catch (error) { return { task: null, queued: [], error: error instanceof Error ? error.message : String(error) }; }
        }),
      ],
      channels: [implementChannel(PoolChannel, channel => {
        const runtime = pool(channel.object.ref);
        let selected: string | null = null, timer: ReturnType<typeof setTimeout> | undefined;
        const send = () => {
          if (channel.signal.aborted || selected === null) return;
          try { channel.send(runtime.process(selected)); }
          catch (error) { channel.send({ task: null, queued: [], error: error instanceof Error ? error.message : String(error) }); }
        };
        const unsubscribe = runtime.subscribe(finished => {
          if (finished) { clearTimeout(timer); timer = undefined; send(); }
          else timer ??= setTimeout(() => { timer = undefined; send(); }, 40);
        });
        channel.onMessage(message => { selected = message.id; send(); });
        channel.signal.addEventListener("abort", () => { unsubscribe(); clearTimeout(timer); }, { once: true });
      })],
    };
  });
}
