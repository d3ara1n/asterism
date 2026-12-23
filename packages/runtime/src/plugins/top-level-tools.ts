import { defaultToolModel, reference, type Json, type ResourceRef, type ToolContract, type ToolInput } from "@asterism-app/sdk/contracts";
import { PluginApiError, type TopLevelTool, type TopLevelToolContext, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { Invocation, PreparedResult } from "../tools/contract.ts";
import type { SdkContext } from "./sdk-context.ts";
import type { RunGroup } from "./lifecycle.ts";
import { interactionUnavailable, resolveToolCompletion } from "../tools/result.ts";
import { encodePluginData } from "./data-encoding.ts";
import { declaredSubject } from "../telemetry/subjects.ts";

export interface BoundTopLevelTool {
  tool: ToolContract;
  available: boolean;
  resolve(args: ToolInput | string, callId: string, interactive?: boolean): Invocation | PreparedResult;
}
export interface RegisteredTopLevelTool { tool: TopLevelTool; sdk: SdkContext; runs: RunGroup }
export function bindTopLevelTools(entries: readonly RegisteredTopLevelTool[], caller: ToolCaller, policy: (name: string) => boolean, linked: readonly ResourceRef[], requestInteractive: boolean, resourceToolRestriction: (kind: string) => string | null): BoundTopLevelTool[] {
  const ref = caller.ref;
  const capturedLinked = Object.freeze(linked.map(item => Object.freeze({ ...item })));
  const eligible = entries.filter(({ tool }) => policy(tool.name) &&
    (!tool.callers || tool.callers.some(resource => resource.kind === ref.kind)));
  return eligible.map(({ tool, sdk, runs }) => ({
    tool,
    available: requestInteractive || !tool.requiresInteraction,
    resolve(args, callId, interactive = requestInteractive) {
      const canInteract = requestInteractive && interactive;
      if (!canInteract && tool.requiresInteraction) return interactionUnavailable();
      return {
        implementation: reference(tool), effect: tool.effect, execution: tool.execution,
        toModel: data => {
          const decoded = tool.resultSchema.parse(data);
          return tool.toModel ? tool.toModel(decoded) : defaultToolModel(decoded);
        },
        execute: (signal, publish, _handover, usage) => runs.start(async current => {
          current.throwIfAborted();
          const scope = { active: true, execution: true };
          let latest: Json = null;
          const encode = (data: Json) => {
            const encoded = encodePluginData({ id: tool.id, schema: tool.resultSchema }, data);
            if (encoded === null && data !== null)
              throw new PluginApiError("invalid_argument", `${tool.id}: non-null tool results require a non-null encoding; null denotes absent output.`);
            return encoded;
          };
          try {
            const context: TopLevelToolContext = {
              object: sdk.reader(ref, scope), caller, session: sdk.toolSession(ref, linked, scope, current), linked: capturedLinked, callId, signal: current, interactive: canInteract, resourceToolRestriction,
              publish(data) {
                if (!scope.active) return;
                latest = encode(data); publish?.(latest);
              },
              recordUsage(subject) {
                if (!scope.active) return;
                const record = declaredSubject(subject, sdk.context.id);
                if (record) usage?.(record);
              },
            };
            const result = await (tool.kind === "freeform" ? tool.execute(args as string, context) : tool.execute(args as ToolInput, context));
            const withData = result.data !== undefined && result.data !== null || result.kind === "succeeded" || result.kind === "partial";
            return resolveToolCompletion(withData ? { ...result, data: encode(result.data as Json) } : result, latest);
          } finally { scope.active = false; }
        }, { object: ref, signal, affectsHistory: false }).done,
      };
    },
  }));
}
