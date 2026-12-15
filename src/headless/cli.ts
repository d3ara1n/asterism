import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type { ApplicationService } from "../runtime/service.ts";

export type HeadlessCommand =
  | { kind: "help" }
  | { kind: "entries"; dataDir: string | null; plugins: string[]; userSkills: boolean }
  | { kind: "run"; target: string; dataDir: string | null; plugins: string[]; input?: string; inputFile?: string; stream: boolean; userSkills: boolean };

export const headlessUsage = [
  "Usage:",
  "  asterism-headless entries [--data-dir <dir>] [--plugin <path>]... [--no-user-skills]",
  "  asterism-headless run <entry-id|plugin-id> [--data-dir <dir>] [--plugin <path>]... [--input <json> | --input-file <path>] [--stream] [--no-user-skills]",
  "",
  "Options:",
  "  --data-dir <dir>     Application data directory. Uses an ephemeral temporary directory when omitted.",
  "  --plugin <path>      Load an additional plugin package directory for this run (repeatable).",
  "  --input <json>       JSON input payload for the entry.",
  "  --input-file <path>  Read JSON input payload from a file (or '-' for stdin).",
  "  --stream             Emit NDJSON lifecycle events ({ kind: 'open' | 'event' | 'result' }) to stdout.",
  "  --no-user-skills     Do not load skills from ~/.agents/skills.",
  "  -h, --help           Show this help message.",
].join("\n");

const sharedOptions = {
  help: { type: "boolean", short: "h", default: false },
  "data-dir": { type: "string" },
  plugin: { type: "string", multiple: true, default: [] as string[] },
  "no-user-skills": { type: "boolean", default: false },
} as const;

const runOptions = {
  ...sharedOptions,
  input: { type: "string" },
  "input-file": { type: "string" },
  stream: { type: "boolean", default: false },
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
      userSkills: !values["no-user-skills"],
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
    stream: values.stream,
    userSkills: !values["no-user-skills"],
  };
}

export interface HeadlessIo {
  readStdin(): Promise<string>;
  writeOut(text: string): void;
  writeErr(text: string): void;
}

export async function runHeadlessCommand(
  command: HeadlessCommand,
  open: (options: { dataDir: string; plugins: readonly string[]; userSkills: boolean }) => Promise<{ service: ApplicationService; close(): Promise<void> }>,
  io: HeadlessIo,
  signal: AbortSignal,
): Promise<number> {
  if (command.kind === "help") {
    io.writeOut(`${headlessUsage}\n`);
    return 0;
  }
  let ephemeral: string | null = null;
  const dataDir = command.dataDir ?? (ephemeral = mkdtempSync(join(tmpdir(), "asterism-headless-")));
  let runtime: { service: ApplicationService; close(): Promise<void> } | undefined;
  try {
    runtime = await open({ dataDir, plugins: command.plugins, userSkills: command.userSkills });
    if (command.kind === "entries") {
      io.writeOut(`${JSON.stringify(runtime.service.sessions.entries.list(), null, 2)}\n`);
      return 0;
    }
    let rawText: string;
    if (command.input !== undefined) rawText = command.input;
    else if (command.inputFile !== undefined) rawText = command.inputFile === "-" ? await io.readStdin() : readFileSync(command.inputFile, "utf8");
    else rawText = await io.readStdin();
    const parsedInput: Json = rawText.trim() ? jsonSchema.parse(JSON.parse(rawText)) : {};
    const entry = runtime.service.sessions.entries.resolve(command.target);
    const emitLine = (payload: unknown) => io.writeOut(`${JSON.stringify(payload)}\n`);
    const output = await runtime.service.sessions.entries.invoke(entry.id, parsedInput, {
      signal,
      wait: true,
      onOpen: sessionId => { if (command.stream) emitLine({ kind: "open", entry: entry.id, sessionId }); },
      onEmit: event => { if (command.stream) emitLine({ kind: "event", entry: entry.id, event }); },
    }, null);
    if (command.stream) emitLine({ kind: "result", entry: entry.id, output });
    else io.writeOut(`${JSON.stringify({ entry: entry.id, output }, null, 2)}\n`);
    return 0;
  } finally {
    await runtime?.close();
    if (ephemeral) rmSync(ephemeral, { recursive: true, force: true });
  }
}
