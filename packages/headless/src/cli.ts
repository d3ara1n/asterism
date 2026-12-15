import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import { PluginApiError, type HeadlessStdioStreams } from "@asterism-app/sdk/runtime";
import type { LocalIpcClient } from "@asterism-app/runtime/ipc/client.ts";
import type { ApplicationService } from "@asterism-app/runtime/runtime/service.ts";

export interface HeadlessSharedFlags {
  readonly dataDir: string | null;
  readonly plugins: string[];
  readonly noUserSkills: boolean;
  readonly noAttach: boolean;
}

export type HeadlessCommand =
  | { kind: "help" }
  | ({ kind: "entries" } & HeadlessSharedFlags)
  | ({ kind: "commands" } & HeadlessSharedFlags)
  | ({ kind: "start"; target: string; input?: string; inputFile?: string } & HeadlessSharedFlags)
  | ({ kind: "run"; target: string; input?: string; inputFile?: string } & HeadlessSharedFlags);

export const headlessUsage = [
  "Usage:",
  "  asterism entries  [options]",
  "  asterism commands [options]",
  "  asterism start <entry-id|plugin-id>   [options] [--input <json> | --input-file <path>]",
  "  asterism run   <command-id|plugin-id> [options] [--input <json> | --input-file <path>]",
  "",
  "Commands:",
  "  entries    List registered session assembly entry points and their JSON Schemas.",
  "  commands   List registered headless commands (structured tasks and stdio protocols).",
  "  start      Invoke a session entry point to assemble and open a session.",
  "  run        Execute a headless command (JSON task or native stdio protocol).",
  "",
  "Options:",
  "  --data-dir <dir>     Application data directory. Defaults to the standard Asterism data directory.",
  "  --plugin <path>      Load an additional plugin package directory for this run (repeatable; requires cold boot).",
  "  --no-user-skills     Do not load global user skills from ~/.agents/skills (requires cold boot).",
  "  --no-attach          Do not attach to an already running Asterism instance; boot in-process instead.",
  "  --input <json>       JSON input payload.",
  "  --input-file <path>  Read JSON input payload from a file (or '-' for stdin; disallowed for stdio commands).",
  "  -h, --help           Show this help message.",
].join("\n");

const sharedOptions = {
  help: { type: "boolean", short: "h", default: false },
  "data-dir": { type: "string" },
  plugin: { type: "string", multiple: true, default: [] as string[] },
  "no-user-skills": { type: "boolean", default: false },
  "no-attach": { type: "boolean", default: false },
} as const;

const payloadOptions = {
  ...sharedOptions,
  input: { type: "string" },
  "input-file": { type: "string" },
} as const;

