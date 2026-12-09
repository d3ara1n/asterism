import type { Json, ResourceContract, ResourceSnapshot, TransformerDirectory } from "@asterism-app/sdk/contracts";
import { defineModule, PluginApiError, type PluginContext } from "@asterism-app/sdk/runtime";
import type { AgentContextFile } from "./prompt.ts";

export type { AgentContextFile } from "./prompt.ts";

export interface ResourceContextInput {
  readonly resource: ResourceSnapshot;
  readonly signal: AbortSignal;
}

interface Entry {
  readonly kind: string;
  read(resource: ResourceSnapshot, signal: AbortSignal): Promise<readonly AgentContextFile[]> | readonly AgentContextFile[];
}

const directories = new WeakMap<TransformerDirectory, Map<string, Entry>>();
function entries(plugin: PluginContext) {
  let value = directories.get(plugin.transformers);
  if (!value) { value = new Map(); directories.set(plugin.transformers, value); }
  return value;
}

/** Register paradigm-level prompt context files contributed by linked instances of a resource type. */
export function defineResourceContext<S extends Json>(
  resource: ResourceContract<S>,
  read: (data: NoInfer<S>, context: ResourceContextInput) => Promise<readonly AgentContextFile[]> | readonly AgentContextFile[],
) {
  return defineModule(plugin => {
    const registry = entries(plugin), id = `${plugin.id}:${resource.kind}`;
    if (registry.has(id)) throw new PluginApiError("conflict", `Duplicate resource context provider: ${id}`);
    const value: Entry = {
      kind: resource.kind,
      read(snapshot, signal) {
        plugin.lifetime.signal.throwIfAborted();
        signal.throwIfAborted();
        const parsed = resource.stateSchema.safeParse(snapshot.data);
        if (!parsed.success) return [];
        return read(parsed.data, { resource: snapshot, signal });
      },
    };
    registry.set(id, value);
    plugin.lifetime.signal.addEventListener("abort", () => { if (registry.get(id) === value) registry.delete(id); }, { once: true });
    return {};
  });
}

/** Collect prompt context files from the supplied linked resources in deterministic resource/provider order. */
export async function readResourceContext(
  plugin: PluginContext,
  resources: readonly ResourceSnapshot[],
  signal: AbortSignal = new AbortController().signal,
): Promise<AgentContextFile[]> {
  signal.throwIfAborted();
  if (!resources.length) return [];
  const providers = [...entries(plugin).values()];
  if (!providers.length) return [];
  const tasks: Promise<readonly AgentContextFile[]>[] = [];
  for (const resource of resources) {
    for (const provider of providers) {
      if (provider.kind !== resource.ref.kind) continue;
      tasks.push(Promise.resolve().then(() => provider.read(resource, signal)));
    }
  }
  const results = await Promise.allSettled(tasks);
  const failure = results.find(result => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return results.flatMap(result => result.status === "fulfilled" ? result.value : []);
}
