import { z } from "zod";
import {
  belongsTo, jsonSchema, type EntryContract, type EntryOptions, type Json, type PluginEntries, type Source, type UiText,
} from "@asterism-app/sdk/contracts";
import { PluginApiError, type ContentReader, type EntryContribution, type EntryStdio } from "@asterism-app/sdk/runtime";
import type { RunGroup } from "./lifecycle.ts";
import type { PluginHostServices } from "./loader.ts";

const emptyContent: ContentReader = {
  async read() { throw new PluginApiError("foreign_resource", "This entry has no input content."); },
  async *open() { throw new PluginApiError("foreign_resource", "This entry has no input content."); },
};

export interface RegisteredEntryDescriptor {
  readonly id: string;
  readonly pluginId: string;
  readonly title: UiText;
  readonly description: string;
  readonly inputSchema: Json | null;
  readonly outputSchema: Json | null;
}

function tryJsonSchema(schema: z.ZodType<Json>): Json | null {
  try { return jsonSchema.parse(z.toJSONSchema(schema, { io: "input" })); }
  catch { return null; }
}

/** Externally invocable plugin entries shared across interactive surfaces (such as Home) and headless execution. */
export class EntryRegistry {
  private readonly entries = new Map<string, { owner: string; contribution: EntryContribution; runs: RunGroup }>();
  constructor(private readonly host: PluginHostServices) {}

  declare(owner: string, contribution: EntryContribution, runs: RunGroup) {
    if (!belongsTo(owner, contribution.contract.id))
      throw new PluginApiError("foreign_resource", "The entry belongs to another plugin.");
    if (this.entries.has(contribution.contract.id))
      throw new PluginApiError("conflict", `Duplicate entry: ${contribution.contract.id}`);
    this.entries.set(contribution.contract.id, { owner, contribution, runs });
  }

  removeOwner(owner: string) {
    for (const [id, entry] of this.entries) if (entry.owner === owner) this.entries.delete(id);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  list(): readonly RegisteredEntryDescriptor[] {
    return [...this.entries.values()].map(({ owner, contribution: { contract } }) => ({
      id: contract.id,
      pluginId: owner,
      title: contract.title,
      description: contract.description,
      inputSchema: tryJsonSchema(contract.input),
      outputSchema: tryJsonSchema(contract.output),
    }));
  }

  /** Resolve either a qualified entry ID or a plugin ID that owns exactly one registered entry. */
  resolve(target: string): RegisteredEntryDescriptor {
    const exact = this.entries.get(target);
    if (exact) {
      const { owner, contribution: { contract } } = exact;
      return {
        id: contract.id, pluginId: owner, title: contract.title, description: contract.description,
        inputSchema: tryJsonSchema(contract.input), outputSchema: tryJsonSchema(contract.output),
      };
    }
    const owned = [...this.entries.values()].filter(item => item.owner === target);
    if (owned.length === 1) {
      const { owner, contribution: { contract } } = owned[0]!;
      return {
        id: contract.id, pluginId: owner, title: contract.title, description: contract.description,
        inputSchema: tryJsonSchema(contract.input), outputSchema: tryJsonSchema(contract.output),
      };
    }
    if (owned.length > 1) {
      const ids = owned.map(item => item.contribution.contract.id).join(", ");
      throw new PluginApiError("invalid_argument", `Plugin "${target}" exposes multiple entries. Choose one explicitly: ${ids}.`);
    }
    throw new PluginApiError("not_found", `Unknown entry: ${target}`);
  }

  contentTarget(id: string) {
    if (!this.entries.has(id)) throw new PluginApiError("unavailable", "The entry does not accept an independent content input.");
    return { kind: "entry" as const, contractId: id };
  }

  async invoke(
    id: string,
    input: Json,
    options: EntryOptions & { content?: ContentReader; contentScopeId?: string; stdio?: EntryStdio | null } = {},
    source: Source = null,
    contract?: EntryContract,
  ): Promise<Json> {
    const entry = this.entries.get(id);
    if (!entry) throw new PluginApiError("unavailable", "The plugin entry is unavailable.");
    if (contract && contract !== entry.contribution.contract)
      throw new PluginApiError("invalid_argument", "Use the declared entry contract instance.");
    const parsed = entry.contribution.contract.input.safeParse(jsonSchema.parse(input));
    if (!parsed.success) throw new PluginApiError("invalid_argument", parsed.error.message);
    const lease = this.host.content?.fork(source === null ? options.contentScopeId : undefined, { kind: "entry", contractId: id });
    try {
      if (source && options.content && lease) this.host.content!.retain(lease, input, options.content, source.plugin);
      return await entry.runs.start(async signal => {
        signal.throwIfAborted();
        const result = await entry.contribution.execute(jsonSchema.parse(parsed.data), {
          source: structuredClone(source),
          signal,
          content: lease ? this.host.content!.reader({ owner: entry.owner, scope: lease }) : emptyContent,
          wait: options.wait === true,
          open: sessionId => { options.onOpen?.(sessionId); },
          stdio: options.stdio ?? null,
        });
        signal.throwIfAborted();
        const wire = jsonSchema.parse(result);
        entry.contribution.contract.output.parse(wire);
        return wire;
      }, { signal: options.signal, affectsHistory: false }).done;
    } finally { await lease?.close(); }
  }

  client(owner: string, runs: RunGroup): PluginEntries {
    return {
      invoke: (contract, input, options) => runs.start(async signal => {
        const result = await this.invoke(contract.id, input, { ...options, signal }, { plugin: owner, resource: null }, contract);
        return contract.output.parse(result);
      }, { signal: options?.signal, affectsHistory: false }).done,
    };
  }
}
