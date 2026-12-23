import { formatModelExpression, ResourceNoticeRaised } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ExecutionServices, type ExecutionPolicy, type RequestExecution, type ResourceRef, type ToolCaller } from "@asterism-app/sdk/runtime";
import { resourceSnapshot } from "../records.ts";
import type { RunGroup } from "../lifecycle.ts";
import type { PluginHostServices } from "../loader.ts";
import type { BoundTopLevelTool } from "../top-level-tools.ts";
import type { LiveBlock } from "../../shared/session.ts";
import { inputReferences } from "../../model/input.ts";
import type { SdkObjects } from "./objects.ts";
import { bindModelTools, coreDeclarations } from "../../execution/core.ts";
import type { PluginEventScope } from "../event-scope.ts";
import type { ToolUsageRecord } from "../../telemetry/types.ts";
import { declaredSubjects } from "../../telemetry/subjects.ts";

interface ExecutionBinding {
  owner: string;
  host: PluginHostServices;
  events: Pick<PluginEventScope, "publish">;
  runs: RunGroup;
  objects: Pick<SdkObjects, "own" | "checkRef">;
  checkAvailable(): void;
  topLevelTools(caller: ToolCaller, policy: (name: string) => boolean, linked: readonly ResourceRef[], interactive: boolean, resourceToolRestriction: (kind: string) => string | null): BoundTopLevelTool[];
}

