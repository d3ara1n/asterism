import { bootRuntime } from "@asterism-app/runtime/boot";
import { connectLocalIpc } from "@asterism-app/runtime/ipc/client.ts";
import { defaultApplicationDataRoot, resolvePackagedRuntime } from "@asterism-app/runtime/storage/data-directory.ts";
import { parseHeadlessArgs, runHeadlessCommand } from "./cli.ts";

declare const __ASTERISM_PACKAGED__: boolean | undefined;

// Keep stdout clean for structured CLI output and native stdio protocol commands (such as ACP or MCP servers).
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

const buildPackaged = typeof __ASTERISM_PACKAGED__ === "boolean" ? __ASTERISM_PACKAGED__ : false;
const defaultDataDir = defaultApplicationDataRoot(resolvePackagedRuntime(buildPackaged));

try {
  const command = parseHeadlessArgs(process.argv.slice(2));
  const code = await runHeadlessCommand(
    command,
    options => bootRuntime(
      {
        dataDir: options.dataDir,
        plugins: options.plugins,
        includeUserSkills: options.includeUserSkills,
        acquireLock: true,
        lockMode: "headless",
      },
      {
        interaction: "none",
        includeUiMetadata: false,
      },
    ),
    {
      readStdin,
      writeOut: text => { process.stdout.write(text); },
      writeErr: text => { process.stderr.write(text); },
      stdio: { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr },
    },
    controller.signal,
    defaultDataDir,
    dataDir => connectLocalIpc(dataDir),
  );
  process.exitCode = signalExitCode ?? code;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = signalExitCode ?? 1;
}
