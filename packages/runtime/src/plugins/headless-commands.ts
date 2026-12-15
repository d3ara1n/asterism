import { z } from "zod";
import { belongsTo, jsonSchema, type Json, type UiText } from "@asterism-app/sdk/contracts";
import {
  PluginApiError, type ContentReader, type HeadlessCommandContribution, type HeadlessStdioStreams,
} from "@asterism-app/sdk/runtime";
import type { RunGroup } from "./lifecycle.ts";
import type { PluginHostServices } from "./loader.ts";

const emptyContent: ContentReader = {
  async read() { throw new PluginApiError("foreign_resource", "This headless command has no input content."); },
  async *open() { throw new PluginApiError("foreign_resource", "This headless command has no input content."); },
};

export interface RegisteredHeadlessCommandDescriptor {
  readonly kind: "task" | "stdio";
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

function describe(owner: string, contribution: HeadlessCommandContribution): RegisteredHeadlessCommandDescriptor {
  const { contract } = contribution;
  return {
    kind: contract.kind,
    id: contract.id,
    pluginId: owner,
    title: contract.title,
    description: contract.description,
    inputSchema: tryJsonSchema(contract.input),
    outputSchema: contract.kind === "task" ? tryJsonSchema(contract.output) : null,
  };
}

/** Registry for headless CLI executable commands (structured JSON tasks and native stdio protocols). */
export class HeadlessCommandRegistry {
  private readonly commands = new Map<string, { owner: string; contribution: HeadlessCommandContribution; runs: RunGroup }>();
  constructor(private readonly host: PluginHostServices) {}

  declare(owner: string, contribution: HeadlessCommandContribution, runs: RunGroup) {
    if (!belongsTo(owner, contribution.contract.id))
      throw new PluginApiError("foreign_resource", "The headless command belongs to another plugin.");
    if (this.commands.has(contribution.contract.id))
      throw new PluginApiError("conflict", `Duplicate headless command: ${contribution.contract.id}`);
    this.commands.set(contribution.contract.id, { owner, contribution, runs });
  }

  removeOwner(owner: string) {
    for (const [id, entry] of this.commands) if (entry.owner === owner) this.commands.delete(id);
  }

  has(id: string): boolean {
    return this.commands.has(id);
  }

  list(): readonly RegisteredHeadlessCommandDescriptor[] {
    return [...this.commands.values()].map(({ owner, contribution }) => describe(owner, contribution));
  }

  /** Resolve either a qualified command ID or a plugin ID that owns exactly one registered headless command. */
  resolve(target: string): RegisteredHeadlessCommandDescriptor {
    const exact = this.commands.get(target);
    if (exact) return describe(exact.owner, exact.contribution);
    const owned = [...this.commands.values()].filter(item => item.owner === target);
    if (owned.length === 1) return describe(owned[0]!.owner, owned[0]!.contribution);
    if (owned.length > 1) {
      const ids = owned.map(item => item.contribution.contract.id).join(", ");
      throw new PluginApiError("invalid_argument", `Plugin "${target}" exposes multiple commands. Choose one explicitly: ${ids}.`);
    }
    throw new PluginApiError("not_found", `Unknown command: ${target}`);
  }

  async invokeTask(id: string, input: Json, options: { signal?: AbortSignal } = {}): Promise<Json> {
    const registered = this.commands.get(id);
    if (!registered) throw new PluginApiError("unavailable", "The headless command is unavailable.");
    if (registered.contribution.kind !== "task") {
      throw new PluginApiError("invalid_argument", `Command "${id}" is a stdio protocol command and requires stdio streams.`);
    }
    const contribution = registered.contribution;
    const parsed = contribution.contract.input.safeParse(jsonSchema.parse(input));
    if (!parsed.success) throw new PluginApiError("invalid_argument", parsed.error.message);
    const lease = this.host.content?.fork(undefined, { kind: "entry", contractId: id });
    try {
      return await registered.runs.start(async signal => {
        signal.throwIfAborted();
        const result = await contribution.execute(jsonSchema.parse(parsed.data), {
          signal,
          content: lease ? this.host.content!.reader({ owner: registered.owner, scope: lease }) : emptyContent,
        });
        signal.throwIfAborted();
        const wire = jsonSchema.parse(result);
        contribution.contract.output.parse(wire);
        return wire;
      }, { signal: options.signal, affectsHistory: false }).done;
    } finally { await lease?.close(); }
  }

  async invokeStdio(
    id: string,
    input: Json,
    streams: HeadlessStdioStreams,
    options: { signal?: AbortSignal } = {},
  ): Promise<number> {
    const registered = this.commands.get(id);
    if (!registered) throw new PluginApiError("unavailable", "The headless command is unavailable.");
    if (registered.contribution.kind !== "stdio") {
      throw new PluginApiError("invalid_argument", `Command "${id}" is a structured task command, not a stdio protocol command.`);
    }
    const contribution = registered.contribution;
    const parsed = contribution.contract.input.safeParse(jsonSchema.parse(input));
    if (!parsed.success) throw new PluginApiError("invalid_argument", parsed.error.message);
    const exitCode = await registered.runs.start(async signal => {
      signal.throwIfAborted();
      const code = await contribution.execute(jsonSchema.parse(parsed.data), {
        signal,
        stdin: streams.stdin,
        stdout: streams.stdout,
        stderr: streams.stderr,
      });
      return typeof code === "number" && Number.isInteger(code) ? code : 0;
    }, { signal: options.signal, affectsHistory: false }).done;
    return exitCode;
  }
}
