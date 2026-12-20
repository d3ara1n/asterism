import { formatModelExpression, ResourceNoticeRaised } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ExecutionServices, type ResourceRef, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "../lifecycle.ts";
import type { PluginHostServices } from "../loader.ts";
import type { BoundTopLevelTool } from "../top-level-tools.ts";
import type { LiveBlock } from "../../shared/session.ts";
import { inputReferences } from "../../model/input.ts";
import type { SdkObjects } from "./objects.ts";
import { bindModelTools, coreDeclarations } from "../../execution/core.ts";
import type { ContentLease } from "../../runtime/content-store.ts";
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
  const captureTools = (request: Parameters<ExecutionServices["toolDeclarations"]>[0]) => {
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
    const inputModalities = host.languageModels.list().find(model => model.model === formatModelExpression(request.target))?.capabilities.inputModalities;
    const caller: ToolCaller = Object.freeze({ ref, title: source.title, ...(request.agent === undefined ? {} : { agent: request.agent }),
      ...(request.executionId === undefined ? {} : { executionId: request.executionId }),
      modelInputModalities: Object.freeze([...(inputModalities ?? [])]) });
    return { ref, source, linkedRefs, bind() {
      const capabilities = host.sessions.capabilities(linked, policy, caller, interactive, resourcePolicy);
      const boundTools = topLevelTools(caller, policy, linkedRefs, interactive, kind => capabilities.resourceToolRestriction(kind));
      return { capabilities, boundTools };
    } };
  };
  const execution: ExecutionServices = {
    toolDeclarations(request) {
      checkAvailable();
      return coreDeclarations(captureTools(request).bind().boundTools);
    },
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
    async withProgress(resource, work) {
      own(resource.kind); checkRef(resource);
      const ref = { ...resource }, key = Symbol();
      let timer: ReturnType<typeof setTimeout> | undefined;
      live.set(key, { ref, blocks: [] });
      try {
        return await work({ event(event) {
          if (event.type !== "progress") return;
          live.get(key)!.blocks = event.blocks.map(block => ({ ...structuredClone(block), objectId: ref.id }));
          timer ??= setTimeout(() => { timer = undefined; host.sessions.progressChanged(ref.sessionId); }, 32);
        } });
      } finally {
        clearTimeout(timer); live.delete(key);
        host.sessions.progressChanged(ref.sessionId);
      }
    },
    run(request, options) {
      if (runs.closed) throw new PluginApiError("unavailable", "The execution service is closing.");
      request.signal.throwIfAborted();
      const { ref, source, linkedRefs, bind } = captureTools(request);
      const contentAccess = { owner, sessionId: ref.sessionId, objectId: ref.id,
        recordIds: new Set(host.sessions.view(ref.sessionId).timelineIds()), check: checkAvailable };
      const { target, messages, checkpoint, userAgent, conversationId, requestParentId, purpose } = structuredClone({
        target: request.target, messages: request.messages, checkpoint: request.checkpoint, userAgent: request.userAgent, conversationId: request.conversationId,
        requestParentId: request.requestParentId, purpose: request.purpose,
      });
      const subjects = declaredSubjects(request.usage, owner);
      const system = structuredClone(request.system);
      const release = host.holds.acquire(ref, linkedRefs);
      const work = runs.start(async signal => {
        let handover: ContentLease | undefined;
        try {
          handover = host.content?.handover(ref.sessionId, ref.id);
          const { capabilities, boundTools } = bind();
          const settledTools: ToolUsageRecord[] = [];
          return await host.languageModels.run({ target, system,
            messages, checkpoint, userAgent, sessionId: ref.sessionId, conversationId, requestParentId,
            telemetry: { pluginId: owner, purposeId: purpose ?? null, subjects, tools: settledTools },
            signal, tools: bindModelTools(capabilities, boundTools, handover, () => {
              events.publish(ResourceNoticeRaised, { title: source.title, kind: "attention" }, { plugin: owner, resource: ref });
            }, settled => settledTools.push(settled), host.onInteractionLost ? listener => host.onInteractionLost!(ref.sessionId, listener) : undefined),
            completionExtensions: request.completionExtensions,
            contextPhantoms: request.contextPhantoms,
            content: values => options?.content
              ? host.content?.captureReader(inputReferences(values), options.content, owner)
              : host.content?.capture(inputReferences(values), contentAccess),
            observer: { event(event) {
              if ((event.type === "block" || event.type === "tool.complete") && event.block.kind === "toolcall" && event.block.outcome && options?.output && handover && host.content)
                options.output.retain(event.block.outcome, host.content.reader({ ...contentAccess, scope: handover }));
              return request.observer.event(event);
            } },
          });
        } finally {
          try { await handover?.close(); }
          finally { release(); }
        }
      }, { object: ref, signal: request.signal, affectsHistory: false });
      return work.done;
    },
  };
  return { execution, activity: (sessionId: string) => ({
    live: [...live.values()].filter(run => run.ref.sessionId === sessionId).flatMap(run => run.blocks),
  }) };
}
