import type { ActionContract, CreationContract } from "./commands.ts";
import type { z } from "zod";
import { jsonSchema, type Json } from "./json.ts";
import { defaultToolModel, type ToolModelOutput } from "./tool-result.ts";
import type { ResourceContract, ImplementationContract, StructuredImplementationContract, FreeformImplementationContract, ToolInput } from "./module-contract.ts";
import type { RecordContract } from "./records.ts";
import { reference, present, type DataContract } from "./presentation.ts";
import { PluginApiError } from "./runtime.ts";
import type { ObjectReader, ObjectExecutor, CreationContribution, ActionContribution, CommandPreparer, CreationPreparation, ActionPreparation, ExternalPreparation, ResourceContribution, ToolContribution, Preparation, CallResult, Lifetime } from "./runtime-contracts.ts";
import { resourceValidationMessage, validationMessage } from "./tool-validation.ts";
import type { ToolCaller } from "./runtime-contracts.ts";
import { encodeJson } from "./data-encoding.ts";
import type { ResourceSnapshot } from "./workspace.ts";
import type { UsageSubject } from "./usage-subjects.ts";

function parse<T>(schema: z.ZodType<T>, input: unknown, subject: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new PluginApiError("invalid_argument", validationMessage(result.error, subject));
  return result.data;
}
/** Creation and actions are invoked after host validation; types are erased only during contribution assembly. */
export function implementCreation<I, S extends Json, O extends Json>(contract: CreationContract<I, S, O>, definition: {
  prepare?(input: NoInfer<O>, context: CreationPreparation): Preparation<NoInfer<I> & Json> | Promise<Preparation<NoInfer<I> & Json>>;
  create(input: NoInfer<O>, object: ObjectExecutor): { title: string; data: NoInfer<S> };
}): CreationContribution {
  return { contract, ...definition } as CreationContribution;
}
export function implementAction<I, O extends Json>(contract: ActionContract<I, O>, definition: {
  prepare?(input: NoInfer<O>, context: ActionPreparation): Preparation<NoInfer<I> & Json> | Promise<Preparation<NoInfer<I> & Json>>;
  execute(input: NoInfer<O>, object: ObjectExecutor, signal: AbortSignal): Promise<void>;
}): ActionContribution {
  return { contract, ...definition } as ActionContribution;
}
export function implementPreparer<I, O extends Json>(contract: ActionContract<I, O>, definition: {
  id: string;
  prepare(input: NoInfer<O>, context: ExternalPreparation): Preparation<NoInfer<I> & Json> | Promise<Preparation<NoInfer<I> & Json>>;
}): CommandPreparer {
  return { contract, ...definition } as CommandPreparer;
}
export function implementResource<S extends Json, V extends Json>(
  resource: ResourceContract<S>, view: DataContract<V>, definition: {
    guidelines?: ResourceContribution["guidelines"];
    card?: ResourceContribution["card"];
    records?: readonly RecordContract[];
    template?: {
      readonly current: readonly DataContract[];
      createTitle?(): string;
      /** Export the creation state saved into a template from the current timeline path. */
      capture?(data: NoInfer<S>, object: ObjectReader): NoInfer<S>;
    };
    links?: ResourceContribution["links"];
    creation?: CreationContribution;
    actions?: readonly ActionContribution[];
    project(data: NoInfer<S>, object: ObjectReader): NoInfer<V>;
    inspect(data: NoInfer<S>, object: ObjectReader): Promise<Json>;
    openFile?(data: NoInfer<S>, locator: Json, context: { object: ObjectReader; signal: AbortSignal }): AsyncIterable<Uint8Array>;
    disposalWarnings?: ResourceContribution["disposalWarnings"];
    /** Called when an object enters the current set; external instances owned exclusively by the object register cleanup with lifetime. */
    attach?(data: NoInfer<S>, object: ObjectReader, lifetime: Lifetime): void;
  },
): ResourceContribution {
  const { attach, openFile, template } = definition;
  return {
    resource, guidelines: definition.guidelines, card: definition.card, records: [...definition.records ?? []], links: definition.links,
    template: template ? {
      current: template.current,
      ...(template.createTitle ? { createTitle: template.createTitle } : {}),
      ...(template.capture ? {
        capture: (snapshot: ResourceSnapshot, object: ObjectReader) =>
          encodeJson(resource.stateSchema, template.capture!(parse(resource.stateSchema, snapshot.data, "resource"), object), resource.kind),
      } : {}),
    } : undefined,
    creation: definition.creation, actions: definition.actions,
    project: (snapshot, object) => present(view, definition.project(parse(resource.stateSchema, snapshot.data, "resource"), object)),
    inspect: async (snapshot, object) => jsonSchema.parse(await definition.inspect(parse(resource.stateSchema, snapshot.data, "resource"), object)),
    ...(openFile ? { openFile: (snapshot: ResourceSnapshot, locator: Json, context: { object: ObjectReader; signal: AbortSignal }) =>
      openFile(parse(resource.stateSchema, snapshot.data, "resource"), locator, context) } : {}),
    disposalWarnings: definition.disposalWarnings,
    ...(attach ? { attach: (snapshot: Parameters<NonNullable<ResourceContribution["attach"]>>[0], object: ObjectReader, lifetime: Lifetime) =>
      attach(parse(resource.stateSchema, snapshot.data, "resource"), object, lifetime) } : {}),
  };
}
interface ResourceToolContext<D extends Json> {
  object: ObjectExecutor;
  caller: ToolCaller;
  signal: AbortSignal;
  interactive: boolean;
  publish(data: D): void;
  /**
   * Declare a subject this call used. The host records declarations with this call when it settles,
   * attributed to the declaring plugin and the calling request; declarations after the call settles are ignored. Invalid subjects are logged and omitted.
   */
  recordUsage(subject: UsageSubject): void;
}
interface StructuredToolHandler<S extends Json, T extends ToolInput, A extends ToolInput, D extends Json> {
  call(data: S, target: T, args: A, context: ResourceToolContext<NoInfer<D>>): Promise<CallResult<NoInfer<D>>>;
  toModel?(data: D): ToolModelOutput;
}
interface FreeformToolHandler<S extends Json, D extends Json> {
  call(data: S, input: string, context: ResourceToolContext<NoInfer<D>>): Promise<CallResult<NoInfer<D>>>;
  toModel?(data: D): ToolModelOutput;
}
export function implementTool<S extends Json, T extends ToolInput, A extends ToolInput, D extends Json>(
  contract: StructuredImplementationContract<S, T, A, D>, definition: StructuredToolHandler<S, T, A, D>,
): ToolContribution;
export function implementTool<S extends Json, D extends Json>(
  contract: FreeformImplementationContract<S, D>, definition: FreeformToolHandler<S, D>,
): ToolContribution;
export function implementTool<S extends Json, T extends ToolInput, A extends ToolInput, D extends Json>(
  contract: ImplementationContract<S, T, A, D>, definition: StructuredToolHandler<S, T, A, D> | FreeformToolHandler<S, D>,
): ToolContribution {
  const identity = reference(contract);
  return {
    contract: contract as unknown as ToolContribution["contract"],
    prepare(resource, object, target, args, caller, interactive) {
      const state = contract.resource.stateSchema.safeParse(resource.data);
      if (!state.success) return { kind: "failed", implementation: identity,
        error: { code: "invalid_resource", message: "The resource state does not match its backend contract." } };
      let invoke: (context: ResourceToolContext<D>) => Promise<CallResult<D>>;
      if (contract.tool.kind === "freeform") {
        if (target !== null || typeof args !== "string") return { kind: "rejected", implementation: identity,
          error: { code: "invalid_arguments", message: "This resource tool requires freeform text." } };
        const handler = definition as FreeformToolHandler<S, D>;
        invoke = context => handler.call(state.data, args, context);
      } else {
        const targetSchema = contract.targetSchema!;
        const parsedTarget = targetSchema.safeParse(target, { reportInput: true });
        const parsedArgs = contract.tool.argsSchema.safeParse(args, { reportInput: true });
        if (!parsedTarget.success || !parsedArgs.success) return { kind: "rejected", implementation: identity,
          error: { code: "invalid_arguments", message: [
            `Invalid arguments for ${contract.resource.kind}/${contract.tool.name}.`,
            ...(!parsedTarget.success ? [resourceValidationMessage(parsedTarget.error, "target", contract.tool.argsSchema)] : []),
            ...(!parsedArgs.success ? [resourceValidationMessage(parsedArgs.error, "args", targetSchema)] : []),
          ].join("\n") } };
        const handler = definition as StructuredToolHandler<S, T, A, D>;
        invoke = context => handler.call(state.data, parsedTarget.data, parsedArgs.data, context);
      }
      return {
        effect: contract.effect, execution: contract.execution, implementation: identity,
        // Model projections consume decoded values.
        toModel: data => {
          const decoded = contract.schema.parse(data);
          return definition.toModel ? definition.toModel(decoded) : defaultToolModel(decoded);
        },
        async execute(signal, publish, recordUsage) {
          let active = true;
          const snapshot = (data: Json) => {
            const encoded = encodeJson<Json>(contract.schema, data, contract.id);
            if (encoded === null && data !== null)
              throw new PluginApiError("invalid_argument", `${contract.id}: non-null tool results require a non-null encoding; null denotes absent output.`);
            return encoded;
          };
          try {
            const result = await invoke({ object, caller, signal, interactive,
              publish(data) { if (active) publish?.(snapshot(data)); },
              recordUsage(subject) { if (active) recordUsage?.(subject); },
            });
            if (result.kind === "succeeded" || result.kind === "partial") {
              if (result.data === undefined) throw new PluginApiError("invalid_argument", "The tool did not provide final data.");
            } else if (result.data === undefined || result.data === null) return result;
            return { ...result, data: snapshot(result.data) };
          } finally { active = false; }
        },
      };
    },
  };
}