/** Resource access, request holds, content handoff, and optional presentation surround the generic runner. */
export function bindExecution({ owner, host, events, runs, objects: { own, checkRef }, checkAvailable, topLevelTools }: ExecutionBinding) {
  const live = new Map<symbol, { ref: ResourceRef; blocks: LiveBlock[] }>();
  const bindOwner = (resource: ResourceRef) => {
    own(resource.kind); checkRef(resource);
    const ref = Object.freeze({ ...resource });
    const source = host.sessions.workbench(ref.sessionId).objects.find(object => object.id === ref.id);
    if (!source) throw new PluginApiError("unavailable", "The execution owner is not on the current session path.");
    return { ref, source };
  };
  const withRequest = <T>(request: ExecutionPolicy, work: (scope: RequestExecution) => Promise<T>) => {
    checkAvailable();
    request.signal.throwIfAborted();
    const { ref, source } = bindOwner(request.access);
    const linked = host.sessions.linked(ref.sessionId, ref.id);
    const linkedRefs = linked.map(resource => ({ sessionId: ref.sessionId, id: resource.id, kind: resource.kind }));
    const allowed = request.tools?.allow ? new Set(request.tools.allow) : null;
    const excluded = new Set(request.tools?.exclude ?? []);
    const policy = (name: string) => (allowed === null || allowed.has(name)) && !excluded.has(name);
    const allowedResources = request.resources?.allow ? new Set(request.resources.allow) : null;
    const excludedResources = new Set(request.resources?.exclude ?? []);
    const resourcePolicy = (kind: string) => (allowedResources === null || allowedResources.has(kind)) && !excludedResources.has(kind);
    const interactive = (host.isInteractive ? host.isInteractive(ref.sessionId) : true) && request.interactive;
    const target = structuredClone(request.target);
    const model = host.languageModels.list().find(model => model.model === formatModelExpression(target));
    const resolveModel = host.languageModels.capture(target);
    const caller: ToolCaller = Object.freeze({ ref, title: source.title, ...(request.agent === undefined ? {} : { agent: request.agent }),
      ...(request.executionId === undefined ? {} : { executionId: request.executionId }),
      modelInputModalities: Object.freeze([...(model?.capabilities.inputModalities ?? [])]) });
    return runs.start(async signal => {
      const release = host.holds.acquire(ref, linkedRefs);
      let active = true;
      const check = () => {
        if (!active) throw new PluginApiError("unavailable", "The request has ended.");
        signal.throwIfAborted();
      };
      try {
        const capabilities = host.sessions.capabilities(linked, policy, caller, interactive, resourcePolicy);
        const boundTools = topLevelTools(caller, policy, linkedRefs, interactive, kind => capabilities.resourceToolRestriction(kind));
        const declarations = model?.capabilities.tools ? coreDeclarations(boundTools) : [];
        const contentAccess = { owner, sessionId: ref.sessionId, objectId: ref.id,
          recordIds: new Set(host.sessions.view(ref.sessionId).timelineIds()), check: checkAvailable };
        const run: RequestExecution["run"] = async (input, options) => {
          check();
          const { messages, checkpoint, userAgent, conversationId, requestParentId, purpose, system } = structuredClone({
            messages: input.messages, checkpoint: input.checkpoint, userAgent: input.userAgent, conversationId: input.conversationId,
            requestParentId: input.requestParentId, purpose: input.purpose, system: input.system,
          });
          const subjects = declaredSubjects(input.usage, owner);
          const handover = host.content?.handover(ref.sessionId, ref.id);
          try {
            const settledTools: ToolUsageRecord[] = [];
            return await host.languageModels.run({ target, system, resolveModel,
              messages, checkpoint, userAgent, sessionId: ref.sessionId, conversationId, requestParentId,
              telemetry: { pluginId: owner, purposeId: purpose ?? null, subjects, tools: settledTools },
              signal, tools: bindModelTools(capabilities, boundTools, handover, () => {
                events.publish(ResourceNoticeRaised, { title: source.title, kind: "attention" }, { plugin: owner, resource: ref });
              }, settled => settledTools.push(settled), host.onInteractionLost ? listener => host.onInteractionLost!(ref.sessionId, listener) : undefined),
              completionExtensions: input.completionExtensions,
              contextPhantoms: input.contextPhantoms,
              content: values => options?.content
                ? host.content?.captureReader(inputReferences(values), options.content, owner)
                : host.content?.capture(inputReferences(values), contentAccess),
              observer: { event(event) {
                if ((event.type === "block" || event.type === "tool.complete") && event.block.kind === "toolcall" && event.block.outcome && options?.output && handover && host.content)
                  options.output.retain(event.block.outcome, host.content.reader({ ...contentAccess, scope: handover }));
                return input.observer.event(event);
              } },
            });
          } finally { await handover?.close(); }
        };
        return await work({
          signal, model, declarations, run,
          linked: linked.map((resource, i) => resourceSnapshot(linkedRefs[i]!, resource)),
          async *stream(input, options) {
            check();
            yield* host.languageModels.stream({ ...input, target, signal, sessionId: ref.sessionId, tools: declarations }, {
              resolveModel, content: values => host.content?.captureReader(inputReferences(values), options?.content, owner),
              telemetry: { pluginId: owner, purposeId: input.purpose ?? null, subjects: declaredSubjects(input.usage, owner) },
            });
          },
        });
      } finally { active = false; release(); }
    }, { object: ref, signal: request.signal, affectsHistory: false }).done;
  };
  const execution: ExecutionServices = {
    withRequest,
    run: (request, options) => withRequest(request, scope => scope.run(request, options)),
    openInstanceActivity(resource) {
      const { ref, source } = bindOwner(resource);
      return host.shared.activities.openInstance(ref, source.title);
    },
    withActivity(resource, work, options) {
      const { ref, source } = bindOwner(resource);
      return runs.start(async signal => {
        signal.throwIfAborted();
        const activity = host.shared.activities.begin(ref, source.title);
        try { return await work({ signal, progress: activity.progress }); }
        finally { activity.close(); }
      }, { object: ref, signal: options?.signal, affectsHistory: false }).done;
    },
    async withProgress(resource, work, group) {
      own(resource.kind); checkRef(resource);
      const ref = { ...resource }, key = Symbol();
      const attribution = { objectId: ref.id, ...(group === undefined ? {} : { group }) };
      let timer: ReturnType<typeof setTimeout> | undefined;
      live.set(key, { ref, blocks: [] });
      try {
        return await work({ event(event) {
          if (event.type !== "progress") return;
          live.get(key)!.blocks = event.blocks.map(block => ({ ...structuredClone(block), ...attribution }));
          timer ??= setTimeout(() => { timer = undefined; host.sessions.progressChanged(ref.sessionId); }, 32);
        } });
      } finally {
        clearTimeout(timer); live.delete(key);
        host.sessions.progressChanged(ref.sessionId);
      }
    },
  };
  return { execution, activity: (sessionId: string) => ({
    live: [...live.values()].filter(run => run.ref.sessionId === sessionId).flatMap(run => run.blocks),
  }) };
}
