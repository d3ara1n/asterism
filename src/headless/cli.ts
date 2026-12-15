import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

function requireValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("-")) throw new Error(`Missing value for ${flag}.`);
  return value;
}

export function parseHeadlessArgs(argv: readonly string[]): HeadlessCommand {
  if (!argv.length || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") return { kind: "help" };
  const command = argv[0];
  if (command !== "entries" && command !== "run") {
    throw new Error(`Unknown command "${command}". Expected "entries" or "run".`);
  }
  let dataDir: string | null = null;
  const plugins: string[] = [];
  let input: string | undefined;
  let inputFile: string | undefined;
  let stream = false;
  let userSkills = true;
  let target: string | undefined;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") return { kind: "help" };
    if (arg === "--data-dir") { dataDir = requireValue(argv, i++, arg); continue; }
    if (arg === "--plugin") { plugins.push(requireValue(argv, i++, arg)); continue; }
    if (arg === "--no-user-skills") { userSkills = false; continue; }
    if (command === "run") {
      if (arg === "--input") { input = requireValue(argv, i++, arg); continue; }
      if (arg === "--input-file") { inputFile = requireValue(argv, i++, arg); continue; }
      if (arg === "--stream") { stream = true; continue; }
      if (!arg.startsWith("-") && target === undefined) { target = arg; continue; }
    }
    throw new Error(`Unexpected argument: ${arg}`);
  }
  if (command === "entries") return { kind: "entries", dataDir, plugins, userSkills };
  if (!target) throw new Error('Missing entry or plugin ID for "run".');
  if (input !== undefined && inputFile !== undefined) throw new Error("Provide either --input or --input-file, not both.");
  return { kind: "run", target, dataDir, plugins, input, inputFile, stream, userSkills };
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
