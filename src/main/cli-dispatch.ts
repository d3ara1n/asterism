import { spawn } from "node:child_process";

const headlessCommands = new Set(["entries", "run"]);

/**
 * Extract headless CLI subcommand arguments from Electron process.argv.
 * Packaged apps receive user arguments at argv[1..]; development runs receive them after the entry script at argv[2..].
 * Returns null for ordinary desktop GUI launches.
 */
export function extractHeadlessArgs(argv: readonly string[], isPackaged: boolean): string[] | null {
  const userArgs = argv.slice(isPackaged ? 1 : 2);
  if (!userArgs.length) return null;
  const first = userArgs[0]!;
  if (first === "--headless") return userArgs.slice(1);
  if (headlessCommands.has(first)) return [...userArgs];
  return null;
}

/**
 * Delegate CLI invocations from the desktop executable to dist/main/headless.js under ELECTRON_RUN_AS_NODE=1,
 * avoiding single-instance lock contention and Chromium initialization.
 */
export function runDesktopHeadless(
  execPath: string,
  headlessScript: string,
  args: readonly string[],
  isPackaged: boolean,
): Promise<number> {
  return new Promise(resolve => {
    const child = spawn(execPath, [headlessScript, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ASTERISM_PACKAGED: isPackaged ? "1" : "0" },
      stdio: "inherit",
    });
    const forward = (signal: NodeJS.Signals) => { child.kill(signal); };
    process.on("SIGINT", forward);
    process.on("SIGTERM", forward);
    child.on("error", error => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      process.stderr.write(`${error.message}\n`);
      resolve(1);
    });
    child.on("exit", (code, signal) => {
      process.off("SIGINT", forward);
      process.off("SIGTERM", forward);
      if (signal === "SIGINT") resolve(130);
      else if (signal === "SIGTERM") resolve(143);
      else resolve(code ?? 1);
    });
  });
}