export function parseHeadlessArgs(argv: readonly string[]): HeadlessCommand {
  if (!argv.length || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") return { kind: "help" };
  const command = argv[0];
  if (command !== "entries" && command !== "commands" && command !== "start" && command !== "run") {
    throw new Error(`Unknown command "${command}". Expected "entries", "commands", "start", or "run".`);
  }
  const rest = [...argv.slice(1)];
  if (command === "entries" || command === "commands") {
    const { values } = parseArgs({ args: rest, options: sharedOptions, allowPositionals: false, strict: true });
    if (values.help) return { kind: "help" };
    return {
      kind: command,
      dataDir: values["data-dir"] ?? null,
      plugins: [...values.plugin],
      noUserSkills: values["no-user-skills"],
      noAttach: values["no-attach"],
    };
  }
  const { values, positionals } = parseArgs({ args: rest, options: payloadOptions, allowPositionals: true, strict: true });
  if (values.help) return { kind: "help" };
  if (positionals.length === 0) {
    throw new Error(command === "start" ? 'Missing entry or plugin ID for "start".' : 'Missing command or plugin ID for "run".');
  }
  if (positionals.length > 1) throw new Error(`Unexpected argument: ${positionals[1]}`);
  if (values.input !== undefined && values["input-file"] !== undefined) {
    throw new Error("Provide either --input or --input-file, not both.");
  }
  return {
    kind: command,
    target: positionals[0]!,
    dataDir: values["data-dir"] ?? null,
    plugins: [...values.plugin],
    noUserSkills: values["no-user-skills"],
    noAttach: values["no-attach"],
    input: values.input,
    inputFile: values["input-file"],
  };
}

export interface HeadlessIo {
  readStdin(): Promise<string>;
  writeOut(text: string): void;
  writeErr(text: string): void;
  stdio?: HeadlessStdioStreams;
}

export interface HeadlessBootRequest {
  readonly dataDir: string;
  readonly plugins: readonly string[];
  readonly includeUserSkills: boolean;
}

async function readJsonPayload(
  input: string | undefined,
  inputFile: string | undefined,
  io: HeadlessIo,
  allowStdin: boolean,
): Promise<Json> {
  if (inputFile === "-" && !allowStdin) {
    throw new PluginApiError("invalid_argument", 'Cannot read JSON input from stdin ("--input-file -") for a stdio protocol command.');
  }
  let rawText = "";
  if (input !== undefined) rawText = input;
  else if (inputFile !== undefined) rawText = inputFile === "-" ? await io.readStdin() : readFileSync(inputFile, "utf8");
  return rawText.trim() ? jsonSchema.parse(JSON.parse(rawText)) : {};
}

function resolveCommandFromDescriptors(
  descriptors: readonly { id: string; pluginId: string; kind: "task" | "stdio" }[],
  target: string,
) {
  const exact = descriptors.find(item => item.id === target);
  if (exact) return exact;
  const owned = descriptors.filter(item => item.pluginId === target);
  if (owned.length === 1) return owned[0]!;
  if (owned.length > 1) {
    throw new PluginApiError("invalid_argument", `Plugin "${target}" exposes multiple commands. Choose one explicitly: ${owned.map(item => item.id).join(", ")}.`);
  }
  throw new PluginApiError("not_found", `Unknown command: ${target}`);
}

export async function runHeadlessCommand(
  command: HeadlessCommand,
  open: (options: HeadlessBootRequest) => Promise<{ service: ApplicationService; close(): Promise<void> }>,
  io: HeadlessIo,
  signal: AbortSignal,
  defaultDataDir: string,
  attach?: (dataDir: string) => Promise<LocalIpcClient | null>,
): Promise<number> {
  if (command.kind === "help") {
    io.writeOut(`${headlessUsage}\n`);
    return 0;
  }
  const dataDir = command.dataDir ?? defaultDataDir;

  // Attach-or-Boot: if a live runtime already owns dataDir, attach via local IPC instead of contending on the lock.
  if (!command.noAttach && attach) {
    const client = await attach(dataDir);
    if (client) {
      try {
        if (command.plugins.length > 0) {
          throw new PluginApiError(
            "conflict",
            `Cannot apply --plugin overrides when attaching to a running Asterism instance at "${dataDir}". Pass an isolated --data-dir or configure the plugin in plugins.json.`,
          );
        }
        if (command.noUserSkills) {
          throw new PluginApiError(
            "conflict",
            `Cannot apply --no-user-skills when attaching to a running Asterism instance at "${dataDir}". Pass an isolated --data-dir instead.`,
          );
        }
        if (command.kind === "entries") {
          const list = await client.listEntries(signal);
          io.writeOut(`${JSON.stringify(list, null, 2)}\n`);
          return 0;
        }
        if (command.kind === "commands") {
          const list = await client.listCommands(signal);
          io.writeOut(`${JSON.stringify(list, null, 2)}\n`);
          return 0;
        }
        if (command.kind === "start") {
          const parsedInput = await readJsonPayload(command.input, command.inputFile, io, true);
          const result = await client.startEntry(command.target, parsedInput, signal);
          io.writeOut(`${JSON.stringify(result, null, 2)}\n`);
          return 0;
        }
        const commands = await client.listCommands(signal);
        const resolved = resolveCommandFromDescriptors(commands, command.target);
        if (resolved.kind === "stdio") {
          if (!io.stdio) throw new PluginApiError("unavailable", "Stdio streams are unavailable in this host.");
          const parsedInput = await readJsonPayload(command.input, command.inputFile, io, false);
          return await client.runStdio(resolved.id, parsedInput, io.stdio, signal);
        }
        const parsedInput = await readJsonPayload(command.input, command.inputFile, io, true);
        const result = await client.runTask(resolved.id, parsedInput, signal);
        io.writeOut(`${JSON.stringify(result, null, 2)}\n`);
        return 0;
      } finally {
        client.close();
      }
    }
  }

  let runtime: { service: ApplicationService; close(): Promise<void> } | undefined;
  try {
    runtime = await open({
      dataDir,
      plugins: command.plugins,
      includeUserSkills: !command.noUserSkills,
    });
    if (command.kind === "entries") {
      io.writeOut(`${JSON.stringify(runtime.service.sessions.entries.list(), null, 2)}\n`);
      return 0;
    }
    if (command.kind === "commands") {
      io.writeOut(`${JSON.stringify(runtime.service.sessions.headlessCommands.list(), null, 2)}\n`);
      return 0;
    }
    if (command.kind === "start") {
      const parsedInput = await readJsonPayload(command.input, command.inputFile, io, true);
      const entry = runtime.service.sessions.entries.resolve(command.target);
      const output = await runtime.service.sessions.entries.invoke(entry.id, parsedInput, { signal }, null);
      io.writeOut(`${JSON.stringify({ entry: entry.id, output }, null, 2)}\n`);
      return 0;
    }
    const resolved = runtime.service.sessions.headlessCommands.resolve(command.target);
    if (resolved.kind === "stdio") {
      if (!io.stdio) throw new PluginApiError("unavailable", "Stdio streams are unavailable in this host.");
      const parsedInput = await readJsonPayload(command.input, command.inputFile, io, false);
      return await runtime.service.sessions.headlessCommands.invokeStdio(resolved.id, parsedInput, io.stdio, { signal });
    }
    const parsedInput = await readJsonPayload(command.input, command.inputFile, io, true);
    const output = await runtime.service.sessions.headlessCommands.invokeTask(resolved.id, parsedInput, { signal });
    io.writeOut(`${JSON.stringify({ command: resolved.id, output }, null, 2)}\n`);
    return 0;
  } finally {
    await runtime?.close();
  }
}
