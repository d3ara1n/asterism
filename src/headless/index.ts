import { fileURLToPath } from "node:url";
import { defaultApplicationDataRoot, detectPackagedRuntime } from "../storage/data-directory.ts";
import { parseHeadlessArgs, runHeadlessCommand } from "./cli.ts";
import { openHeadlessRuntime } from "./runtime.ts";

// Keep stdout clean for structured CLI output or claimed stdio protocols (such as ACP or MCP servers).
console.log = (...args: unknown[]) => { console.error(...args); };
console.info = (...args: unknown[]) => { console.error(...args); };

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const controller = new AbortController();
let signalExitCode: number | null = null;
const handleSignal = (name: NodeJS.Signals, code: number) => {
  signalExitCode ??= code;
  controller.abort(new Error(`Interrupted by ${name}.`));
};
process.on("SIGINT", () => handleSignal("SIGINT", 130));
process.on("SIGTERM", () => handleSignal("SIGTERM", 143));

const defaultDataDir = defaultApplicationDataRoot(detectPackagedRuntime(fileURLToPath(import.meta.url)));

try {
  const command = parseHeadlessArgs(process.argv.slice(2));
  const code = await runHeadlessCommand(
    command,
    options => openHeadlessRuntime(options),
    {
      readStdin,
      writeOut: text => { process.stdout.write(text); },
      writeErr: text => { process.stderr.write(text); },
      stdio: { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr },
    },
    controller.signal,
    defaultDataDir,
  );
  process.exitCode = signalExitCode ?? code;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = signalExitCode ?? 1;
}
