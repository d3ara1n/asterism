import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import { PluginApiError, type HeadlessStdioStreams } from "@asterism-app/sdk/runtime";
import type { HeadlessTransport, LocalIpcClient } from "@asterism-app/runtime/ipc/client.ts";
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
  | ({ kind: "run"; target: string; input?: string; inputFile?: string } & HeadlessSharedFlags);

export const headlessUsage = [
  "Usage:",
  "  asterism entries  [options]",
  "  asterism commands [options]",
  "  asterism run <command-id|plugin-id> [options] [--input <json> | --input-file <path>]",
  "",
  "Commands:",
  "  entries    List registered session assembly entry points and their JSON Schemas.",
  "  commands   List registered headless commands (structured tasks and stdio protocols).",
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
  if (command !== "entries" && command !== "commands" && command !== "run") {
    throw new Error(`Unknown command "${command}". Expected "entries", "commands", or "run".`);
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
  if (positionals.length === 0) throw new Error('Missing command or plugin ID for "run".');
  if (positionals.length > 1) throw new Error(`Unexpected argument: ${positionals[1]}`);
  if (values.input !== undefined && values["input-file"] !== undefined) {
    throw new Error("Provide either --input or --input-file, not both.");
  }
  return {
    kind: "run",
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

/** Adapt an in-process ApplicationService to the same HeadlessTransport used by attached IPC clients. */
export function createLocalHeadlessTransport(
  runtime: { service: ApplicationService; close(): Promise<void> },
): HeadlessTransport {
  return {
    async listEntries() {
      return runtime.service.sessions.entries.list();
    },
    async listCommands() {
      return runtime.service.sessions.headlessCommands.list();
    },
    async resolveCommand(target) {
      return runtime.service.sessions.headlessCommands.resolve(target);
    },
    async runTask(target, input, signal) {
      const resolved = runtime.service.sessions.headlessCommands.resolve(target);
      const output = await runtime.service.sessions.headlessCommands.invokeTask(resolved.id, input, { signal });
      return { command: resolved.id, output };
    },
    async runStdio(target, input, streams, signal) {
      const resolved = runtime.service.sessions.headlessCommands.resolve(target);
      return await runtime.service.sessions.headlessCommands.invokeStdio(resolved.id, input, streams, { signal });
    },
    close() {
      return runtime.close();
    },
  };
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

async function acquireTransport(
  command: Exclude<HeadlessCommand, { kind: "help" }>,
  dataDir: string,
  open: (options: HeadlessBootRequest) => Promise<{ service: ApplicationService; close(): Promise<void> }>,
  attach?: (dataDir: string) => Promise<LocalIpcClient | null>,
): Promise<HeadlessTransport> {
  if (!command.noAttach && attach) {
    const client = await attach(dataDir);
    if (client) {
      if (command.plugins.length > 0) {
        client.close();
        throw new PluginApiError(
          "conflict",
          `Cannot apply --plugin overrides when attaching to a running Asterism instance at "${dataDir}". Pass an isolated --data-dir or configure the plugin in plugins.json.`,
        );
      }
      if (command.noUserSkills) {
        client.close();
        throw new PluginApiError(
          "conflict",
          `Cannot apply --no-user-skills when attaching to a running Asterism instance at "${dataDir}". Pass an isolated --data-dir instead.`,
        );
      }
      return client;
    }
  }
  const runtime = await open({
    dataDir,
    plugins: command.plugins,
    includeUserSkills: !command.noUserSkills,
  });
  return createLocalHeadlessTransport(runtime);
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
  const transport = await acquireTransport(command, dataDir, open, attach);
  try {
    if (command.kind === "entries") {
      io.writeOut(`${JSON.stringify(await transport.listEntries(signal), null, 2)}\n`);
      return 0;
    }
    if (command.kind === "commands") {
      io.writeOut(`${JSON.stringify(await transport.listCommands(signal), null, 2)}\n`);
      return 0;
    }
    const resolved = await transport.resolveCommand(command.target, signal);
    if (resolved.kind === "stdio") {
      if (!io.stdio) throw new PluginApiError("unavailable", "Stdio streams are unavailable in this host.");
      const parsedInput = await readJsonPayload(command.input, command.inputFile, io, false);
      return await transport.runStdio(resolved.id, parsedInput, io.stdio, signal);
    }
    const parsedInput = await readJsonPayload(command.input, command.inputFile, io, true);
    const result = await transport.runTask(resolved.id, parsedInput, signal);
    io.writeOut(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } finally {
    await transport.close();
  }
}
