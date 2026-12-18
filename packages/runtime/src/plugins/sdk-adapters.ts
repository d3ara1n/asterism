import { reference, type ResourceCall, type Json, type ContractReference } from "@asterism-app/sdk/contracts";
import { PluginApiError, type Lifetime, type ResourceContribution, type ResourceRef, type ToolContribution, type ResourceSnapshot, type ToolCaller } from "@asterism-app/sdk/runtime";
import { SessionError } from "../session/tree.ts";
import type { FoldedObject } from "../session/fold.ts";
import type { ResourceBackend } from "../resources/contract.ts";
import type { ToolImplementation } from "../tools/contract.ts";
import type { PluginHostServices } from "./loader.ts";
import { resourceSnapshot } from "./records.ts";
import type { SdkContext } from "./sdk-context.ts";
import type { RunGroup } from "./lifecycle.ts";
import { parseCall, applyPreparation, type ParsedCall } from "./commands.ts";
import { synchronous } from "./synchronous.ts";
import type { ObjectScope } from "./host.ts";
import type { ContentLease } from "../runtime/content-store.ts";
import { contentReferences } from "../storage/content-references.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { encodePluginData } from "./data-encoding.ts";
import { declaredSubject } from "../telemetry/subjects.ts";

function address(host: PluginHostServices, resource: FoldedObject): ResourceRef {
  const ref = host.refOf(resource.id);
  if (!ref || ref.kind !== resource.kind) throw new PluginApiError("unavailable", "The resource reference is not valid.");
  return ref;
}
function snapshot(host: PluginHostServices, resource: FoldedObject): ResourceSnapshot {
  return resourceSnapshot(address(host, resource), resource);
}
export function adaptResource(contribution: ResourceContribution, sdk: SdkContext, host: PluginHostServices, runs: RunGroup): ResourceBackend {
  const { resource, creation } = contribution;
  const actions = new Map((contribution.actions ?? []).map(action => [action.contract.id, action]));
  const actionFor = (call: ContractReference) => {
    const action = actions.get(call.id);
    if (!action)
      throw new PluginApiError("invalid_argument", "The action is not available for this resource.");
    return action;
  };
  const queued = new Map<string, { sessionId: string; done: Promise<void> }>();
  // Active action chains are isolated by host resource implementation; asynchronous descendants of completed actions can call the object again.
  const executing = new AsyncLocalStorage<readonly { id: string; active: boolean }[]>();
  const assertActionEntry = (id: string) => {
    if (executing.getStore()?.some(entry => entry.active && entry.id === id))
      throw new PluginApiError("conflict", "An action cannot invoke another action on the same object before it finishes.");
  };
  return {
    kind: resource.kind,
    guidelines: contribution.guidelines,
    card: contribution.card,
    template: contribution.template,
    ...(contribution.template?.capture ? {
      captureTemplate: (object: FoldedObject) => {
        const captured = snapshot(host, object);
        return synchronous(() => contribution.template!.capture!(captured, sdk.reader(captured.ref, undefined, captured)));
      },
    } : {}),
    validateState(data) {
      if (!resource.stateSchema.safeParse(data).success)
        throw new SessionError("invalid_request", "Saved resource state does not match its schema.");
    },
    receivesLinks: contribution.links?.receive === true,
    project: object => {
      const captured = snapshot(host, object);
      return contribution.project(captured, sdk.reader(captured.ref, undefined, captured));
    },
    inspect: object => {
      const captured = snapshot(host, object);
      return contribution.inspect(captured, sdk.reader(captured.ref, undefined, captured));
    },
    ...(contribution.openFile ? { openFile: (object: FoldedObject, locator: Json, signal: AbortSignal) => {
      const captured = snapshot(host, object);
      return runs.iterate(current => contribution.openFile!(captured, locator, {
        object: sdk.reader(captured.ref, undefined, captured), signal: current,
      }), signal, { object: captured.ref, rejectOnAbort: true });
    } } : {}),
    disposalWarnings: contribution.disposalWarnings,
    ...(contribution.attach ? { attach: (captured: ResourceSnapshot, lifetime: Lifetime) =>
      synchronous(() => contribution.attach!(captured, sdk.reader(captured.ref, undefined, captured), lifetime)) } : {}),
    controller: {
      creationContract: creation?.contract,
      actionContracts: [...actions.values()].map(action => action.contract),
      assertActionEntry,
      ...(creation ? {
        async prepareCreate(input: ResourceCall, request?: AbortSignal, content?: ContentLease) {
          try {
            const parsed = parseCall(creation.contract, input).value;
            return await runs.start(async signal => {
              signal.throwIfAborted();
              const prepared = applyPreparation(creation.contract, parsed, await creation.prepare?.(parsed, { signal, content: sdk.content(content, undefined, signal) }));
              host.content?.validate(prepared, { scope: content });
              signal.throwIfAborted();
              return prepared;
            }, { timeoutMs: 10_000, signal: request }).done;
          } catch (error) {
            if (error instanceof PluginApiError && (error.code === "invalid_argument" || error.code === "rejected")) {
              throw new SessionError("invalid_request", error.message);
            }
            throw error;
          }
        },
        create(sessionId: string, id: string, input: Json, content?: ContentLease) {
          if (runs.closed) throw new PluginApiError("unavailable", "The resource controller is closed.");
          const scope = { active: true, provisional: true, content };
          try {
            let result!: { title: string; data: Json };
            synchronous(() => { result = creation.create(input, sdk.object({ sessionId, id, kind: resource.kind }, scope)); return result; });
            const data = encodePluginData({ id: resource.kind, schema: resource.stateSchema }, result.data);
            if (typeof result.title !== "string") throw new PluginApiError("invalid_argument", "The resource title must be a string.");
            return { title: result.title, data };
          } finally { scope.active = false; }
        },
      } : {}),
      ...(actions.size ? {
        parseCommand(call: ResourceCall) {
          return parseCall(actionFor(call).contract, call);
        },
        async prepareCommand(call: ParsedCall, ref: ResourceRef, signal: AbortSignal) {
          const action = actionFor(call);
          const scope = { active: true, provisional: !host.refOf(ref.id, ref.sessionId), content: call.content };
          let result;
          try { result = await runs.start(async preparationSignal => {
            preparationSignal.throwIfAborted();
            const result = await action.prepare?.(call.value, { signal: preparationSignal, object: sdk.reader(ref, scope), content: sdk.content(call.content, ref, preparationSignal) });
            preparationSignal.throwIfAborted();
            return result;
          }, { object: ref, signal, affectsHistory: false }).done; }
          finally { scope.active = false; }
          const value = applyPreparation(action.contract, call.value, result);
          if (contentReferences(value).length) host.content?.validate(value, { scope: call.content, sessionId: ref.sessionId, objectId: ref.id,
            recordIds: new Set(host.refOf(ref.id, ref.sessionId) ? host.sessions.view(ref.sessionId).timelineIds() : []) });
          return { ...call, value };
        },
        async execute(context, raw, before) {
          if (runs.closed) throw new PluginApiError("unavailable", "The resource controller is closed.");
          const ref = { sessionId: context.sessionId, id: context.resource.id, kind: resource.kind };
          assertActionEntry(ref.id);
          const previous = queued.get(ref.id)?.done ?? Promise.resolve();
          const work = runs.start(async signal => {
            await previous.catch(() => {});
            signal.throwIfAborted();
            if (runs.closed) throw new PluginApiError("unavailable", "The resource controller is closed.");
            const scope = { active: true, provisional: !host.refOf(ref.id, ref.sessionId), before, content: raw.content };
            sdk.linkAbort(raw.content, signal);
            if (host.refOf(ref.id, ref.sessionId)) before?.();
            const entry = { id: ref.id, active: true };
            try {
              await executing.run([...(executing.getStore() ?? []), entry],
                () => actionFor(raw).execute(raw.value, sdk.object(ref, scope), signal));
            } finally { entry.active = false; scope.active = false; }
          }, { object: ref, signal: context.signal });
          const done = work.done.catch(error => {
              if (error instanceof PluginApiError) throw new SessionError(
                error.reason ?? (error.code === "invalid_argument" || error.code === "rejected" ? "invalid_request"
                  : error.code === "conflict" || error.code === "not_found" ? error.code : "unavailable"),
                error.message, error.display ?? (error.reason ? error.message : undefined));
              throw error;
            })
            .finally(() => {
              if (queued.get(ref.id)?.done === done) queued.delete(ref.id);
              if (host.refOf(ref.id, ref.sessionId)) host.sessions.progressChanged(ref.sessionId);
            });
          queued.set(ref.id, { sessionId: ref.sessionId, done });
          if (host.refOf(ref.id, ref.sessionId)) host.sessions.progressChanged(ref.sessionId);
          await done;
        },
      } : {}),
      activity: sessionId => ({ busy: runs.activity(sessionId), live: [] }),
      async close() {
        await runs.close();
      },
    },
  };
}
export function adaptTool(contribution: ToolContribution, sdk: SdkContext, host: PluginHostServices): ToolImplementation {
  const { contract } = contribution;
  return {
    reference: reference(contract), resourceKind: contract.resource.kind, tool: contract.tool,
    effect: contract.effect, resultSchema: contract.schema,
    ...(contract.targetSchema ? { targetSchema: contract.targetSchema } : {}),
    ...("inputGuidelines" in contract ? { inputGuidelines: contract.inputGuidelines } : {}),
    ...(contribution.capture ? { capture(resource: FoldedObject, caller: ToolCaller) {
      const captured = snapshot(host, resource);
      const bound = contribution.capture!(captured, sdk.reader(captured.ref, undefined, captured), caller);
      if (bound.contract !== contract) throw new PluginApiError("invalid_argument", "Request capture must preserve the tool implementation contract.");
      return adaptTool(bound, sdk, host);
    } } : {}),
    prepare(resource, target, args, caller, interactive = true) {
      const captured = snapshot(host, resource);
      const scope: ObjectScope = { active: false, execution: true };
      const prepared = contribution.prepare(captured, sdk.object(captured.ref, scope, captured), target, args,
        Object.freeze({ ...caller, ref: Object.freeze({ ...caller.ref }) }), interactive);
      if (!("execute" in prepared)) return prepared;
      return { ...prepared, async execute(signal, publish, handover?: ContentLease, usage?) {
        scope.active = true;
        scope.content = host.content?.scope();
        sdk.linkAbort(scope.content, signal);
        try {
          const result = await prepared.execute(signal, publish, subject => {
            if (!scope.active) return;
            const record = declaredSubject(subject, sdk.context.id);
            if (record) usage?.(record);
          });
          // A result can expose content already owned by the resource, not only bytes staged in this call.
          if (scope.content && host.content)
            host.content.retain(scope.content, result.data ?? null, sdk.reader(captured.ref, scope, captured).content, sdk.context.id);
          return result;
        }
        finally {
          scope.active = false;
          // Staged content passes to request holds until result records register roots in the same transaction; uncommitted content is reclaimed with the request.
          if (handover && scope.content && !handover.closed) for (const id of scope.content.refs) handover.add(id);
          await scope.content?.close();
        }
      } };
    },
  };
}
