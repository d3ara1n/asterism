import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import { PluginApiError, type EntryStdio, type EntryStdioStreams } from "@asterism-app/sdk/runtime";
import type { ApplicationService } from "../runtime/service.ts";

export type HeadlessCommand =
  | { kind: "help" }
  | { kind: "entries"; dataDir: string | null; plugins: string[] }
  | { kind: "run"; target: string; dataDir: string | null; plugins: string[]; input?: string; inputFile?: string };

export const headlessUsage = [
  "Usage:",
  "  asterism entries [--data-dir <dir>] [--plugin <path>]...",
  "  asterism run <entry-id|plugin-id> [--data-dir <dir>] [--plugin <path>]... [--input <json> | --input-file <path>]",
  "",
  "Options:",
  "  --data-dir <dir>     Application data directory. Defaults to the standard Asterism data directory.",
  "  --plugin <path>      Load an additional plugin package directory for this run (repeatable).",
  "  --input <json>       JSON input payload for the entry.",
  "  --input-file <path>  Read JSON input payload from a file (or '-' for stdin).",
  "  -h, --help           Show this help message.",
].join("\n");

const sharedOptions = {
  help: { type: "boolean", short: "h", default: false },
  "data-dir": { type: "string" },
  plugin: { type: "string", multiple: true, default: [] as string[] },
} as const;

const runOptions = {
  ...sharedOptions,
  input: { type: "string" },
  "input-file": { type: "string" },
} as const;

export function parseHeadlessArgs(argv: readonly string[]): HeadlessCommand {
  if (!argv.length || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") return { kind: "help" };
  const command = argv[0];
  if (command !== "entries" && command !== "run") {
    throw new Error(`Unknown command "${command}". Expected "entries" or "run".`);
  }
  const rest = [...argv.slice(1)];
  if (command === "entries") {
    const { values, positionals } = parseArgs({ args: rest, options: sharedOptions, allowPositionals: false, strict: true });
    if (values.help) return { kind: "help" };
    if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`);
    return {
      kind: "entries",
      dataDir: values["data-dir"] ?? null,
      plugins: [...values.plugin],
    };
  }
  const { values, positionals } = parseArgs({ args: rest, options: runOptions, allowPositionals: true, strict: true });
  if (values.help) return { kind: "help" };
  if (positionals.length === 0) throw new Error('Missing entry or plugin ID for "run".');
  if (positionals.length > 1) throw new Error(`Unexpected argument: ${positionals[1]}`);
  if (values.input !== undefined && values["input-file"] !== undefined) {
    throw new Error("Provide either --input or --input-file, not both.");
  }
  return {
    kind: "run",
    target: positionals[0]!,
    dataDir: values["data-dir"] ?? null,
    plugins: [...values.plugin],
    input: values.input,
    inputFile: values["input-file"],
  };
}

export interface HeadlessIo {
  readStdin(): Promise<string>;
  writeOut(text: string): void;
  writeErr(text: string): void;
  stdio?: EntryStdioStreams;
}

function createEntryStdio(streams: EntryStdioStreams | undefined, stdinConsumed: boolean): EntryStdio | null {
  if (!streams) return null;
  let claimed = false;
  return {
    get claimed() { return claimed; },
    claim() {
      if (stdinConsumed) {
        throw new PluginApiError("conflict", "Standard input was already consumed by --input-file -.");
      }
      if (claimed) {
        throw new PluginApiError("conflict", "Standard I/O has already been claimed by this entry.");
      }
      claimed = true;
      return streams;
    },
  };
}

export async function runHeadlessCommand(
  command: HeadlessCommand,
  open: (options: { dataDir: string; plugins: readonly string[] }) => Promise<{ service: ApplicationService; close(): Promise<void> }>,
  io: HeadlessIo,
  signal: AbortSignal,
  defaultDataDir: string,
): Promise<number> {
  if (command.kind === "help") {
    io.writeOut(`${headlessUsage}\n`);
    return 0;
  }
  const dataDir = command.dataDir ?? defaultDataDir;
  let runtime: { service: ApplicationService; close(): Promise<void> } | undefined;
  try {
    runtime = await open({ dataDir, plugins: command.plugins });
    if (command.kind === "entries") {
      io.writeOut(`${JSON.stringify(runtime.service.sessions.entries.list(), null, 2)}\n`);
      return 0;
    }
    const stdinConsumed = command.inputFile === "-";
    let rawText = "";
    if (command.input !== undefined) rawText = command.input;
    else if (command.inputFile !== undefined) rawText = stdinConsumed ? await io.readStdin() : readFileSync(command.inputFile, "utf8");
    const parsedInput: Json = rawText.trim() ? jsonSchema.parse(JSON.parse(rawText)) : {};
    const entry = runtime.service.sessions.entries.resolve(command.target);
    const stdio = createEntryStdio(io.stdio, stdinConsumed);
    const output = await runtime.service.sessions.entries.invoke(entry.id, parsedInput, {
      signal,
      wait: true,
      stdio,
    }, null);
    if (!stdio?.claimed) {
      io.writeOut(`${JSON.stringify({ entry: entry.id, output }, null, 2)}\n`);
    }
    return 0;
  } finally {
    await runtime?.close();
  }
}
